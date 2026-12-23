---
title: Production deployment
description: Deploy Bowl on a single-node Linux host with PostgreSQL, fast local storage, Firecracker Jailer, systemd, and TLS reverse proxies.
lead: Bowl runs as a single-host daemon (`bowld`) paired with PostgreSQL and local SSD or NVMe storage. This guide covers host layout, configuration precedence, Firecracker Jailer setup, process supervision, and network exposure.
---

## Architecture and deployment scope

A production Bowl node consists of three components:

- **`bowld` on the host**: Runs the `/v1/` control plane, background task workers, Firecracker microVM manager, TAP and eBPF egress isolator, and optional ingress proxy.
- **PostgreSQL**: Stores volume metadata, commit DAGs, branches, tags, OCI image catalogs, sandbox records, egress policies, encrypted secrets, audit logs, and the background task queue. Database migrations run automatically when `bowld` starts.
- **Local storage (`data_dir`)**: Stores immutable object blobs, cached ext4 base images, branch copy-on-write (CoW) delta files, and per-sandbox runtime sockets.

> [!NOTE]
> Bowl is currently a single-node control plane backed by PostgreSQL and local disk. Built-in multi-node clustering, SQLite metadata stores, and S3 or OSS object storage backends aren't supported.

## Host prerequisites

Before deploying to production, verify that your Linux host meets the full requirements in [System requirements and limitations](/docs/reference/requirements/):

- 64-bit Linux (`x86_64` or `aarch64`) with kernel `4.14` or newer (`5.10` or newer recommended)
- Hardware virtualization (`/dev/kvm`), TUN/TAP (`/dev/net/tun`), FUSE (`/dev/fuse` and `fusermount3`), and kernel eBPF support
- Firecracker (`v1.11.0` tested), Firecracker `jailer`, and an uncompressed Linux guest kernel (`vmlinux`)
- PostgreSQL (local or managed remote)
- Guest rootfs images configured to boot `/usr/local/bin/bowl-agent` as PID 1 (or invoked from your guest init script)

## Separate storage paths

For predictable latency and straightforward backups, place PostgreSQL data (`PGDATA`) on a different disk from Bowl's `data_dir` so PostgreSQL write-ahead log (WAL) flushes don't contend with sandbox block I/O.

Under `data_dir` (for example, `/var/lib/bowl/data`), `bowld` organizes files into the following subdirectories:

| Path | Contents | Persistence |
| --- | --- | --- |
| `<data_dir>/objects/` | Sharded immutable object store blobs | Persistent (back up with PostgreSQL) |
| `<data_dir>/blocks/` (or `volume.block_data_dir`) | Cached ext4 base images (`image-cache/`) and branch CoW deltas (`branch-deltas/`) | Persistent (`branch-deltas/` required; `image-cache/` rebuilds from objects) |
| `<data_dir>/sandboxes/<sandbox-id>/` (or `sandbox.work_dir`) | Per-sandbox runtime files and sockets (mode `0700`) | Ephemeral runtime state |
| `/tmp/bowl/bowld.sock` (default `unix_socket`) | Control plane Unix socket (mode `0600`) | Ephemeral runtime socket |

> [!IMPORTANT]
> Linux enforces a short byte limit on Unix domain socket paths, and Bowl requires socket paths for `blk.sock` and `vsock.sock` to stay under 100 bytes. Keep `data_dir`, `sandbox.work_dir`, `firecracker.chroot_base_dir` (default `/run/bowl/j`), and custom sandbox IDs short.

## Configure `bowl.yaml`

Both `bowld` and the `bowl` CLI read the same YAML configuration file. Configuration values follow this precedence from highest to lowest:

1. Command-line flags
2. `BOWL_*` environment variables
3. YAML config file (`--config` or `BOWL_CONFIG`)
4. Built-in defaults

When neither `--config` nor `BOWL_CONFIG` is set, Bowl searches these locations in order:

1. `./bowl.yaml`
2. `$HOME/.config/bowl/bowl.yaml`
3. `/etc/bowl/bowl.yaml`

`bowld` rejects unknown YAML keys on startup. Passing `--config ""` disables automatic config file discovery on `bowld`.

### Create a production configuration file

Create a dedicated non-root system user and group for Firecracker Jailer processes (for example, UID `10001` and GID `10001`), generate a 32-byte hex egress master key, and write `/etc/bowl/bowl.yaml`:

```bash
sudo groupadd --system --gid 10001 bowl-jail
sudo useradd --system --uid 10001 --gid 10001 \
  --home-dir /nonexistent --shell /usr/sbin/nologin bowl-jail
openssl rand -hex 32
```

Use the generated 64-character hex string for `egress.master_key` in `/etc/bowl/bowl.yaml`:

```yaml
data_dir: "/var/lib/bowl/data"
unix_socket: "/tmp/bowl/bowld.sock"
listen_addr: ""
driver: "firecracker"

database:
  url: "postgres://bowl:DB_PASSWORD@127.0.0.1:5432/bowl?sslmode=require"

volume:
  block_data_dir: "/var/lib/bowl/data/blocks"
  block_direct_io: false
  max_cached_images: 16
  default_max_bytes: 17179869184

firecracker:
  bin: "/usr/local/bin/firecracker"
  jailer_bin: "/usr/local/bin/jailer"
  kernel_image: "/var/lib/bowl/vmlinux"
  chroot_base_dir: "/run/bowl/j"
  jailer_uid: 10001
  jailer_gid: 10001
  require_jailer: true
  cgroup_version: "2"
  cgroup_cpu_quota: "200000 100000"
  cgroup_memory_max: "4294967296"
  cgroup_pids_max: 512

egress:
  disabled: false
  master_key: "EGRESS_MASTER_KEY_HEX"
  tap_cidr: "10.200.0.0/16"
  tap_prefix: "btap"

ingress:
  addr: ":443"
  sandbox_domain: "sandboxes.example.com"
  tls_cert: "/etc/bowl/certs/wildcard.pem"
  tls_key: "/etc/bowl/certs/wildcard.key"
  allow_insecure: false

logging:
  level: "info"
  format: "json"

observability:
  admin_addr: "127.0.0.1:9090"
```

- `DB_PASSWORD`: Password for the `bowl` PostgreSQL role.
- `EGRESS_MASTER_KEY_HEX`: The 64-character hex key generated with `openssl rand -hex 32`.

Lock down permissions on `/etc/bowl/bowl.yaml` because it contains both your PostgreSQL password and `egress.master_key`:

```bash
sudo chmod 0600 /etc/bowl/bowl.yaml
sudo chown root:root /etc/bowl/bowl.yaml
```

For every configuration field, see the [Configuration reference](/docs/reference/configuration/).

## Run `bowld` with `systemd`

Bowl doesn't ship pre-built packages, container images, or a bundled `systemd` unit file. In production on Linux, create and manage a `systemd` unit yourself.

`bowld` with `--driver firecracker` and egress enabled runs as `root` so it can create TAP interfaces, attach eBPF TC programs, update `/proc/sys/net/ipv{4,6}/conf/<tap>/*`, and invoke Firecracker `jailer` (which drops privileges to `jailer_uid` and `jailer_gid` inside a chroot and cgroup).

Create `/etc/systemd/system/bowld.service` using this operator-managed example:

```ini
[Unit]
Description=Bowl sandbox and durable volume daemon
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/bowld --config /etc/bowl/bowl.yaml
Restart=on-failure
RestartSec=5s
TimeoutStopSec=30s
LimitNOFILE=1048576

[Install]
WantedBy=multi-user.target
```

Enable and start the service, then verify daemon health:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now bowld
sudo bowl health
```

Because `bowld` creates `/tmp/bowl/bowld.sock` with mode `0600` owned by the daemon's user (`root`), run local `bowl` commands with `sudo` or from the same account.

## Expose the control plane safely

The `/v1/` control plane API has **no built-in authentication and no built-in TLS**.

- **Local administration (recommended default)**: Leave `listen_addr: ""` empty and communicate over the local `0600` Unix socket (`/tmp/bowl/bowld.sock`).
- **Remote control plane access**: Bind `listen_addr` to loopback (`"127.0.0.1:8080"`) or a private management interface, and place an authenticating TLS reverse proxy (such as Nginx, Caddy, or Envoy) in front of it.

> [!CAUTION]
> Never bind `listen_addr` to `0.0.0.0` on an untrusted or public network. Any caller who reaches `/v1/` can create sandboxes, read volumes, and manage egress policies.

### Example Nginx reverse proxy for `/v1/`

If remote orchestration services need HTTPS access to the control plane, terminate TLS and enforce client certificate or bearer token authentication in your proxy before forwarding to `127.0.0.1:8080`:

```nginx
server {
    listen 443 ssl;
    server_name bowl-api.internal.example.com;

    ssl_certificate     /etc/nginx/certs/api.pem;
    ssl_certificate_key /etc/nginx/certs/api.key;
    ssl_client_certificate /etc/nginx/certs/client-ca.pem;
    ssl_verify_client on;

    client_max_body_size 32m;

    location /v1/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 300s;
    }
}
```

## Expose subdomain ingress

To serve sandbox web traffic on `https://PORT-SANDBOX_ID.SANDBOX_DOMAIN`:

1. Create a wildcard DNS `A` or `AAAA` record for `*.SANDBOX_DOMAIN` pointing to the Bowl host.
2. Provision a wildcard TLS certificate covering `*.SANDBOX_DOMAIN` and set `ingress.tls_cert` and `ingress.tls_key`.
3. Open TCP port `443` (or your configured `ingress.addr`) on your host firewall.

If you place an L4 TCP load balancer in front of `bowld`'s ingress port, pass TLS traffic through untouched so `bowld` can validate TLS SNI against the HTTP `Host` header.

## Verify your deployment

After starting `bowld`, run these checks:

1. Verify daemon, database, egress, and ingress status:

   ```bash
   sudo bowl health
   ```

2. Check that the Prometheus admin server responds locally if enabled:

   ```bash
   curl -fsS http://127.0.0.1:9090/metrics | head -n 20
   ```

3. Pull an OCI image and confirm background tasks complete cleanly:

   ```bash
   sudo bowl image pull alpine:latest
   sudo bowl task ls
   ```

## Next steps

- Tune disk, queue, and worker settings in [Performance tuning](/docs/operations/tuning/).
- Set up metrics, backups, and upgrades in [Monitoring and maintenance](/docs/operations/monitoring/).
- Review defense-in-depth controls in [Security and hardening](/docs/security/).
