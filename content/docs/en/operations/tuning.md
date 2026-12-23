---
title: Performance tuning
description: Optimize Bowl storage, vhost-user-blk queues, background task workers, and network or cgroup limits in bowl.yaml.
lead: Bowl ships with conservative defaults suitable for general workloads. Adjust disk placement, block queues, image caching, and task workers in `bowl.yaml` to match your concurrency and durability requirements.
---

## Separate PostgreSQL from sandbox block I/O

Before tuning `bowl.yaml`, verify your host storage topology:

- **Isolate `PGDATA`**: Run PostgreSQL on a separate SSD or NVMe volume from `data_dir` and `volume.block_data_dir`. Commit metadata, layer trees, and task outbox updates generate frequent PostgreSQL WAL flushes that otherwise compete with sandbox block I/O.
- **Mount fast local storage for `volume.block_data_dir`**: If your host has a smaller ultra-fast NVMe drive and a larger general-purpose volume, point `volume.block_data_dir` at the faster drive for active CoW deltas (`branch-deltas/`) and cached base images (`image-cache/`), while keeping immutable `objects/` on `data_dir`.

## Tune block storage and `vhostblk`

Each Firecracker sandbox mounts its `rootfs` volume over `vhost-user-blk`. The following settings in `bowl.yaml` control throughput, caching, and per-sandbox I/O caps:

| YAML key | Default | Tuning guidance |
| --- | --- | --- |
| `vhostblk.num_queues` | `1` | Increase to `2` or `4` when multi-threaded workloads inside a sandbox saturate a single virtqueue (for example, parallel random reads or high-concurrency builds). |
| `vhostblk.max_queue_size` | `256` | Must be a power of 2 up to `65535`. Larger queues (such as `512` or `1024`) absorb bursty high-QD I/O at the cost of slightly higher per-VM memory. |
| `vhostblk.iops_per_sec` | `0` (unlimited) | Set a per-sandbox IOPS ceiling on multi-tenant hosts to prevent one sandbox from starving neighbors. |
| `vhostblk.bytes_per_sec` | `0` (unlimited) | Set a per-sandbox bandwidth ceiling in bytes per second. |
| `volume.block_direct_io` | `false` | When `false`, `active.delta` uses host buffered I/O flushed on `VIRTIO_BLK_T_FLUSH`. Set `true` on Linux to open `.delta` files with `O_DIRECT`, avoiding double page caching and enforcing direct-to-disk write durability at lower write throughput. |
| `volume.max_cached_images` | `16` | Number of idle ext4 base images kept warm on disk. Raise this if you boot sandboxes from more than 16 distinct commit snapshots concurrently. |
| `volume.default_max_bytes` | `17179869184` (16 GiB) | Default storage quota for newly created volumes when `--max-bytes` isn't specified. |
| `objectstore.max_object_size` | `67108864` (64 MiB) | Maximum blob size in the local object store (minimum `65536` / 64 KiB). |
| `layer.pack_threshold` | `67108864` (64 MiB) | Byte threshold for packing small layer objects together. |

Example block and volume configuration for a high-concurrency bare-metal host:

```yaml
volume:
  block_data_dir: "/mnt/nvme-fast/bowl-blocks"
  block_direct_io: false
  max_cached_images: 64
  default_max_bytes: 34359738368

vhostblk:
  num_queues: 4
  max_queue_size: 512
  iops_per_sec: 20000
  bytes_per_sec: 262144000
```

> [!TIP]
> Watch `bowl_ext4blk_image_cache_total` and `bowl_ext4blk_image_cache_idle` on `/metrics` (or `IMAGE_CACHE` in `bowl health`). If the cache constantly evicts and rebuilds base images under your workload, increase `volume.max_cached_images`.

## Tune background task workers

When you commit a sandbox or volume, `bowld` enqueues a `build_layer_cache` task in PostgreSQL to materialize compressed raw and ext4 metadata caches asynchronously. Deletions enqueue `reclaim_layer` tasks.

| YAML key | Default | Tuning guidance |
| --- | --- | --- |
| `task.concurrency` | `4` | Number of concurrent background workers (`>= 1`). Increase to `8` or `16` on hosts running frequent parallel commits or image builds. |
| `task.poll_interval` | `"1s"` | Fallback poll interval alongside PostgreSQL `LISTEN`/`NOTIFY`. Lower to `"10ms"`–`"100ms"` if you prioritize minimum `--wait` tail latency (the official benchmark suite uses `"10ms"`). |
| `task.lease_ttl` | `"30s"` | Worker lease duration. Raise if very large commits take longer than 30 seconds without renewing. |
| `task.reclaim_interval` | `"0s"` (auto) | How often expired task leases are reclaimed. Leave `"0s"` to use the derived default unless debugging stalled leases. |
| `task.base_backoff` | `"1s"` | Initial retry backoff after a failed task attempt. |
| `task.max_backoff` | `"60s"` | Maximum exponential retry backoff. |

```yaml
task:
  concurrency: 12
  poll_interval: "50ms"
  lease_ttl: "45s"
```

## Tune compute and network rate limits

On shared hosts running many untrusted or autonomous AI agents, cap per-sandbox CPU, memory, PIDs, and network bandwidth so one runaway process can't degrade the host.

### Firecracker Jailer cgroup limits

When `firecracker.jailer_bin` is configured, `bowld` applies cgroup limits to every Firecracker process:

```yaml
firecracker:
  cgroup_version: "2"
  cgroup_cpu_quota: "200000 100000"
  cgroup_memory_max: "4294967296"
  cgroup_pids_max: 512
```

### Firecracker TAP network token buckets

To limit outbound and inbound bandwidth or packets per second at the Firecracker virtio-net device layer, configure `firecracker.default_net_rx_rate` and `firecracker.default_net_tx_rate` (values are in bytes for `bandwidth` and operations for `ops`, refilled every `refill_time_ms`):

```yaml
firecracker:
  default_net_rx_rate:
    bandwidth:
      size: 13107200
      one_time_burst: 26214400
      refill_time_ms: 1000
  default_net_tx_rate:
    bandwidth:
      size: 13107200
      one_time_burst: 26214400
      refill_time_ms: 1000
```

### Ingress bandwidth cap

To set a daemon-wide bidirectional (read and write) cap on every sandbox's vsock ingress connection, set `sandbox.ingress_rate_bytes_per_sec` (default `52428800`, or `50 MiB/s`):

```yaml
sandbox:
  ingress_rate_bytes_per_sec: 20971520
```

You can also pass `--ingress-max-bytes-per-sec` (default `0`, disabled) on `bowl sandbox create` or `bowl sandbox fork` to apply a stricter bidirectional proxy limit for a single sandbox. Because the vsock cap always applies, `--ingress-max-bytes-per-sec` can tighten below `sandbox.ingress_rate_bytes_per_sec` but can't exceed it.

## Workflow patterns that improve speed

- **Wait only when you need to fork**: `bowl sandbox commit` returns as soon as the snapshot is recorded, while cache materialization runs in the background. Pass `--wait` (or `--commit` on `bowl sandbox fork`) only when an immediate downstream fork or mount depends on the new commit.
- **Mount read-only when possible**: Pass `--ro` to `bowl sandbox create` or `bowl sandbox fork` for evaluation or inspection sandboxes that don't need writable disks. Read-only sandboxes skip per-branch delta allocation (`1.5 KiB` per fork in benchmarks).
- **Prune stale branches and unused images**: Removing abandoned experiment branches triggers `reclaim_layer` tasks automatically, and running `bowl gc` prunes unreferenced OCI images and layers.

## Diagnose bottlenecks before changing knobs

Enable the local observability server (`observability.admin_addr: "127.0.0.1:9090"`) and inspect slow-operation logs before raising limits:

- Lower `observability.slow_block_threshold` or `observability.slow_fuse_threshold` (both default to `"100ms"`) to log outlier block or FUSE requests.
- Check `bowl_pgx_pool_empty_acquire_total` and `bowl_pgx_pool_empty_acquire_wait_seconds_total` to detect PostgreSQL connection pressure.
- Check `bowl_vhostblk_inflight` and `bowl_vhostblk_op_duration_seconds` to determine whether raising `vhostblk.num_queues` helps your workload.

## Next steps

- Learn how to collect metrics and capture runtime traces in [Monitoring and maintenance](/docs/operations/monitoring/).
- Review baseline bare-metal numbers in [Benchmarks](/docs/operations/benchmarks/).
- Look up all tuning parameters in the [Configuration reference](/docs/reference/configuration/).
