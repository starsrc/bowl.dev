---
title: 系统要求与当前限制
description: Bowl 支持的操作系统、硬件与软件前提条件以及当前版本的功能边界。
lead: 部署 Bowl 前，先核对宿主机硬件、Linux 内核与依赖软件要求，并了解当前平台的兼容范围与已知限制。
---

## 宿主机平台兼容性

Bowl 完整的 Firecracker 沙箱运行时、TAP + eBPF 出口网络隔离以及宿主机 FUSE 挂载仅支持 64 位 Linux。在 macOS 或不具备 KVM 的 Linux 宿主机上，可使用 `--driver mock` 进行控制面、数据卷、镜像与 API 的本地开发和测试。

| 能力 | 具备 KVM 的 Linux（`x86_64` / `aarch64`） | macOS 或无 KVM 的 Linux（`--driver mock`） |
| --- | --- | --- |
| 控制面（`bowld`）与 CLI（`bowl`） | 支持 | 支持 |
| OCI 镜像拉取、标签与清理 | 支持 | 支持 |
| 版本化数据卷（分支、提交、标签、差异、合并、配额） | 支持 | 支持 |
| 宿主机文件命令（`bowl volume fs`） | 支持 | 支持 |
| 宿主机 FUSE 挂载（`bowl volume mount`） | 支持（需要 `/dev/fuse` 与 `fusermount3`） | 不支持 |
| 真实 Firecracker microVM 沙箱 | 支持（需要 `/dev/kvm`） | 仅内存模拟 VMM |
| Linux TAP + eBPF TC 出口隔离 | 支持（需要 `/dev/net/tun` 与 BPF） | 仅本机回环代理 |
| 子域名入口路由 | 支持 | 支持 |

## Linux 宿主机前提条件

在 Linux 上运行生产级 Firecracker 沙箱与宿主机 FUSE 挂载，需要满足以下条件：

- **处理器架构**：64 位 `x86_64` 或 `aarch64`。
- **内核版本**：Linux `4.14` 及以上（推荐 `5.10` 及以上）。
- **硬件虚拟化**：`/dev/kvm` 可用（物理机或开启嵌套虚拟化的主机，且已启用 Intel VT-x、AMD-V 或 ARM 虚拟化扩展）。
- **网络能力**：`/dev/net/tun` 可用，且内核未禁用 BPF 系统调用（`CONFIG_BPF_SYSCALL`）。
- **宿主机 FUSE 挂载**：`/dev/fuse` 可用，且已安装 `fuse3`（提供 `fusermount3` 或回退用的 `fusermount`）。
- **运行权限**：以 `--driver firecracker` 且开启出口管控运行 `bowld` 时，需要 root 权限（或等效能力，包括 `CAP_NET_ADMIN`、`CAP_BPF`/`CAP_SYS_ADMIN` 及 `/dev/kvm`、`/dev/net/tun` 设备访问权），用于创建 TAP 网卡、挂载 eBPF 流量控制程序、配置 TAP sysctl 并启动 Firecracker `jailer`。
- **包管理器（仅 `install.sh` 需要）**：`apt-get`、`dnf` 或 `yum`。

运行预检脚本验证宿主机兼容性（不修改任何系统状态）：

```bash
curl -fsSL https://raw.githubusercontent.com/starsrc/Bowl/main/install.sh | bash -s -- --check-only
```

## 软件依赖

| 依赖组件 | 版本 / 要求 | 用途 |
| --- | --- | --- |
| PostgreSQL | 可访问的 PostgreSQL 服务（裸金属基准测试基于 PostgreSQL 16.16 验证；开发测试环境使用 PostgreSQL 17） | 必填元数据存储，保存数据卷、存储层、镜像、沙箱、出口策略、加密密钥、审计日志与任务队列 |
| Go | `1.26.5` | 从源码编译 `bowld`、`bowl` 与 `bowl-agent`（`install.sh` 会自动安装） |
| Firecracker 与 Jailer | `v1.11.0`（`install.sh` 默认安装版本） | MicroVM 虚拟化引擎与可选的生产环境 chroot/cgroup 隔离封装 |
| 客体 Linux 内核 | 未压缩的 `vmlinux`（`install.sh` 默认下载 `6.1.x`） | Firecracker microVM 启动内核 |
| `fuse3` | `fusermount3`（或 `fusermount`） | 在 Linux 宿主机使用 `bowl volume mount` 时必需 |

## 客体 rootfs 镜像要求

真实 Firecracker 沙箱会从 `rootfs` 数据卷启动，并等待 `bowl-agent` 在 `virtio-vsock` 端口 `5200` 上响应健康检查。

- 在 `--driver mock` 模式下，由于不会真正启动客体内核，常规容器镜像（如 `alpine:latest`）可直接运行。
- 在 `--driver firecracker` 模式下，客体 `rootfs` 镜像必须包含 `/usr/local/bin/bowl-agent`，并配备 PID 1 初始化脚本以挂载 `/proc`、`/sys` 和 `/dev`、拉起 `lo` 回环接口并启动 `bowl-agent`（或通过 `firecracker.kernel_boot_args` 指向自定义 init 程序）。

## 当前限制

规划 Bowl 部署时需留意以下边界条件：

- **单节点控制面**：Bowl 未内置多节点集群或分布式调度能力。单个 `bowld` 实例负责管理本机存储、本机 microVM 及后端 PostgreSQL 元数据。
- **仅支持 PostgreSQL 与本地磁盘**：元数据强依赖 PostgreSQL，不可变对象与块增量存储在本地磁盘（`data_dir`）。当前未内置 SQLite 或远程 S3/OSS 对象存储后端。
- **控制面无内置认证或 TLS**：`/v1/` API 默认监听权限为 `0600` 的本地 Unix 域套接字。开启 `listen_addr` 时，必须在前端放置带认证的 TLS 反向代理。
- **OCI 镜像拉取仅支持匿名访问**：尚未实现私有镜像仓库的 Docker 凭据或令牌认证。
- **不支持交互式 PTY 终端附着**：`bowl sandbox exec` 执行单条命令，支持标准输入管道、带缓冲的标准输出与标准错误（在 32 MiB 帧上限内单流约 11.9 MiB）、退出码透传与超时控制，不支持交互式 TTY 分配。
- **重启后沙箱与入口路由不保留**：重启 `bowld` 会停止活跃沙箱，将数据库中遗留的 `running` 记录修正为 `stopped`，并清空内存中的入口路由表。数据卷、提交、分支、标签、镜像、出口策略、密钥、审计日志与任务历史均会持久保留。
- **Unix 套接字路径长度限制**：受限于 Linux `AF_UNIX` 路径长度，Bowl 要求每个沙箱的 `blk.sock` 与 `vsock.sock` 路径长度严格小于 100 字节。保持 `data_dir`、`sandbox.work_dir`、`firecracker.chroot_base_dir` 及自定义沙箱 ID 足够简短。
- **保留客体端口**：端口 `5200`（或自定义的 `agent_port`）保留给 `bowl-agent` 控制通道，不能通过入口路由对外暴露。
- **仅提供源码构建**：仓库当前未发布预编译二进制包、Docker 镜像、Helm Chart 或 `systemd` 服务文件，`install.sh` 会在 Linux 上从源码编译安装。
- **无内置备份命令**：备份与恢复需采用标准的 PostgreSQL（`pg_dump`）及文件系统（`data_dir` 与 `bowl.yaml`）流程。

## 下一步

- 在 [安装 Bowl](/zh/docs/quickstart/) 中完成受支持宿主机的安装。
- 在 [安全与加固](/zh/docs/security/) 中加固单节点生产环境。
