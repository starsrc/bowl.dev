---
title: 监控与日常运维
description: 监控 Bowl 运行健康状态、Prometheus 指标、结构化日志与后台任务，并规范执行垃圾回收、备份恢复与版本升级。
lead: 通过检查守护进程健康度、后台缓存任务、Prometheus 指标与慢操作日志保持 Bowl 稳定运行，并按规范做好 PostgreSQL 与本地磁盘备份。
---

## 检查守护进程健康状态

运行 `bowl health`（或请求 `GET /v1/health`）查看守护进程状态、数据库连接池用量、各状态任务数、活跃沙箱数、活跃 FUSE 挂载数及基础镜像缓存情况：

```bash
bowl health
```

输出示例如下：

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

PostgreSQL 不可达时，`GET /v1/health` 返回 HTTP `503 Service Unavailable`。在自动化探针中可为 `bowl health` 加上 `--json` 获取结构化输出。

## 监控与重试后台任务

Bowl 基于 PostgreSQL 出箱队列调度两类异步后台任务：

- `build_layer_cache`：在提交后构建压缩原始文件树与 ext4 元数据缓存，并将提交状态从 `processing` 更新为 `success`（或 `failed`）。
- `reclaim_layer`：在删除数据卷、分支或提交后，清理不再被引用的层、缓存块与对象文件。

任务默认最多重试 3 次，重试间隔按指数退避增长（从 `task.base_backoff` 至 `task.max_backoff`）。

### 查看失败或排队中的任务

按状态、模块或类型筛选任务列表：

```bash
bowl task ls --status failed
bowl task ls --kind build_layer_cache --limit 20
```

查看单个任务的详情与历次执行日志：

```bash
bowl task inspect TASK_ID
bowl task logs TASK_ID --limit 20
```

- `TASK_ID`：`bowl task ls` 返回的任务 ID。

### 重试失败任务

排除底层故障（如磁盘写满或数据库瞬断）后，重新触发该任务：

```bash
bowl task retry TASK_ID --reset-attempts
```

若任务被上游失败依赖阻塞且你确认需要跳过依赖检查，可附加 `--bypass-dependency`。也可以直接针对某个数据卷提交重试缓存构建：

```bash
bowl volume retry-cache VOLUME_ID COMMIT_ID --reset-attempts
```

- `VOLUME_ID`：`bowl volume ls` 返回的数据卷 ID。
- `COMMIT_ID`：`bowl volume log VOLUME_ID` 返回的提交 ID。

## 结构化日志与链路追踪

`bowld` 使用 Go `log/slog` 向 `stderr` 输出结构化日志，可在 `bowl.yaml` 中配置日志级别与输出格式：

```yaml
logging:
  level: "info"   # debug、info、warn、error
  format: "json"  # json 或 text
```

每个 `/v1/` HTTP 请求都会解析 W3C `traceparent` 或 `X-Request-ID` 请求头（未提供时自动生成 32 位十六进制追踪 ID），在响应头中原样回传，向所有日志行注入 `trace_id`，并将追踪上下文透传至后台任务和 `bowl-agent` vsock 调用。

需要排查 I/O 抖动时，在 `bowl.yaml` 中调整慢操作告警阈值：

```yaml
observability:
  slow_fuse_threshold: "100ms"
  slow_block_threshold: "100ms"
```

超时的 FUSE 请求会输出 `fuse.http_slow_or_error` 日志，慢块操作会输出块 I/O 告警日志。

## Prometheus 指标、`pprof` 与飞行记录器

可观测管理端口默认关闭。在 `bowl.yaml` 中将 `observability.admin_addr` 绑定到本机回环地址或 `0600` Unix 套接字即可启用：

```yaml
observability:
  admin_addr: "127.0.0.1:9090"
  flight_recorder_enabled: true
  flight_recorder_min_age: "10s"
  flight_recorder_max_bytes: 10485760
```

> [!CAUTION]
> 可观测管理端口没有任何鉴权保护。始终将 `observability.admin_addr` 绑定到 `127.0.0.1` 或 `unix:///run/bowl/admin.sock`（权限 `0600`），切勿将 `/debug/pprof/` 或 `/debug/flight-recorder` 暴露到外部网络。

### Prometheus `/metrics`

使用 Prometheus 或兼容 OpenMetrics 的采集器抓取 `http://127.0.0.1:9090/metrics`。主要指标族如下：

| 子系统 | 核心指标 | 重点关注项 |
| --- | --- | --- |
| 控制面 API | `bowl_http_requests_total`、`bowl_http_request_duration_seconds` | HTTP 5xx 错误率与慢请求 |
| 沙箱 | `bowl_sandboxes_active` | 活跃 microVM 数量与宿主机 CPU/内存水位 |
| 块设备与 ext4 | `bowl_ext4blk_reads_total`、`bowl_ext4blk_writes_total`、`bowl_ext4blk_cow_faults_total`、`bowl_ext4blk_errors_total`、`bowl_ext4blk_op_duration_seconds`、`bowl_ext4blk_image_cache_total`、`bowl_ext4blk_image_cache_idle` | `objectstore_miss` 读突增、错误数与基础镜像缓存抖动 |
| `vhost-user-blk` | `bowl_vhostblk_ops_total`、`bowl_vhostblk_bytes_total`、`bowl_vhostblk_inflight`、`bowl_vhostblk_op_duration_seconds` | 高在途队列深度或延迟尖刺 |
| 对象存储 | `bowl_objectstore_ops_total`、`bowl_objectstore_bytes_total`、`bowl_objectstore_op_duration_seconds` | 本地磁盘延迟与读写吞吐 |
| PostgreSQL 连接池 | `bowl_pgx_pool_acquired_conns`、`bowl_pgx_pool_idle_conns`、`bowl_pgx_pool_total_conns`、`bowl_pgx_pool_max_conns`、`bowl_pgx_pool_empty_acquire_total`、`bowl_pgx_pool_empty_acquire_wait_seconds_total` | `empty_acquire` 非零表示连接池耗尽等待 |
| 后台任务 | `bowl_task_runs_total`、`bowl_task_duration_seconds`、`bowl_task_queue_depth` | `pending` 积压增长或 `failed` 比例升高 |
| FUSE 挂载 | `bowl_fuse_active_mounts` | 宿主机残留或异常偏高的 FUSE 挂载数 |
| 出口代理 | `bowl_egress_requests_total`、`bowl_egress_bytes_total`、`bowl_egress_audit_errors_total`、`bowl_egress_audit_duration_seconds` | 拒绝请求突增与审计写入失败 |
| 入口代理 | `bowl_ingress_requests_total`、`bowl_ingress_bytes_total`、`bowl_ingress_upstream_errors_total` | 沙箱上游错误或 429 限流突增 |

`/metrics` 端点同时导出标准 Go 运行时指标（`go_*`）。

### 性能剖析与飞行记录器快照

排查延迟尖刺或内存上涨时，可通过 `http://127.0.0.1:9090/debug/pprof/` 抓取标准 Go `pprof` 数据（`profile`、`heap`、`goroutine`、`trace`）。

启用 `observability.flight_recorder_enabled: true` 后，可按需导出覆盖近期运行轨迹的 Go 运行时追踪快照：

```bash
curl -fsS -X POST http://127.0.0.1:9090/debug/flight-recorder \
  -o bowl-flight-trace.out
go tool trace bowl-flight-trace.out
```

`bowld` 在两次快照导出之间强制执行 30 秒冷却期（冷却期内返回 HTTP `429`，未启用时返回 `503`）。

## 执行垃圾回收

删除数据卷、分支与提交会自动入队 `reclaim_layer` 后台任务。如需清理未被引用的 OCI 镜像及其孤立层，运行：

```bash
bowl gc
```

命令输出已删除的镜像数量与回收的层 ID：

```text
DELETED_IMAGES  2
DELETED_LAYERS  lyr_01j9example0001,lyr_01j9example0002
```

## 备份与恢复 Bowl

Bowl 当前不内置 `bowl backup` 或 `bowl restore` 命令，需使用标准的 PostgreSQL 与文件系统工具执行备份恢复。

> [!WARNING]
> 备份 PostgreSQL 时务必同步备份 `/etc/bowl/bowl.yaml` 中的 `egress.master_key`。出口密钥使用 `egress.master_key` 以 AES-256-GCM 加密存于 PostgreSQL，一旦丢失该主密钥，已有密文密钥将无法解密。

### 备份 Bowl 节点

为保证 PostgreSQL 元数据与本地磁盘对象严格一致，先停止 `bowld`（或静默所有数据卷写入与运行中沙箱）再执行备份：

1. 停止 `bowld`：

   ```bash
   sudo systemctl stop bowld
   ```

2. 导出 PostgreSQL 数据库：

   ```bash
   pg_dump --format=custom --file=/backups/bowl-pg.dump \
     "postgres://bowl:DB_PASSWORD@127.0.0.1:5432/bowl"
   ```

3. 归档 `data_dir` 中的 `objects/` 与 `blocks/`：

   ```bash
   sudo tar --create --zstd --file /backups/bowl-data.tar.zst \
     -C /var/lib/bowl/data objects blocks
   ```

4. 将 `/etc/bowl/bowl.yaml` 妥善存入加密凭据库或离线加密备份。
5. 重新启动 `bowld`：

   ```bash
   sudo systemctl start bowld
   ```

### 恢复 Bowl 节点

1. 确认 `bowld` 处于停止状态。
2. 使用 `pg_restore` 将数据库转储恢复到空库中。
3. 将 `objects/` 与 `blocks/` 解压回 `data_dir`（若 `volume.block_data_dir` 独立存放，恢复至对应目录）。
4. 恢复包含原始 `egress.master_key` 的 `/etc/bowl/bowl.yaml`，并确认权限为 `0600`。
5. 启动 `bowld`，执行 `sudo bowl health` 与 `sudo bowl volume ls` 确认恢复正常。

## 安全升级 Bowl 二进制文件

升级 `bowld`、`bowl` 与 `bowl-agent` 时，按以下步骤操作：

1. 构建或获取新版本二进制文件（见[从源码构建与参与贡献](/zh/docs/development/)）。
2. 优雅停止 `bowld`：

   ```bash
   sudo systemctl stop bowld
   ```

   `bowld` 会在 `server.shutdown_timeout`（默认 `15s`）内优雅停止运行中的沙箱。启动时若发现 PostgreSQL 中残留处于 `running` 状态的沙箱记录，会自动修正为 `stopped`；内存中的入口路由表也会随重启清空。
3. 替换 `/usr/local/bin/bowld`、`/usr/local/bin/bowl` 与 `/usr/local/bin/bowl-agent`。
4. 启动 `bowld` 并验证状态：

   ```bash
   sudo systemctl start bowld
   sudo bowl health
   ```

   `bowld` 启动时会自动执行新增的 PostgreSQL 表结构迁移。
5. 若 `bowl-agent` 有变更，重新构建或更新用于启动 Firecracker 沙箱的 rootfs 镜像，使客户机内运行匹配版本的代理程序。

## 下一步

- 查看[安全与加固](/zh/docs/security/)检查宿主机与网络隔离策略。
- 前往[性能调优](/zh/docs/operations/tuning/)调整工作线程并发与缓存容量。
- 在[常见问题（FAQ）](/zh/docs/faq/)中查找常见报错与排查方法。
