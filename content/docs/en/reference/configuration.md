---
title: Configuration reference
description: Complete schema, defaults, CLI flags, and environment variables for bowl.yaml.
lead: Both bowld and the bowl CLI read a single unified YAML file named bowl.yaml. This reference documents configuration precedence, file discovery, and every supported key.
---

## Precedence and file discovery

Bowl resolves settings from highest to lowest precedence:

1. Command-line flags (`bowld` or `bowl`)
2. `BOWL_*` environment variables
3. `bowl.yaml`
4. Built-in defaults

When neither `--config` nor `BOWL_CONFIG` is set, Bowl searches for `bowl.yaml` in the following order and loads the first file it finds:

1. `./bowl.yaml`
2. `$HOME/.config/bowl/bowl.yaml`
3. `/etc/bowl/bowl.yaml`

To skip automatic file search on `bowld`, pass `--config ""`. Bowl rejects unknown keys in `bowl.yaml` on startup so typos fail fast.

## Top-level and server settings

| YAML key | Type | Default | `bowld` flag | Environment variable | Notes |
| --- | --- | --- | --- | --- | --- |
| `data_dir` | string | `"./data"` | `--data-dir` | `BOWL_DATA_DIR` | Root directory for objects, blocks, and sandbox runtime state |
| `unix_socket` | string | `"/tmp/bowl/bowld.sock"` | `--unix-socket` | `BOWL_UNIX_SOCKET` | Control plane Unix domain socket path (created with mode `0600`) |
| `listen_addr` | string | `""` | `--listen-addr` | `BOWL_LISTEN_ADDR` | Optional plain HTTP TCP address for `/v1/` (disabled when empty) |
| `driver` | string | `"auto"` | `--driver` | `BOWL_DRIVER` | Sandbox driver: `auto`, `firecracker`, or `mock` |
| `server.shutdown_timeout` | duration | `"15s"` | `--server-shutdown-timeout` | `BOWL_SERVER_SHUTDOWN_TIMEOUT` | Maximum time to stop active sandboxes and HTTP servers on exit |
| `server.read_header_timeout` | duration | `"10s"` | `--server-read-header-timeout` | `BOWL_SERVER_READ_HEADER_TIMEOUT` | Maximum time to read HTTP request headers |
| `server.idle_timeout` | duration | `"60s"` | `--server-idle-timeout` | `BOWL_SERVER_IDLE_TIMEOUT` | Keep-alive idle timeout for HTTP connections |

> [!CAUTION]
> The `/v1/` control API has no built-in authentication or TLS. Leave `listen_addr` empty to use the local `0600` Unix socket, or bind `listen_addr` to `127.0.0.1` behind an authenticating TLS reverse proxy.

## Database, object store, layer, and OCI settings

| YAML key | Type | Default | `bowld` flag | Environment variable | Notes |
| --- | --- | --- | --- | --- | --- |
| `database.url` | string | `""` | `--database-url` | `BOWL_DATABASE_URL` | Required PostgreSQL connection URL |
| `objectstore.max_object_size` | int64 | `67108864` | `--objectstore-max-object-size` | `BOWL_OBJECTSTORE_MAX_OBJECT_SIZE` | Maximum immutable object size in bytes (default 64 MiB; minimum 64 KiB) |
| `layer.pack_threshold` | int64 | `67108864` | `--layer-pack-threshold` | `BOWL_LAYER_PACK_THRESHOLD` | Layer packing threshold in bytes (default 64 MiB) |
| `oci.default_platform` | string | `""` | `--oci-default-platform` | `BOWL_OCI_DEFAULT_PLATFORM` | Default `os/arch[/variant]` when pulling images (defaults to host OS and architecture) |
| `oci.insecure` | bool | `false` | `--oci-insecure` | `BOWL_OCI_INSECURE` | Allow pulling Open Container Initiative (OCI) images over plain HTTP |

## Volume and background task settings

| YAML key | Type | Default | `bowld` flag | Environment variable | Notes |
| --- | --- | --- | --- | --- | --- |
| `volume.block_data_dir` | string | `""` | `--volume-block-data-dir` | `BOWL_VOLUME_BLOCK_DATA_DIR` | Directory for ext4 image caches and branch deltas (defaults to `<data_dir>/blocks`) |
| `volume.block_direct_io` | bool | `false` | `--volume-block-direct-io` | `BOWL_VOLUME_BLOCK_DIRECT_IO` | Open branch `.delta` files with `O_DIRECT` on Linux |
| `volume.max_cached_images` | int | `16` | `--volume-max-cached-images` | `BOWL_VOLUME_MAX_CACHED_IMAGES` | Maximum idle cached ext4 base images kept open |
| `volume.default_max_bytes` | int64 | `17179869184` | `--volume-default-max-bytes` | `BOWL_VOLUME_DEFAULT_MAX_BYTES` | Default per-volume storage quota in bytes (16 GiB) |
| `task.concurrency` | int | `4` | `--task-concurrency` | `BOWL_TASK_CONCURRENCY` | Number of concurrent background task workers (minimum `1`) |
| `task.worker_id` | string | `""` | `--task-worker-id` | `BOWL_TASK_WORKER_ID` | Custom worker identifier (auto-generated when empty) |
| `task.poll_interval` | duration | `"1s"` | `--task-poll-interval` | `BOWL_TASK_POLL_INTERVAL` | Polling fallback interval alongside PostgreSQL `LISTEN/NOTIFY` |
| `task.lease_ttl` | duration | `"30s"` | `--task-lease-ttl` | `BOWL_TASK_LEASE_TTL` | Task worker lease duration |
| `task.reclaim_interval` | duration | `"0s"` | `--task-reclaim-interval` | `BOWL_TASK_RECLAIM_INTERVAL` | Interval for reclaiming expired task leases (`0s` derives automatically) |
| `task.base_backoff` | duration | `"1s"` | `--task-base-backoff` | `BOWL_TASK_BASE_BACKOFF` | Initial exponential retry backoff for failed tasks |
| `task.max_backoff` | duration | `"60s"` | `--task-max-backoff` | `BOWL_TASK_MAX_BACKOFF` | Maximum retry backoff for failed tasks |

## Sandbox, Firecracker, and vhost-user-blk settings

| YAML key | Type | Default | `bowld` flag | Environment variable | Notes |
| --- | --- | --- | --- | --- | --- |
| `sandbox.work_dir` | string | `""` | `--sandbox-work-dir` | `BOWL_SANDBOX_WORK_DIR` | Parent directory for per-sandbox runtime directories (defaults to `data_dir`) |
| `sandbox.lease_ttl` | duration | `"60s"` | `--sandbox-lease-ttl` | `BOWL_SANDBOX_LEASE_TTL` | Volume mount lease TTL for sandboxes (host FUSE mounts use a built-in `60s` default TTL) |
| `sandbox.ingress_rate_bytes_per_sec` | int64 | `52428800` | `--sandbox-ingress-rate-bytes-per-sec` | `BOWL_SANDBOX_INGRESS_RATE_BYTES_PER_SEC` | Default per-sandbox ingress bandwidth cap (50 MiB/s) |
| `firecracker.bin` | string | `""` | `--firecracker-bin` | `BOWL_FIRECRACKER_BIN` | Path to the `firecracker` binary (defaults to `firecracker` in `PATH`) |
| `firecracker.jailer_bin` | string | `""` | `--jailer-bin` | `BOWL_JAILER_BIN`, `BOWL_FIRECRACKER_JAILER_BIN` | Path to the Firecracker `jailer` binary |
| `firecracker.kernel_image` | string | `""` | `--kernel-image` | `BOWL_KERNEL_IMAGE`, `BOWL_FIRECRACKER_KERNEL_IMAGE` | Path to the uncompressed Linux guest `vmlinux` kernel image |
| `firecracker.kernel_boot_args` | string | `""` | `--kernel-boot-args` | `BOWL_KERNEL_BOOT_ARGS`, `BOWL_FIRECRACKER_KERNEL_BOOT_ARGS` | Custom kernel command line (uses built-in defaults when empty) |
| `firecracker.chroot_base_dir` | string | `""` | `--chroot-base-dir` | `BOWL_CHROOT_BASE_DIR`, `BOWL_FIRECRACKER_CHROOT_BASE_DIR` | Jailer chroot root directory (defaults to `/run/bowl/j`; keep short so socket paths stay under 100 bytes) |
| `firecracker.jailer_uid` | int | `0` | `--jailer-uid` | `BOWL_JAILER_UID`, `BOWL_FIRECRACKER_JAILER_UID` | Non-root UID dropped to by Jailer (must be greater than `0` when using Jailer) |
| `firecracker.jailer_gid` | int | `0` | `--jailer-gid` | `BOWL_JAILER_GID`, `BOWL_FIRECRACKER_JAILER_GID` | Non-root GID dropped to by Jailer (must be greater than `0` when using Jailer) |
| `firecracker.socket_wait_timeout` | duration | `"5s"` | `--firecracker-socket-wait-timeout` | `BOWL_FIRECRACKER_SOCKET_WAIT_TIMEOUT` | Timeout waiting for the Firecracker API socket |
| `firecracker.shutdown_timeout` | duration | `"5s"` | `--firecracker-shutdown-timeout` | `BOWL_FIRECRACKER_SHUTDOWN_TIMEOUT` | Timeout for microVM shutdown |
| `firecracker.api_timeout` | duration | `"10s"` | `--firecracker-api-timeout` | `BOWL_FIRECRACKER_API_TIMEOUT` | Timeout for Firecracker local API requests |
| `firecracker.cgroup_version` | string | `"2"` | `--firecracker-cgroup-version` | `BOWL_FIRECRACKER_CGROUP_VERSION` | Cgroup version passed to Jailer (`"1"` or `"2"`) |
| `firecracker.cgroup_cpu_quota` | string | `""` | `--firecracker-cgroup-cpu-quota` | `BOWL_FIRECRACKER_CGROUP_CPU_QUOTA` | Optional Jailer CPU quota limit |
| `firecracker.cgroup_memory_max` | string | `""` | `--firecracker-cgroup-memory-max` | `BOWL_FIRECRACKER_CGROUP_MEMORY_MAX` | Optional Jailer memory limit |
| `firecracker.cgroup_pids_max` | int | `0` | `--firecracker-cgroup-pids-max` | `BOWL_FIRECRACKER_CGROUP_PIDS_MAX` | Optional Jailer process count limit (`0` disables) |
| `firecracker.require_jailer` | bool | `false` | `--firecracker-require-jailer` | `BOWL_FIRECRACKER_REQUIRE_JAILER` | Refuse to start Firecracker sandboxes unless Jailer is configured |
| `vhostblk.num_queues` | int | `1` | `--vhostblk-num-queues` | `BOWL_VHOSTBLK_NUM_QUEUES` | Number of `vhost-user-blk` virtqueues per sandbox |
| `vhostblk.max_queue_size` | int | `256` | `--vhostblk-max-queue-size` | `BOWL_VHOSTBLK_MAX_QUEUE_SIZE` | Virtqueue ring size (must be a power of 2 and at most `65535`) |
| `vhostblk.iops_per_sec` | int64 | `0` | `--vhostblk-iops-per-sec` | `BOWL_VHOSTBLK_IOPS_PER_SEC` | Per-sandbox block IOPS cap (`0` means unlimited) |
| `vhostblk.bytes_per_sec` | int64 | `0` | `--vhostblk-bytes-per-sec` | `BOWL_VHOSTBLK_BYTES_PER_SEC` | Per-sandbox block throughput cap in bytes per second (`0` means unlimited) |

### Firecracker network rate limiters

Configure default per-sandbox RX and TX token-bucket rate limiters in `bowl.yaml` or through environment variables. These keys don't have `bowld` CLI flags.

- `firecracker.default_net_rx_rate.bandwidth.{size, one_time_burst, refill_time_ms}`
- `firecracker.default_net_rx_rate.ops.{size, one_time_burst, refill_time_ms}`
- `firecracker.default_net_tx_rate.bandwidth.{size, one_time_burst, refill_time_ms}`
- `firecracker.default_net_tx_rate.ops.{size, one_time_burst, refill_time_ms}`

Each field is an `int64` with default `0` (disabled). The corresponding environment variables follow the pattern `BOWL_FIRECRACKER_DEFAULT_NET_{RX,TX}_RATE_{BANDWIDTH,OPS}_{SIZE,ONE_TIME_BURST,REFILL_TIME_MS}`.

## Egress and ingress settings

| YAML key | Type | Default | `bowld` flag | Environment variable | Notes |
| --- | --- | --- | --- | --- | --- |
| `egress.disabled` | bool | `false` | `--disable-egress` | `BOWL_DISABLE_EGRESS`, `BOWL_EGRESS_DISABLED` | Disable per-sandbox egress proxy and TAP isolation |
| `egress.master_key` | string | `""` | `--egress-master-key` | `BOWL_EGRESS_MASTER_KEY` | 64-character hex string (32 bytes) for AES-256-GCM secret encryption; required for `firecracker` unless egress is disabled |
| `egress.tap_cidr` | string | `""` | `--tap-cidr` | `BOWL_TAP_CIDR`, `BOWL_EGRESS_TAP_CIDR` | IPv4 CIDR pool for `/30` sandbox TAP subnets (defaults to `10.200.0.0/16`) |
| `egress.tap_prefix` | string | `""` | `--tap-prefix` | `BOWL_TAP_PREFIX`, `BOWL_EGRESS_TAP_PREFIX` | Host TAP interface prefix (defaults to `btap`; maximum 8 characters) |
| `egress.dial_timeout` | duration | `"15s"` | `--egress-dial-timeout` | `BOWL_EGRESS_DIAL_TIMEOUT` | Upstream dial timeout for the egress proxy |
| `ingress.addr` | string | `""` | `--ingress-addr` | `BOWL_INGRESS_ADDR` | Listen address for the subdomain ingress proxy (disabled when empty) |
| `ingress.sandbox_domain` | string | `""` | `--sandbox-domain` | `BOWL_SANDBOX_DOMAIN`, `BOWL_INGRESS_SANDBOX_DOMAIN` | Base wildcard domain for `<port>-<sandbox-id>.<domain>` (required when `ingress.addr` is set) |
| `ingress.tls_cert` | string | `""` | `--ingress-tls-cert` | `BOWL_INGRESS_TLS_CERT` | Path to wildcard TLS certificate PEM file |
| `ingress.tls_key` | string | `""` | `--ingress-tls-key` | `BOWL_INGRESS_TLS_KEY` | Path to wildcard TLS private key PEM file |
| `ingress.allow_insecure` | bool | `false` | `--ingress-allow-insecure` | `BOWL_INGRESS_ALLOW_INSECURE` | Allow plain HTTP ingress without TLS (use for local testing only) |
| `ingress.response_header_timeout` | duration | `"15s"` | `--ingress-response-header-timeout` | `BOWL_INGRESS_RESPONSE_HEADER_TIMEOUT` | Maximum wait time for guest response headers |
| `ingress.idle_conn_timeout` | duration | `"60s"` | `--ingress-idle-conn-timeout` | `BOWL_INGRESS_IDLE_CONN_TIMEOUT` | Idle keep-alive timeout for upstream guest connections |
| `ingress.max_response_header_bytes` | int64 | `65536` | `--ingress-max-response-header-bytes` | `BOWL_INGRESS_MAX_RESPONSE_HEADER_BYTES` | Maximum upstream response header size in bytes (64 KiB) |

## Logging, observability, and client settings

| YAML key | Type | Default | `bowld` / `bowl` flag | Environment variable | Notes |
| --- | --- | --- | --- | --- | --- |
| `logging.level` | string | `"info"` | `--log-level` | `BOWL_LOG_LEVEL`, `BOWL_LOGGING_LEVEL` | Log verbosity: `debug`, `info`, `warn`, or `error` |
| `logging.format` | string | `"json"` | `--log-format` | `BOWL_LOG_FORMAT`, `BOWL_LOGGING_FORMAT` | Log encoding: `json` or `text` |
| `observability.admin_addr` | string | `""` | `--observability-admin-addr` | `BOWL_ADMIN_ADDR`, `BOWL_OBSERVABILITY_ADMIN_ADDR` | Listen address for `/metrics`, `/debug/pprof/`, and `/debug/flight-recorder` (`host:port` or `unix:///path`) |
| `observability.slow_fuse_threshold` | duration | `"100ms"` | `--observability-slow-fuse-threshold` | `BOWL_OBSERVABILITY_SLOW_FUSE_THRESHOLD` | Threshold for logging slow FUSE bridge requests |
| `observability.slow_block_threshold` | duration | `"100ms"` | `--observability-slow-block-threshold` | `BOWL_OBSERVABILITY_SLOW_BLOCK_THRESHOLD` | Threshold for logging slow block I/O operations |
| `observability.flight_recorder_enabled` | bool | `false` | `--observability-flight-recorder-enabled` | `BOWL_OBSERVABILITY_FLIGHT_RECORDER_ENABLED` | Enable Go `runtime/trace` flight recorder snapshots |
| `observability.flight_recorder_min_age` | duration | `"10s"` | `--observability-flight-recorder-min-age` | `BOWL_OBSERVABILITY_FLIGHT_RECORDER_MIN_AGE` | Minimum trace retention window for the flight recorder |
| `observability.flight_recorder_max_bytes` | int64 | `10485760` | `--observability-flight-recorder-max-bytes` | `BOWL_OBSERVABILITY_FLIGHT_RECORDER_MAX_BYTES` | Maximum trace buffer size in bytes (10 MiB) |
| `client.host` | string | `""` | `bowl --host` | `BOWL_HOST`, `BOWL_CLIENT_HOST` | Default HTTP or HTTPS control plane URL for `bowl` |
| `client.socket` | string | `""` | `bowl --socket` | `BOWL_SOCKET`, `BOWL_CLIENT_SOCKET` | Default Unix socket path for `bowl` |
| `client.json` | bool | `false` | `bowl --json` | `BOWL_JSON`, `BOWL_CLIENT_JSON` | Enable JSON output by default in `bowl` |
| `client.quiet` | bool | `false` | `bowl --quiet` | `BOWL_QUIET`, `BOWL_CLIENT_QUIET` | Enable quiet ID-only output by default in `bowl` |

## Example configuration file

The following example shows a minimal production `bowl.yaml` for a Linux host using Firecracker, Jailer, and local observability. Replace the placeholder values with your environment settings.

```yaml
data_dir: "/var/lib/bowl/data"
unix_socket: "/tmp/bowl/bowld.sock"
driver: "firecracker"

database:
  url: "postgres://bowl:DB_PASSWORD@127.0.0.1:5432/bowl?sslmode=disable"

firecracker:
  bin: "/usr/local/bin/firecracker"
  jailer_bin: "/usr/local/bin/jailer"
  kernel_image: "/var/lib/bowl/vmlinux"
  chroot_base_dir: "/run/bowl/j"
  jailer_uid: 1000
  jailer_gid: 1000
  require_jailer: true

egress:
  master_key: "HEX_64_CHAR_MASTER_KEY"

observability:
  admin_addr: "127.0.0.1:9090"
```

- `DB_PASSWORD`: The PostgreSQL password for the `bowl` role.
- `HEX_64_CHAR_MASTER_KEY`: A 32-byte hex-encoded encryption key generated with `openssl rand -hex 32`.

## Next steps

- Review production host layout and Jailer setup in [Production deployment](/docs/deployment/).
- Tune block I/O, caching, and task workers in [Performance tuning](/docs/operations/tuning/).
