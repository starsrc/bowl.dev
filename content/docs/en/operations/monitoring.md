---
title: Monitoring and maintenance
description: Monitor Bowl health, Prometheus metrics, structured logs, and background tasks, and perform garbage collection, backups, restores, and upgrades.
lead: Operate Bowl reliably by tracking daemon health, background cache tasks, Prometheus metrics, and slow-operation logs, and by maintaining regular PostgreSQL and disk backups.
---

## Check daemon health

Run `bowl health` (or send `GET /v1/health`) to inspect daemon status, database pool utilization, task queue counts, active sandboxes, active FUSE mounts, and base image cache usage:

```bash
bowl health
```

The output looks similar to the following:

```text
STATUS            ok
DRIVER            firecracker
DATABASE          ok
EGRESS            true
INGRESS           true
SANDBOX_DOMAIN    sandboxes.example.com
DB_POOL           acquired=0 idle=4 total=4 max=32 empty_acquire=0
TASKS             success=42
ACTIVE_SANDBOXES  3
IMAGE_CACHE       total=4 idle=1
```

If PostgreSQL is unreachable, `GET /v1/health` returns HTTP `503 Service Unavailable`. Pass `--json` to `bowl health` for machine-readable monitoring checks.

## Monitor and retry background tasks

Bowl uses a PostgreSQL-backed outbox queue for asynchronous work:

- `build_layer_cache`: Builds compressed raw tree and ext4 metadata caches after a commit and moves commit status from `processing` to `success` (or `failed`).
- `reclaim_layer`: Deletes unreferenced layers, cache blobs, and objects after volume, branch, or commit removal.

Tasks retry automatically up to 3 attempts with exponential backoff (`task.base_backoff` to `task.max_backoff`).

### Inspect failing or queued tasks

To list tasks filtered by status, module, or kind:

```bash
bowl task ls --status failed
bowl task ls --kind build_layer_cache --limit 20
```

To inspect a specific task and view per-attempt execution logs:

```bash
bowl task inspect TASK_ID
bowl task logs TASK_ID --limit 20
```

- `TASK_ID`: Task ID returned by `bowl task ls`.

### Retry a failed task

After resolving the underlying cause (such as a full disk or transient database outage), retry the task:

```bash
bowl task retry TASK_ID --reset-attempts
```

If a task is blocked on a failed dependency that you want to skip, add `--bypass-dependency`. To retry cache generation directly for a specific volume commit, run:

```bash
bowl volume retry-cache VOLUME_ID COMMIT_ID --reset-attempts
```

- `VOLUME_ID`: Volume ID returned by `bowl volume ls`.
- `COMMIT_ID`: Commit ID returned by `bowl volume log VOLUME_ID`.

## Structured logging and tracing

`bowld` writes structured logs (`log/slog`) to `stderr`. Configure verbosity and format in `bowl.yaml`:

```yaml
logging:
  level: "info"   # debug, info, warn, error
  format: "json"  # json or text
```

Every `/v1/` HTTP request extracts W3C `traceparent` or `X-Request-ID` headers (or generates a 32-hex trace ID), echoes both headers on the response, attaches `trace_id` to every log line, and propagates the trace context into background tasks and `bowl-agent` vsock calls.

To surface I/O outliers in logs, adjust the slow-operation thresholds:

```yaml
observability:
  slow_fuse_threshold: "100ms"
  slow_block_threshold: "100ms"
```

Slow FUSE requests log `fuse.http_slow_or_error`, and slow block operations log block I/O warnings.

## Metrics, `pprof`, and flight recorder

The admin observability server is disabled by default. Enable it in `bowl.yaml` by binding `observability.admin_addr` to loopback or a `0600` Unix socket:

```yaml
observability:
  admin_addr: "127.0.0.1:9090"
  flight_recorder_enabled: true
  flight_recorder_min_age: "10s"
  flight_recorder_max_bytes: 10485760
```

> [!CAUTION]
> The observability admin server has no authentication. Always bind `observability.admin_addr` to `127.0.0.1` or `unix:///run/bowl/admin.sock` (mode `0600`). Never expose `/debug/pprof/` or `/debug/flight-recorder` publicly.

### Prometheus `/metrics`

Scrape `http://127.0.0.1:9090/metrics` with Prometheus or any OpenMetrics scraper. Key metric families include:

| Subsystem | Key metrics | What to watch |
| --- | --- | --- |
| Control API | `bowl_http_requests_total`, `bowl_http_request_duration_seconds` | HTTP 5xx rates and slow API calls |
| Sandboxes | `bowl_sandboxes_active` | Active microVM count against host memory and CPU |
| Block and ext4 | `bowl_ext4blk_reads_total`, `bowl_ext4blk_writes_total`, `bowl_ext4blk_cow_faults_total`, `bowl_ext4blk_errors_total`, `bowl_ext4blk_op_duration_seconds`, `bowl_ext4blk_image_cache_total`, `bowl_ext4blk_image_cache_idle` | `objectstore_miss` read spikes, error counts, and cache churn |
| `vhost-user-blk` | `bowl_vhostblk_ops_total`, `bowl_vhostblk_bytes_total`, `bowl_vhostblk_inflight`, `bowl_vhostblk_op_duration_seconds` | High in-flight depth or latency spikes |
| Object store | `bowl_objectstore_ops_total`, `bowl_objectstore_bytes_total`, `bowl_objectstore_op_duration_seconds` | Local disk latency and throughput |
| PostgreSQL pool | `bowl_pgx_pool_acquired_conns`, `bowl_pgx_pool_idle_conns`, `bowl_pgx_pool_total_conns`, `bowl_pgx_pool_max_conns`, `bowl_pgx_pool_empty_acquire_total`, `bowl_pgx_pool_empty_acquire_wait_seconds_total` | Non-zero `empty_acquire` counts indicating pool exhaustion |
| Tasks | `bowl_task_runs_total`, `bowl_task_duration_seconds`, `bowl_task_queue_depth` | Growing `pending` depth or `failed` task rates |
| FUSE mounts | `bowl_fuse_active_mounts` | Leaked or unexpectedly high host FUSE mounts |
| Egress | `bowl_egress_requests_total`, `bowl_egress_bytes_total`, `bowl_egress_audit_errors_total`, `bowl_egress_audit_duration_seconds` | Denied request bursts and audit write errors |
| Ingress | `bowl_ingress_requests_total`, `bowl_ingress_bytes_total`, `bowl_ingress_upstream_errors_total` | Guest upstream failures or 429 rate-limit spikes |

The `/metrics` endpoint also exports standard Go runtime metrics (`go_*`).

### Profiling and flight recorder snapshots

When investigating latency spikes or memory growth, collect standard Go `pprof` profiles from `http://127.0.0.1:9090/debug/pprof/` (`profile`, `heap`, `goroutine`, `trace`).

If `observability.flight_recorder_enabled: true` is set, trigger an on-demand Go runtime trace snapshot covering recent activity:

```bash
curl -fsS -X POST http://127.0.0.1:9090/debug/flight-recorder \
  -o bowl-flight-trace.out
go tool trace bowl-flight-trace.out
```

`bowld` enforces a 30-second cooldown between flight recorder dumps (returning HTTP `429` during cooldown, or `503` if disabled).

## Run garbage collection

Removing volumes, branches, and commits schedules `reclaim_layer` background tasks automatically. To prune unreferenced OCI images and their orphaned layers, run:

```bash
bowl gc
```

The command reports the count of deleted images and reclaimed layer IDs:

```text
DELETED_IMAGES  2
DELETED_LAYERS  lyr_01j9example0001,lyr_01j9example0002
```

## Back up and restore Bowl

Bowl doesn't include built-in `bowl backup` or `bowl restore` CLI commands. Back up Bowl using standard PostgreSQL and filesystem tools.

> [!WARNING]
> Always back up `egress.master_key` from `/etc/bowl/bowl.yaml` alongside PostgreSQL. Egress secrets are encrypted in PostgreSQL with AES-256-GCM using `egress.master_key`; if you lose the key, stored secrets can't be decrypted.

### Back up a Bowl node

To guarantee consistency between PostgreSQL metadata and local disk blobs, stop `bowld` (or quiesce all volume writes and sandboxes) before copying data:

1. Stop `bowld`:

   ```bash
   sudo systemctl stop bowld
   ```

2. Dump the PostgreSQL database:

   ```bash
   pg_dump --format=custom --file=/backups/bowl-pg.dump \
     "postgres://bowl:DB_PASSWORD@127.0.0.1:5432/bowl"
   ```

3. Archive `data_dir` (`objects/` and `blocks/`):

   ```bash
   sudo tar --create --zstd --file /backups/bowl-data.tar.zst \
     -C /var/lib/bowl/data objects blocks
   ```

4. Copy `/etc/bowl/bowl.yaml` to your encrypted secrets or backup store.
5. Start `bowld`:

   ```bash
   sudo systemctl start bowld
   ```

### Restore a Bowl node

1. Ensure `bowld` is stopped.
2. Restore the PostgreSQL dump into a clean database with `pg_restore`.
3. Extract `objects/` and `blocks/` back into `data_dir` (and `volume.block_data_dir` if stored separately).
4. Restore `/etc/bowl/bowl.yaml` with the original `egress.master_key` and mode `0600`.
5. Start `bowld` and verify with `sudo bowl health` and `sudo bowl volume ls`.

## Upgrade Bowl binaries

When upgrading `bowld`, `bowl`, and `bowl-agent`:

1. Build or obtain the updated binaries (see [Build from source and contribute](/docs/development/)).
2. Stop `bowld` gracefully:

   ```bash
   sudo systemctl stop bowld
   ```

   `bowld` shuts down running sandboxes within `server.shutdown_timeout` (default `15s`). Any sandboxes left marked `running` in PostgreSQL are reconciled to `stopped` on startup, and in-memory ingress routes clear.
3. Replace `/usr/local/bin/bowld`, `/usr/local/bin/bowl`, and `/usr/local/bin/bowl-agent`.
4. Start `bowld`:

   ```bash
   sudo systemctl start bowld
   sudo bowl health
   ```

   `bowld` runs any new PostgreSQL schema migrations automatically on startup.
5. If `bowl-agent` changed, rebuild or update the rootfs images you use to boot Firecracker sandboxes so guests run the matching agent binary.

## Next steps

- Review host and network hardening controls in [Security and hardening](/docs/security/).
- Tune worker concurrency and cache sizes in [Performance tuning](/docs/operations/tuning/).
- Check common operational errors in [Frequently asked questions](/docs/faq/).
