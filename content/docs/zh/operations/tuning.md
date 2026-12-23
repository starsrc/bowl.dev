---
title: 性能调优
description: 调整 bowl.yaml 中的存储布局、vhost-user-blk 队列、后台任务并发以及网络与 cgroup 限额以优化 Bowl 性能。
lead: Bowl 的默认配置偏向稳健通用。你可以根据实际并发度与持久化要求，调整 `bowl.yaml` 中的磁盘分布、块设备队列、镜像缓存与任务工作线程。
---

## 隔离 PostgreSQL 与沙箱块存储 I/O

修改 `bowl.yaml` 参数之前，先检查宿主机磁盘规划：

- **独立部署 `PGDATA`**：将 PostgreSQL 放置在与 `data_dir` 和 `volume.block_data_dir` 分离的 SSD 或 NVMe 磁盘上。提交元数据、层树结构与任务出箱表更新会产生高频 PostgreSQL WAL 刷盘，隔离磁盘可避免与沙箱块 I/O 互相干扰。
- **为 `volume.block_data_dir` 分配更快的本地盘**：如果宿主机同时配备高速 NVMe 与大容量普通 SSD，可将 `volume.block_data_dir` 指向高速 NVMe 以承接活跃的 CoW 增量（`branch-deltas/`）和基础镜像缓存（`image-cache/`），同时将不可变对象 `objects/` 留在 `data_dir`。

## 调优块存储与 `vhostblk`

每个 Firecracker 沙箱通过 `vhost-user-blk` 挂载其 `rootfs` 数据卷。以下 `bowl.yaml` 参数控制吞吐、缓存与单沙箱 I/O 上限：

| YAML 配置键 | 默认值 | 调优建议 |
| --- | --- | --- |
| `vhostblk.num_queues` | `1` | 当沙箱内多线程负载（如并发随机读或大型编译）打满单个 virtqueue 时，提升至 `2` 或 `4`。 |
| `vhostblk.max_queue_size` | `256` | 必须为不超过 `65535` 的 2 的幂。调大至 `512` 或 `1024` 可更好吸收突发高队列深度 I/O，仅略微增加单 VM 内存开销。 |
| `vhostblk.iops_per_sec` | `0`（不限） | 在多租户宿主机上设置单沙箱 IOPS 上限，防止单个沙箱打满磁盘影响邻居。 |
| `vhostblk.bytes_per_sec` | `0`（不限） | 设置单沙箱带宽上限（单位：字节/秒）。 |
| `volume.block_direct_io` | `false` | 为 `false` 时，`active.delta` 使用宿主机缓冲 I/O 并在收到 `VIRTIO_BLK_T_FLUSH` 时刷盘。在 Linux 上设为 `true` 会以 `O_DIRECT` 打开 `.delta` 文件，避免双重页缓存并强制直写落盘，但会降低写入吞吐。 |
| `volume.max_cached_images` | `16` | 磁盘上保留热态的空闲 ext4 基础镜像数量。若同时从超过 16 个不同提交快照启动沙箱，应适当调高。 |
| `volume.default_max_bytes` | `17179869184`（16 GiB） | 未指定 `--max-bytes` 时新建数据卷的默认空间配额。 |
| `objectstore.max_object_size` | `67108864`（64 MiB） | 本地对象存储单对象大小上限（最小 `65536` / 64 KiB）。 |
| `layer.pack_threshold` | `67108864`（64 MiB） | 小层对象打包合并的字节阈值。 |

高并发裸金属宿主机的块存储与数据卷参考配置：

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
> 关注 `/metrics` 中的 `bowl_ext4blk_image_cache_total` 与 `bowl_ext4blk_image_cache_idle`（或 `bowl health` 中的 `IMAGE_CACHE`）。如果基础镜像缓存频繁淘汰并重建，应调大 `volume.max_cached_images`。

## 调优后台任务调度器

每次提交沙箱或数据卷后，`bowld` 会在 PostgreSQL 中写入一条 `build_layer_cache` 任务，异步构建压缩原始文件树与 ext4 元数据缓存；删除操作则会触发 `reclaim_layer` 任务。

| YAML 配置键 | 默认值 | 调优建议 |
| --- | --- | --- |
| `task.concurrency` | `4` | 并发工作线程数（`>= 1`）。并发提交或镜像构建频繁时，可提升至 `8` 或 `16`。 |
| `task.poll_interval` | `"1s"` | 配合 PostgreSQL `LISTEN`/`NOTIFY` 的兜底轮询间隔。若重视 `--wait` 尾延迟，可降至 `"10ms"` 至 `"100ms"`（官方基准测试使用 `"10ms"`）。 |
| `task.lease_ttl` | `"30s"` | 任务工作租约时长。若超大提交处理时间超过 30 秒且来不及续租，应适当调大。 |
| `task.reclaim_interval` | `"0s"`（自动） | 过期任务租约的回收间隔。除排查租约卡死外，保持 `"0s"` 使用自动推导值即可。 |
| `task.base_backoff` | `"1s"` | 任务失败后的首次重试退避时间。 |
| `task.max_backoff` | `"60s"` | 指数退避重试的最大等待时间。 |

```yaml
task:
  concurrency: 12
  poll_interval: "50ms"
  lease_ttl: "45s"
```

## 配置算力与网络限流

在运行大量不受信任代码或自主 AI Agent 的共享宿主机上，为每个沙箱设置 CPU、内存、进程数与网络带宽上限，防止失控负载拖垮整机。

### Firecracker Jailer cgroup 限额

配置 `firecracker.jailer_bin` 后，`bowld` 会为每个 Firecracker 进程套用以下 cgroup 限制：

```yaml
firecracker:
  cgroup_version: "2"
  cgroup_cpu_quota: "200000 100000"
  cgroup_memory_max: "4294967296"
  cgroup_pids_max: 512
```

### Firecracker TAP 网络令牌桶

在 Firecracker virtio-net 网卡层限制收发带宽或每秒包数时，配置 `firecracker.default_net_rx_rate` 与 `firecracker.default_net_tx_rate`（`bandwidth` 单位为字节，`ops` 单位为操作数，每 `refill_time_ms` 毫秒补充一次令牌）：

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

### 入口带宽上限

通过 `sandbox.ingress_rate_bytes_per_sec`（默认 `52428800`，即 `50 MiB/s`）为所有沙箱的 vsock 入口连接设置守护进程级双向（读与写）带宽上限：

```yaml
sandbox:
  ingress_rate_bytes_per_sec: 20971520
```

你也可以在 `bowl sandbox create` 或 `bowl sandbox fork` 时传入 `--ingress-max-bytes-per-sec`（默认 `0`，不启用），为单个沙箱叠加更严格的代理层双向限速。由于 vsock 层限速始终生效，`--ingress-max-bytes-per-sec` 可以低于 `sandbox.ingress_rate_bytes_per_sec`，但无法突破该上限。

## 提升运行效率的使用习惯

- **按需等待缓存就绪**：`bowl sandbox commit` 记录快照后立即返回，缓存构建在后台异步完成。仅在紧接着需要派生或挂载该新提交时才传入 `--wait`（或在 `bowl sandbox fork` 中使用 `--commit`）。
- **优先使用只读挂载**：对于评测、只读检索类沙箱，在 `bowl sandbox create` 或 `bowl sandbox fork` 时传入 `--ro`。只读沙箱跳过增量盘分配，基准测试中单次派生边际开销仅 `1.5 KiB`。
- **定期清理废弃分支与无用镜像**：删除废弃实验分支会自动调度 `reclaim_layer` 回收空间；执行 `bowl gc` 可清理未被引用的 OCI 镜像与层。

## 调优前先定位瓶颈

开启本地可观测管理端口（`observability.admin_addr: "127.0.0.1:9090"`），先依据指标和慢日志定位真实瓶颈再调参：

- 调低 `observability.slow_block_threshold` 或 `observability.slow_fuse_threshold`（默认均为 `"100ms"`）以记录块 I/O 或 FUSE 慢请求。
- 查看 `bowl_pgx_pool_empty_acquire_total` 与 `bowl_pgx_pool_empty_acquire_wait_seconds_total`，排查 PostgreSQL 连接池压力。
- 查看 `bowl_vhostblk_inflight` 与 `bowl_vhostblk_op_duration_seconds`，判断调高 `vhostblk.num_queues` 是否能缓解队列排队。

## 下一步

- 前往[监控与日常运维](/zh/docs/operations/monitoring/)配置指标采集与运行时追踪。
- 在[性能基准测试](/zh/docs/operations/benchmarks/)中对照裸金属基线数据。
- 在[配置文件参考](/zh/docs/reference/configuration/)中查阅全部可调参数。
