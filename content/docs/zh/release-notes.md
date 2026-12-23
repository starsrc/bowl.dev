---
title: 版本更新
description: Bowl 当前的预发布状态、基于 Git 历史的真实开发里程碑以及升级注意事项。
lead: 了解 Bowl 当前的版本发布状态、仓库中的真实开发里程碑记录以及二进制与数据库升级注意事项。
---

## 当前发布状态

Bowl 目前处于 **1.0 前的活跃开发阶段**，仓库中**尚未创建带版本号的 Git 标签（`v*`）或 GitHub Releases**。

- 最新的 v2 能力位于 [starsrc/Bowl](https://github.com/starsrc/Bowl) 的 `v2/object-store` 分支。
- 尚未发布预编译二进制包、Docker 镜像或 Helm Chart；`install.sh` 会在 Linux 上从源码编译安装。
- `install.sh` 默认检出 `BOWL_REF=main`。需要编译特定分支或提交时，可通过环境变量指定 `BOWL_REF`，或设置 `BOWL_SRC_DIR` 指向本地源码目录。

## 开发里程碑

以下时间线汇总了 `v2/object-store` 分支截至提交 `a67f3bc1` 的真实提交记录。

### 2026-12-23 — Linux 一键安装脚本与文档更新（`a67f3bc1`、`b64f5922`）

- 新增 Linux 一键安装脚本 `install.sh`，支持 `--check-only` 硬件与内核预检，以及 Go、Firecracker、Jailer、客体 `vmlinux` 内核、PostgreSQL 与 `/etc/bowl/bowl.yaml` 的自动化安装配置。
- 更新中英文仓库 README 并引入 Bowl.dev 品牌标识。

### 2026-12-21 — 零依赖可观测性与基准测试执行器（`958f365d`、`dc541e4b`、`632cd337`）

- 新增结构化 `log/slog` 日志（`json` 与 `text`）、跨 HTTP、后台任务与 `bowl-agent` 的 W3C `traceparent` 与 `X-Request-ID` 链路传播、Prometheus `/metrics` 指标输出、`/debug/pprof/` 及 Go `runtime/trace` 飞行记录器快照（`/debug/flight-recorder`）。
- 扩展基准测试 SSH 执行器，支持多 Linux 发行版与 OpenMPI 5。

### 2026-12-20 — 裸金属基准测试、块设备优化、FUSE 挂载与统一配置（`3ef8ef87`..`e00ad61c`）

- 新增可复现的裸金属基准测试套件（`pjdfstest`、`fio`、`mdtest`、`juicefs-bench`、`lifecycle` 与 `storage`）并记录基线成绩。
- 优化 `vhostblk`（netpoller 唤醒、有界工作池、缓冲区复用）与 `ext4blk`（分段写时复制锁、I/O 合并、可选 `O_DIRECT`），新增提交时的文件级脏区间回放，并在生成的 ext4 超级块中启用 `FeatureCompatDirIndex`。
- 新增 Linux 宿主机 FUSE 数据卷挂载（`bowl volume mount`）、子路径挂载、xattr 扩展属性操作、FUSE HTTP 桥接接口、挂载租约管理与 POSIX errno 映射。
- 新增由 `bowld` 与 `bowl` 共用的统一 Viper YAML 配置（`bowl.yaml`、`bowl.example.yaml`），并将后台任务调度重构至 `control/task`。

### 2026-12-19 — 控制面 API、CLI、eBPF 出口隔离与子域名入口（`0e781e17`..`a7e101e1`）

- 实现无状态 `/v1/` HTTP/UDS 控制面 API、`bowld` 守护进程、Cobra `bowl` CLI、PostgreSQL 沙箱元数据持久化以及入口令牌签发（`bowl sandbox ingress-token`）。
- 新增单沙箱 `/30` TAP 网卡与 eBPF TC 出口隔离，加固七层出口代理、AES-256-GCM 密钥库以及按需 TLS MITM 密钥注入。
- 加固 `vhostblk`、`virtio-vsock` 与 Firecracker Jailer 集成，并实现基于 vsock 的子域名隔离入口反向代理。

### 2026-12-15 至 2026-12-19 — v2 全新存储与运行时基础（`6c23e967`..`d036360b`）

- 构建无状态分片本地对象存储与基于 PostgreSQL 的写时复制（CoW）POSIX 存储层。
- 实现统一的数据卷模块，支持类 Git 分支、提交 DAG、标签、差异对比、三方合并、持久化分支可写上层、配额管理以及 `ext4blk` 写时复制块设备。
- 实现多架构 OCI 镜像拉取（含 ChainID 去重与同步清理）及沙箱运行时。

## 升级与兼容性说明

从更新的提交升级 `bowld`、`bowl` 与 `bowl-agent` 时，按以下步骤操作：

1. **升级前完成备份**：使用 `pg_dump` 备份 PostgreSQL，并备份 `data_dir` 与 `/etc/bowl/bowl.yaml`。务必保留原有的 `egress.master_key`；丢失该主密钥会导致已加密的出口密钥无法解密。
2. **预期沙箱与入口中断**：停止 `bowld` 会在 `server.shutdown_timeout` 内优雅关闭所有运行中的沙箱并清空内存中的入口路由。停机前先执行 `bowl sandbox commit` 保存未提交的沙箱数据。
3. **同步替换全部三个二进制文件**：同时重新编译并替换 `bowld`、`bowl` 与 `bowl-agent`（若客体代理协议有变更，同步更新客体 rootfs 镜像中的 `bowl-agent`）。
4. **自动执行数据库迁移**：启动新版本 `bowld` 时，守护进程会自动对全部六个模块（`layer`、`volume`、`oci`、`control/task`、`sandbox/egress` 和 `sandbox`）执行向前 SQL 迁移。

## 下一步

- 在 [监控与日常运维](/zh/docs/operations/monitoring/) 中查阅完整的备份、恢复与监控操作。
- 在 [从源码构建与参与贡献](/zh/docs/development/) 中从最新源码编译 Bowl。
