---
title: Security and hardening
description: Harden Bowl in production with Firecracker Jailer, control plane access isolation, egress master key protection, default-deny networking, and TLS ingress.
lead: Bowl layers hardware virtualization, Firecracker Jailer confinement, eBPF egress filtering, proxy-side secret injection, and subdomain-isolated ingress to contain untrusted code. Follow this guide to harden every layer in production.
---

## Isolation architecture

Bowl enforces six security boundaries between untrusted guest workloads and your host infrastructure:

1. **Hardware virtualization**: Each sandbox runs inside a dedicated Firecracker KVM microVM with its own Linux kernel, eliminating shared-kernel container escapes.
2. **Firecracker Jailer confinement**: Wraps each microVM process in a chroot, drops privileges to a non-root UID and GID, and enforces cgroup CPU, memory, and PID limits.
3. **Host-only vsock agent channel**: Inside the guest, `bowl-agent` accepts vsock control connections only from host context ID (CID) `2`. Guest port `5200` is reserved and forbidden from ingress exposure.
4. **Kernel-level egress boundary**: On Linux, each sandbox receives a dedicated `/30` TAP device with IPv6 disabled, IPv4 forwarding disabled, and an eBPF TC ingress guard that drops all packets except ARP and IPv4 TCP from the sandbox's assigned MAC and IP to its dedicated host proxy port.
5. **L7 egress policy and secret vault**: All outbound requests pass through a per-sandbox HTTP/HTTPS CONNECT proxy with default-deny rules, SSRF and DNS-rebinding checks, AES-256-GCM encrypted secrets, and proxy-side header injection.
6. **Subdomain-isolated ingress**: Each exposed port maps to `PORT-SANDBOX_ID.SANDBOX_DOMAIN`, enforcing browser origin isolation, private HMAC-SHA256 authentication, TLS 1.2+, and strict SNI matching.

## Enforce Firecracker Jailer

By default, `bowld` can launch `firecracker` directly without Jailer. In production, require Firecracker Jailer so a compromised VMM process can't run as `root` or browse the host filesystem.

Configure the following keys in `/etc/bowl/bowl.yaml`:

```yaml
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
```

- Set `firecracker.require_jailer: true` so `bowld` refuses to boot any sandbox if Jailer isn't configured.
- Use a dedicated non-root `jailer_uid` (`> 0`) and `jailer_gid` (`> 0`). Bowl restricts sandbox sockets to mode `0660` with group `jailer_gid`.
- Keep `firecracker.chroot_base_dir` short (such as `/run/bowl/j`) so `blk.sock` and `vsock.sock` paths stay under Linux's 100-byte Unix socket limit.
- Set cgroup v2 CPU, memory, and PID limits to contain fork bombs and memory exhaustion.

## Protect the control plane and admin endpoints

Neither the `/v1/` control plane API nor the `observability.admin_addr` server includes built-in authentication or built-in TLS.

### Control plane (`/v1/`)

- **Prefer the local Unix socket**: Leave `listen_addr: ""` empty. `bowld` creates `/tmp/bowl/bowld.sock` with mode `0600` owned by the OS account running `bowld`.
- **Authenticate remote TCP access**: If remote services call `/v1/`, bind `listen_addr` to `127.0.0.1:8080` (or a private management interface) and terminate TLS with mutual TLS or strong token authentication in an upstream reverse proxy. See [Production deployment](/docs/deployment/) for an Nginx example.

### Observability admin server

- Bind `observability.admin_addr` strictly to loopback (`"127.0.0.1:9090"`) or a `0600` Unix socket (`"unix:///run/bowl/admin.sock"`).
- Never expose `/debug/pprof/` or `/debug/flight-recorder` to external networks.

> [!CAUTION]
> Never expose `listen_addr` or `observability.admin_addr` on `0.0.0.0` over an untrusted network. Unauthenticated access to `/v1/` grants full control over sandboxes, volumes, and egress rules.

## Protect `bowl.yaml` and `egress.master_key`

`/etc/bowl/bowl.yaml` contains sensitive credentials, including your PostgreSQL connection string (`database.url`) and your 32-byte (64-hex-character) `egress.master_key`.

- Restrict file permissions to `0600` (owned by `root:root`) or `0640` for a dedicated operator group. Never leave `bowl.yaml` world-readable.
- On the `firecracker` driver, `egress.master_key` is mandatory whenever egress is enabled (`egress.disabled: false`). `bowld` refuses to start if the key is missing or malformed.
- `bowld` encrypts every egress secret in PostgreSQL with AES-256-GCM using `egress.master_key` and binds each ciphertext to its `secret_id` as additional authenticated data (AAD). Plaintext secret values are never returned by the API or CLI.
- Store an encrypted offline backup of `egress.master_key`. If the key is lost, existing encrypted secrets can't be recovered.

## Harden outbound egress and secrets

When egress is enabled, every sandbox starts with a default-deny policy unless you attach a permissive policy explicitly. Keep the following safeguards in place:

- **Keep `allow_private_ips: false` (default)**: Blocks RFC1918 private ranges, loopback, link-local and cloud metadata addresses (`169.254.0.0/16`), CGNAT (`100.64.0.0/10`), multicast, and IPv6 private/ULA/link-local/mapped ranges. Bowl's `SafeDialer` resolves hostnames and checks every resolved IP before dialing to prevent DNS rebinding.
- **Allowlist only required domains and ports**: Omit `--allowed-port` to stick to ports `80` (HTTP) and `443` (HTTPS CONNECT), or pass an explicit minimal list. Deny rules always override allow rules.
- **Inject secrets at the proxy, never inside guest environment variables**: Store API keys with `bowl egress secret create --value-stdin` and bind them to narrow `allowed_hosts` and `header_names`. When secrets are bound, Bowl generates an ephemeral per-sandbox CA (`/run/bowl-egress-ca.pem`) and injects the real credential only into matching headers on allowed hosts. If guest code sends a placeholder to a non-allowed host, Bowl detects and blocks the leak.
- **Keep egress tunnel limits in mind**: The L7 proxy caps concurrent tunnels (`128`), idle tunnel time (`5m`), and maximum tunnel lifetime (`1h`), and writes redacted request logs to PostgreSQL for review with `bowl egress audit`.

For full egress policy and secret management workflows, see [Egress and secret injection](/docs/features/egress/).

## Harden ingress routing

If you enable subdomain ingress (`ingress.addr` and `ingress.sandbox_domain`):

- **Keep TLS enforced**: Never set `ingress.allow_insecure: true` in production. Provide a valid wildcard TLS certificate (`ingress.tls_cert` and `ingress.tls_key`) with TLS 1.2 or newer.
- **Preserve SNI verification**: Avoid terminating TLS in front of `bowld` unless your proxy enforces equivalent SNI-to-`Host` matching; `bowld` natively rejects mismatches with `421 Misdirected Request`.
- **Keep sandboxes private by default**: Avoid `--ingress-public` unless the exposed service is intentionally public and independently authenticated. Private sandboxes require `X-Bowl-Ingress-Token` or the one-time `/_bowl/auth` exchange that issues an `HttpOnly; Secure; SameSite=Lax` `__Host-bowl_ingress` cookie, strips credentials before proxying to the guest, and enforces exact `Origin` checks on cookie-authenticated WebSocket upgrades.
- **Enforce rate and connection caps**: Set conservative `sandbox.ingress_rate_bytes_per_sec` and `--ingress-max-conns` values to prevent bandwidth exhaustion.

For ingress setup details, see [Ingress routing](/docs/features/ingress/).

## Registry and image hygiene

- **Keep `oci.insecure: false` (default)**: Never allow plain HTTP image pulls in production.
- **Account for anonymous-only pulls**: Bowl currently pulls OCI images anonymously without registry credentials. Mirror internal or proprietary images only into a network-isolated private registry reachable from the Bowl host, and verify image digests before pulling.
- **Pin rootfs image digests**: Reference immutable `sha256` digests instead of mutable tags such as `:latest` when creating production `rootfs` volumes.

## Production hardening checklist

- [ ] `driver: "firecracker"` and `firecracker.require_jailer: true` with non-root `jailer_uid` and `jailer_gid`
- [ ] Firecracker cgroup v2 CPU, memory, and PID limits configured
- [ ] `listen_addr` empty (Unix socket `0600`) or bound to `127.0.0.1` behind an authenticating TLS reverse proxy
- [ ] `observability.admin_addr` disabled or bound to `127.0.0.1` / `0600` Unix socket
- [ ] `/etc/bowl/bowl.yaml` mode `0600` with `egress.master_key` backed up securely
- [ ] `egress.disabled: false` with default-deny policies and `allow_private_ips: false`
- [ ] `ingress.allow_insecure: false` with a valid wildcard TLS certificate and `--ingress-public=false`
- [ ] `oci.insecure: false`

## Next steps

- Follow [Production deployment](/docs/deployment/) to configure `systemd`, storage paths, and reverse proxies.
- Try proxy-side credentials end-to-end in [Call external APIs with egress secret injection](/docs/tutorials/egress-secrets/).
