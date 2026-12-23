---
title: 配置文件参考
description: bowl.yaml 的完整配置结构、默认值、命令行参数与环境变量映射。
lead: bowld 守护进程与 bowl 命令行客户端共用同一份 YAML 配置文件 bowl.yaml。本页说明配置优先级、自动查找顺序以及所有支持的配置项。
---

## 优先级与文件查找顺序

Bowl 按以下优先级（从高到低）解析配置：

1. 命令行参数（`bowld` 或 `bowl`）
2. `BOWL_*` 环境变量
3. `bowl.yaml` 配置文件
4. 内置默认值

当未设置 `--config` 且未设置 `BOWL_CONFIG` 时，Bowl 按顺序查找以下路径并加载找到的第一个文件：

1. `./bowl.yaml`
2. `$HOME/.config/bowl/bowl.yaml`
3. `/etc/bowl/bowl.yaml`

在 `bowld` 上传入 `--config ""` 可跳过自动查找。`bowl.yaml` 中出现未知配置项时，Bowl 会在启动阶段直接报错，避免拼写错误被静默忽略。

## 顶层与服务端配置

| YAML 配置项 | 类型 | 默认值 | `bowld` 参数 | 环境变量 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `data_dir` | string | `"./data"` | `--data-dir` | `BOWL_DATA_DIR` | 对象存储、块缓存与沙箱运行时数据的根目录 |
| `unix_socket` | string | `"/tmp/bowl/bowld.sock"` | `--unix-socket` | `BOWL_UNIX_SOCKET` | 控制面 Unix 域套接字路径（创建权限为 `0600`） |
| `listen_addr` | string | `""` | `--listen-addr` | `BOWL_LISTEN_ADDR` | 可选的 `/v1/` 明文 HTTP TCP 监听地址（为空时关闭） |
| `driver` | string | `"auto"` | `--driver` | `BOWL_DRIVER` | 沙箱驱动：`auto`、`firecracker` 或 `mock` |
| `server.shutdown_timeout` | duration | `"15s"` | `--server-shutdown-timeout` | `BOWL_SERVER_SHUTDOWN_TIMEOUT` | 退出时停止活跃沙箱与 HTTP 服务的最大等待时间 |
| `server.read_header_timeout` | duration | `"10s"` | `--server-read-header-timeout` | `BOWL_SERVER_READ_HEADER_TIMEOUT` | 读取 HTTP 请求头的超时时间 |
| `server.idle_timeout` | duration | `"60s"` | `--server-idle-timeout` | `BOWL_SERVER_IDLE_TIMEOUT` | HTTP 长连接空闲超时时间 |

> [!CAUTION]
> `/v1/` 控制面 API 不包含内置认证或 TLS。建议保持 `listen_addr` 为空并仅使用权限为 `0600` 的本地 Unix 域套接字；如果启用 `listen_addr`，将其绑定到 `127.0.0.1` 并置于带认证的 TLS 反向代理之后。

## 数据库、对象存储、层与 OCI 配置

| YAML 配置项 | 类型 | 默认值 | `bowld` 参数 | 环境变量 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `database.url` | string | `""` | `--database-url` | `BOWL_DATABASE_URL` | 必填，PostgreSQL 连接 URL |
| `objectstore.max_object_size` | int64 | `67108864` | `--objectstore-max-object-size` | `BOWL_OBJECTSTORE_MAX_OBJECT_SIZE` | 单个不可变对象的最大字节数（默认 64 MiB，最小 64 KiB） |
| `layer.pack_threshold` | int64 | `67108864` | `--layer-pack-threshold` | `BOWL_LAYER_PACK_THRESHOLD` | 存储层打包阈值（默认 64 MiB） |
| `oci.default_platform` | string | `""` | `--oci-default-platform` | `BOWL_OCI_DEFAULT_PLATFORM` | 拉取镜像时的默认 `os/arch[/variant]`（为空时跟随宿主机平台） |
| `oci.insecure` | bool | `false` | `--oci-insecure` | `BOWL_OCI_INSECURE` | 允许通过明文 HTTP 拉取 OCI 镜像 |

## 数据卷与后台任务配置

| YAML 配置项 | 类型 | 默认值 | `bowld` 参数 | 环境变量 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `volume.block_data_dir` | string | `""` | `--volume-block-data-dir` | `BOWL_VOLUME_BLOCK_DATA_DIR` | ext4 镜像缓存与分支增量文件目录（默认 `<data_dir>/blocks`） |
| `volume.block_direct_io` | bool | `false` | `--volume-block-direct-io` | `BOWL_VOLUME_BLOCK_DIRECT_IO` | 在 Linux 上使用 `O_DIRECT` 打开分支 `.delta` 文件 |
| `volume.max_cached_images` | int | `16` | `--volume-max-cached-images` | `BOWL_VOLUME_MAX_CACHED_IMAGES` | 保持打开状态的最大空闲 ext4 基础镜像缓存数量 |
| `volume.default_max_bytes` | int64 | `17179869184` | `--volume-default-max-bytes` | `BOWL_VOLUME_DEFAULT_MAX_BYTES` | 新建数据卷的默认存储容量配额（16 GiB） |
| `task.concurrency` | int | `4` | `--task-concurrency` | `BOWL_TASK_CONCURRENCY` | 后台任务并发执行器数量（最小为 `1`） |
| `task.worker_id` | string | `""` | `--task-worker-id` | `BOWL_TASK_WORKER_ID` | 自定义工作节点标识（为空时自动生成） |
| `task.poll_interval` | duration | `"1s"` | `--task-poll-interval` | `BOWL_TASK_POLL_INTERVAL` | 配合 PostgreSQL `LISTEN/NOTIFY` 使用的兜底轮询间隔 |
| `task.lease_ttl` | duration | `"30s"` | `--task-lease-ttl` | `BOWL_TASK_LEASE_TTL` | 后台任务工作节点租约时长 |
| `task.reclaim_interval` | duration | `"0s"` | `--task-reclaim-interval` | `BOWL_TASK_RECLAIM_INTERVAL` | 回收过期任务租约的周期（`0s` 表示自动推导） |
| `task.base_backoff` | duration | `"1s"` | `--task-base-backoff` | `BOWL_TASK_BASE_BACKOFF` | 失败任务指数退避重试的初始间隔 |
| `task.max_backoff` | duration | `"60s"` | `--task-max-backoff` | `BOWL_TASK_MAX_BACKOFF` | 失败任务重试的最大退避间隔 |

## 沙箱、Firecracker 与 vhost-user-blk 配置

| YAML 配置项 | 类型 | 默认值 | `bowld` 参数 | 环境变量 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `sandbox.work_dir` | string | `""` | `--sandbox-work-dir` | `BOWL_SANDBOX_WORK_DIR` | 各沙箱运行时目录的父目录（默认使用 `data_dir`） |
| `sandbox.lease_ttl` | duration | `"60s"` | `--sandbox-lease-ttl` | `BOWL_SANDBOX_LEASE_TTL` | 沙箱的数据卷挂载租约时长（宿主机 FUSE 挂载使用内置的 `60s` 默认租约） |
| `sandbox.ingress_rate_bytes_per_sec` | int64 | `52428800` | `--sandbox-ingress-rate-bytes-per-sec` | `BOWL_SANDBOX_INGRESS_RATE_BYTES_PER_SEC` | 单个沙箱入口连接的默认双向带宽上限（50 MiB/s） |
| `firecracker.bin` | string | `""` | `--firecracker-bin` | `BOWL_FIRECRACKER_BIN` | `firecracker` 可执行文件路径（为空时在 `PATH` 中查找 `firecracker`） |
| `firecracker.jailer_bin` | string | `""` | `--jailer-bin` | `BOWL_JAILER_BIN`、`BOWL_FIRECRACKER_JAILER_BIN` | Firecracker `jailer` 可执行文件路径 |
| `firecracker.kernel_image` | string | `""` | `--kernel-image` | `BOWL_KERNEL_IMAGE`、`BOWL_FIRECRACKER_KERNEL_IMAGE` | 未压缩的 Linux 客体内核 `vmlinux` 路径 |
| `firecracker.kernel_boot_args` | string | `""` | `--kernel-boot-args` | `BOWL_KERNEL_BOOT_ARGS`、`BOWL_FIRECRACKER_KERNEL_BOOT_ARGS` | 自定义内核启动参数（为空时使用内置默认值） |
| `firecracker.chroot_base_dir` | string | `""` | `--chroot-base-dir` | `BOWL_CHROOT_BASE_DIR`、`BOWL_FIRECRACKER_CHROOT_BASE_DIR` | Jailer chroot 根目录（默认 `/run/bowl/j`；保持路径简短以确保套接字路径小于 100 字节） |
| `firecracker.jailer_uid` | int | `0` | `--jailer-uid` | `BOWL_JAILER_UID`、`BOWL_FIRECRACKER_JAILER_UID` | Jailer 降权运行使用的非 root UID（启用 Jailer 时必须大于 `0`） |
| `firecracker.jailer_gid` | int | `0` | `--jailer-gid` | `BOWL_JAILER_GID`、`BOWL_FIRECRACKER_JAILER_GID` | Jailer 降权运行使用的非 root GID（启用 Jailer 时必须大于 `0`） |
| `firecracker.socket_wait_timeout` | duration | `"5s"` | `--firecracker-socket-wait-timeout` | `BOWL_FIRECRACKER_SOCKET_WAIT_TIMEOUT` | 等待 Firecracker API 套接字就绪的超时时间 |
| `firecracker.shutdown_timeout` | duration | `"5s"` | `--firecracker-shutdown-timeout` | `BOWL_FIRECRACKER_SHUTDOWN_TIMEOUT` | 关闭 microVM 的超时时间 |
| `firecracker.api_timeout` | duration | `"10s"` | `--firecracker-api-timeout` | `BOWL_FIRECRACKER_API_TIMEOUT` | 调用 Firecracker 本地 API 的超时时间 |
| `firecracker.cgroup_version` | string | `"2"` | `--firecracker-cgroup-version` | `BOWL_FIRECRACKER_CGROUP_VERSION` | 传递给 Jailer 的 cgroup 版本（`"1"` 或 `"2"`） |
| `firecracker.cgroup_cpu_quota` | string | `""` | `--firecracker-cgroup-cpu-quota` | `BOWL_FIRECRACKER_CGROUP_CPU_QUOTA` | 可选的 Jailer CPU 配额限制 |
| `firecracker.cgroup_memory_max` | string | `""` | `--firecracker-cgroup-memory-max` | `BOWL_FIRECRACKER_CGROUP_MEMORY_MAX` | 可选的 Jailer 内存上限 |
| `firecracker.cgroup_pids_max` | int | `0` | `--firecracker-cgroup-pids-max` | `BOWL_FIRECRACKER_CGROUP_PIDS_MAX` | 可选的 Jailer 进程数上限（`0` 表示不限制） |
| `firecracker.require_jailer` | bool | `false` | `--firecracker-require-jailer` | `BOWL_FIRECRACKER_REQUIRE_JAILER` | 未配置 Jailer 时拒绝启动 Firecracker 沙箱 |
| `vhostblk.num_queues` | int | `1` | `--vhostblk-num-queues` | `BOWL_VHOSTBLK_NUM_QUEUES` | 每个沙箱的 `vhost-user-blk` 虚拟队列数 |
| `vhostblk.max_queue_size` | int | `256` | `--vhostblk-max-queue-size` | `BOWL_VHOSTBLK_MAX_QUEUE_SIZE` | 虚拟队列环形缓冲区大小（须为 2 的幂且不超过 `65535`） |
| `vhostblk.iops_per_sec` | int64 | `0` | `--vhostblk-iops-per-sec` | `BOWL_VHOSTBLK_IOPS_PER_SEC` | 单个沙箱块设备 IOPS 上限（`0` 表示不限制） |
| `vhostblk.bytes_per_sec` | int64 | `0` | `--vhostblk-bytes-per-sec` | `BOWL_VHOSTBLK_BYTES_PER_SEC` | 单个沙箱块设备吞吐字节数上限（`0` 表示不限制） |

### Firecracker 网络限速器

在 `bowl.yaml` 或环境变量中配置默认的单沙箱接收（RX）与发送（TX）令牌桶限速参数。这组配置不提供 `bowld` 命令行参数。

- `firecracker.default_net_rx_rate.bandwidth.{size, one_time_burst, refill_time_ms}`
- `firecracker.default_net_rx_rate.ops.{size, one_time_burst, refill_time_ms}`
- `firecracker.default_net_tx_rate.bandwidth.{size, one_time_burst, refill_time_ms}`
- `firecracker.default_net_tx_rate.ops.{size, one_time_burst, refill_time_ms}`

上述每个字段均为 `int64` 类型，默认值为 `0`（不启用）。对应的环境变量遵循 `BOWL_FIRECRACKER_DEFAULT_NET_{RX,TX}_RATE_{BANDWIDTH,OPS}_{SIZE,ONE_TIME_BURST,REFILL_TIME_MS}` 命名规则。

## 出口与入口网络配置

| YAML 配置项 | 类型 | 默认值 | `bowld` 参数 | 环境变量 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `egress.disabled` | bool | `false` | `--disable-egress` | `BOWL_DISABLE_EGRESS`、`BOWL_EGRESS_DISABLED` | 禁用单沙箱出口代理与 TAP 网络隔离 |
| `egress.master_key` | string | `""` | `--egress-master-key` | `BOWL_EGRESS_MASTER_KEY` | 64 位十六进制字符串（32 字节），用于 AES-256-GCM 加密密钥；在 `firecracker` 驱动下未禁用出口时必填 |
| `egress.tap_cidr` | string | `""` | `--tap-cidr` | `BOWL_TAP_CIDR`、`BOWL_EGRESS_TAP_CIDR` | 为沙箱分配 `/30` TAP 子网的 IPv4 CIDR 地址池（默认 `10.200.0.0/16`） |
| `egress.tap_prefix` | string | `""` | `--tap-prefix` | `BOWL_TAP_PREFIX`、`BOWL_EGRESS_TAP_PREFIX` | 宿主机 TAP 网卡名称前缀（默认 `btap`，最长 8 个字符） |
| `egress.dial_timeout` | duration | `"15s"` | `--egress-dial-timeout` | `BOWL_EGRESS_DIAL_TIMEOUT` | 出口代理连接上游目标的拨号超时时间 |
| `ingress.addr` | string | `""` | `--ingress-addr` | `BOWL_INGRESS_ADDR` | 子域名入口反向代理监听地址（为空时关闭） |
| `ingress.sandbox_domain` | string | `""` | `--sandbox-domain` | `BOWL_SANDBOX_DOMAIN`、`BOWL_INGRESS_SANDBOX_DOMAIN` | `<port>-<sandbox-id>.<domain>` 使用的基础泛域名（设置 `ingress.addr` 时必填） |
| `ingress.tls_cert` | string | `""` | `--ingress-tls-cert` | `BOWL_INGRESS_TLS_CERT` | 泛域名 TLS 证书 PEM 文件路径 |
| `ingress.tls_key` | string | `""` | `--ingress-tls-key` | `BOWL_INGRESS_TLS_KEY` | 泛域名 TLS 私钥 PEM 文件路径 |
| `ingress.allow_insecure` | bool | `false` | `--ingress-allow-insecure` | `BOWL_INGRESS_ALLOW_INSECURE` | 允许无 TLS 的明文 HTTP 入口（仅限本地测试） |
| `ingress.response_header_timeout` | duration | `"15s"` | `--ingress-response-header-timeout` | `BOWL_INGRESS_RESPONSE_HEADER_TIMEOUT` | 等待沙箱内服务返回响应头的超时时间 |
| `ingress.idle_conn_timeout` | duration | `"60s"` | `--ingress-idle-conn-timeout` | `BOWL_INGRESS_IDLE_CONN_TIMEOUT` | 与沙箱上游服务的空闲长连接超时时间 |
| `ingress.max_response_header_bytes` | int64 | `65536` | `--ingress-max-response-header-bytes` | `BOWL_INGRESS_MAX_RESPONSE_HEADER_BYTES` | 上游响应头最大字节数（64 KiB） |

## 日志、可观测性与客户端配置

| YAML 配置项 | 类型 | 默认值 | `bowld` / `bowl` 参数 | 环境变量 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `logging.level` | string | `"info"` | `--log-level` | `BOWL_LOG_LEVEL`、`BOWL_LOGGING_LEVEL` | 日志级别：`debug`、`info`、`warn` 或 `error` |
| `logging.format` | string | `"json"` | `--log-format` | `BOWL_LOG_FORMAT`、`BOWL_LOGGING_FORMAT` | 日志格式：`json` 或 `text` |
| `observability.admin_addr` | string | `""` | `--observability-admin-addr` | `BOWL_ADMIN_ADDR`、`BOWL_OBSERVABILITY_ADMIN_ADDR` | `/metrics`、`/debug/pprof/` 与 `/debug/flight-recorder` 的监听地址（`host:port` 或 `unix:///path`） |
| `observability.slow_fuse_threshold` | duration | `"100ms"` | `--observability-slow-fuse-threshold` | `BOWL_OBSERVABILITY_SLOW_FUSE_THRESHOLD` | FUSE 桥接慢请求告警阈值 |
| `observability.slow_block_threshold` | duration | `"100ms"` | `--observability-slow-block-threshold` | `BOWL_OBSERVABILITY_SLOW_BLOCK_THRESHOLD` | 块设备慢 I/O 告警阈值 |
| `observability.flight_recorder_enabled` | bool | `false` | `--observability-flight-recorder-enabled` | `BOWL_OBSERVABILITY_FLIGHT_RECORDER_ENABLED` | 启用 Go `runtime/trace` 飞行记录器快照 |
| `observability.flight_recorder_min_age` | duration | `"10s"` | `--observability-flight-recorder-min-age` | `BOWL_OBSERVABILITY_FLIGHT_RECORDER_MIN_AGE` | 飞行记录器保留追踪数据的最小时间窗口 |
| `observability.flight_recorder_max_bytes` | int64 | `10485760` | `--observability-flight-recorder-max-bytes` | `BOWL_OBSERVABILITY_FLIGHT_RECORDER_MAX_BYTES` | 飞行记录器缓冲区上限（10 MiB） |
| `client.host` | string | `""` | `bowl --host` | `BOWL_HOST`、`BOWL_CLIENT_HOST` | `bowl` 默认连接的 HTTP 或 HTTPS 控制面 URL |
| `client.socket` | string | `""` | `bowl --socket` | `BOWL_SOCKET`、`BOWL_CLIENT_SOCKET` | `bowl` 默认连接的 Unix 域套接字路径 |
| `client.json` | bool | `false` | `bowl --json` | `BOWL_JSON`、`BOWL_CLIENT_JSON` | 在 `bowl` 中默认启用 JSON 输出 |
| `client.quiet` | bool | `false` | `bowl --quiet` | `BOWL_QUIET`、`BOWL_CLIENT_QUIET` | 在 `bowl` 中默认启用静默输出（仅输出 ID） |

## 配置文件示例

以下示例展示了一台 Linux 宿主机启用 Firecracker、Jailer 和本地可观测性服务时的最小生产配置。将占位符替换为你的实际环境值：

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

- `DB_PASSWORD`：PostgreSQL 中 `bowl` 角色的密码。
- `HEX_64_CHAR_MASTER_KEY`：通过 `openssl rand -hex 32` 生成的 32 字节十六进制加密主密钥。

## 下一步

- 在 [生产环境部署](/zh/docs/deployment/) 中了解宿主机目录规划与 Jailer 隔离配置。
- 在 [性能调优](/zh/docs/operations/tuning/) 中按业务负载调整块 I/O、缓存和任务并发参数。
