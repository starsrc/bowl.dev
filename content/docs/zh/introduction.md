---
title: Bowl 简介
description: 了解 Bowl 的核心定位、面向 AI Agent 与代码执行场景解决的问题，以及四大核心原语的协同方式。
lead: Bowl 为 AI Agent、代码运行器和自动化工作流提供隔离的微虚拟机沙箱与类 Git 的持久化数据卷，将运行环境、磁盘版本控制和网络边界收敛在一套自包含的控制平面与命令行工具中。
---

## 为什么选择 Bowl

AI Agent 和自动化代码执行任务需要按需创建、随时销毁的隔离环境。但在实际场景中，仅有隔离还不够：任务产生的文件需要在多次调用间持久保存，高风险修改前需要快速快照，并行实验需要独立分支，对外网络访问与 API 密钥也需要严格管控。

传统方案往往面临两难取舍：

- **容器**启动迅速，但与宿主机共享内核，面对不可信代码时隔离强度不足。
- **传统虚拟机**隔离性强，却把磁盘当作不透明的块镜像，难以分支、比对差异或合并变更。
- **自行拼装架构**（分别维护 VM 调度器、写时复制存储、出口防火墙与密钥托管服务）运维复杂，且容易出现安全盲区。

Bowl 用一个守护进程（`bowld`）、一套命令行工具（`bowl`）、一份统一配置文件（`bowl.yaml`）和一套 `/v1/` HTTP API，将上述能力整合为开箱即用的整体。

## 四大核心原语

Bowl 中的所有工作流都围绕四个原语展开：

| 原语 | 定位 | 常用命令 |
| --- | --- | --- |
| **镜像（Image）** | 标准 OCI 容器镜像，按层去重存储，作为沙箱根文件系统的只读基线。 | `bowl image pull`、`ls`、`tag`、`prune` |
| **数据卷（Volume）** | 生命周期独立于沙箱的持久化磁盘，内置分支、提交、标签、差异比对、三方合并、配额管理、宿主机文件访问以及 Linux FUSE 挂载能力。 | `bowl volume create`、`branch`、`commit`、`diff`、`merge`、`fs`、`mount` |
| **沙箱（Sandbox）** | 基于数据卷分支启动的 Firecracker 微虚拟机隔离运行环境。你可以执行命令、在线快照提交、派生子沙箱到新分支，或随时销毁重建而不丢失数据卷中的文件。 | `bowl sandbox create`、`exec`、`commit`、`fork`、`rm` |
| **出口与入口（Egress & Ingress）** | 默认拒绝的出口策略与代理侧密钥注入（明文凭据永不进入沙箱），以及面向沙箱暴露端口的子域名入口路由。 | `bowl egress policy`、`secret`、`audit`、`bowl sandbox ingress-token` |

镜像提供只读起点，数据卷承载持久化状态与历史版本，沙箱负责隔离计算，出口与入口管控所有跨越沙箱边界的流量。

## 套件中的三个程序

Bowl 包含三个轻量的 Go 二进制程序：

| 程序 | 运行位置 | 职责 |
| --- | --- | --- |
| `bowld` | 宿主机 | 核心守护进程，提供 `/v1/` 控制 API、后台任务调度器、Firecracker 或 mock 沙箱运行时、出口代理与网络隔离、入口反向代理以及可选的可观测性管理端点。 |
| `bowl` | 宿主机 | 命令行客户端，与 `bowld` 共享 `bowl.yaml` 配置，并内置 Linux 宿主机 FUSE 挂载运行时。 |
| `bowl-agent` | 沙箱内部 | 轻量级客户机代理，通过 `virtio-vsock` 负责命令执行、在线文件系统冻结与解冻以及入口流量桥接。 |

## 平台支持与当前限制

部署 Bowl 前，先了解当前版本的适用边界：

- **单机控制平面**：`bowld` 在单台宿主机上运行，使用 **PostgreSQL** 存储元数据，使用本地目录（`data_dir`）存储对象与块数据。目前未内置 SQLite、S3 兼容对象存储后端或多节点集群调度。
- **真实隔离依赖 Linux**：Firecracker 微虚拟机、TAP 与 eBPF 出口隔离以及 `bowl volume mount`（FUSE）要求 64 位 Linux（`x86_64` 或 `aarch64`），且宿主机具备 KVM（`/dev/kvm`）、TUN/TAP（`/dev/net/tun`）和 FUSE（`/dev/fuse`）。
- **本地开发支持 mock 模式**：在 macOS 或无 KVM 的宿主机上，`--driver auto` 会自动回退为 `--driver mock`，你可以在本地完整体验镜像管理、数据卷版本控制、宿主机文件读写（`bowl volume fs`）和 `/v1/` API。
- **OCI 镜像拉取仅支持匿名仓库**：`bowl image pull` 目前仅支持匿名拉取公开或内网免鉴权镜像仓库。
- **`/v1/` 控制 API 未内置认证**：默认情况下，`bowld` 仅监听权限为 `0600` 的本地 Unix Socket（`/tmp/bowl/bowld.sock`）。若启用 TCP 监听（`listen_addr`），务必部署在私有网络内或置于带认证的 TLS 反向代理之后。

完整兼容性矩阵见 [系统要求与当前限制](/zh/docs/reference/requirements/)。

## 下一步

- 阅读 [核心概念](/zh/docs/introduction/concepts/)，了解数据卷、分支、提交与沙箱之间的协作模型。
- 前往 [安装 Bowl](/zh/docs/quickstart/)，在 Linux 上一键安装或从源码构建 mock 模式。
- 查看 [性能基准测试](/zh/docs/operations/benchmarks/)，了解经过实测的 POSIX 兼容性、启动延迟与写时复制存储效率数据。
