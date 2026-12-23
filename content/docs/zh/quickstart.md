---
title: 安装 Bowl
description: 使用 install.sh 在 64 位 Linux 上安装 Bowl，或在 macOS 及无 KVM 宿主机上从源码构建并以 mock 模式运行。
lead: 在支持 KVM 的 64 位 Linux 宿主机上使用一键脚本安装完整版 Bowl，或在 macOS 与无 KVM 机器上从源码构建并运行 mock 模式。
---

## 选择安装方式

| 方式 | 适用场景 | 沙箱驱动 |
| --- | --- | --- |
| **Linux 一键脚本（`install.sh`）** | 具备 `/dev/kvm` 的 64 位 Linux（`x86_64` 或 `aarch64`）生产及完整功能环境。 | `firecracker` |
| **源码构建（mock 模式）** | macOS 本地开发，或未开启嵌套 KVM 的云服务器。 | `mock` |

## Linux Firecracker 运行前置条件

如需启用真实 Firecracker 沙箱、eBPF 出口隔离和 FUSE 数据卷挂载，宿主机需满足以下条件：

- 64 位 Linux（`x86_64` 或 `aarch64`），内核版本 `4.14` 及以上（建议 `5.10` 及以上）
- 已开启硬件虚拟化且 `/dev/kvm` 可访问
- 支持 TUN/TAP 设备（`/dev/net/tun`）与 FUSE 设备（`/dev/fuse`）
- 内核已启用 eBPF 系统调用支持
- 系统包管理器为 `apt-get`、`dnf` 或 `yum`
- 具备 `root`（`sudo`）权限，用于安装依赖以及运行 Firecracker 和网络隔离

> [!NOTE]
> 常见的多租户公有云虚拟机通常未开放嵌套虚拟化（`/dev/kvm`）。在云上运行真实 Firecracker 微虚拟机时，建议选用弹性裸金属实例或明确支持嵌套 KVM 的机型。

## 方式一：在 Linux 上使用 install.sh 安装

`install.sh` 会先校验宿主机硬件与内核兼容性，再自动安装缺失依赖、从源码编译 `bowld`、`bowl` 与 `bowl-agent`、初始化 PostgreSQL 并生成 `/etc/bowl/bowl.yaml`。

### 先执行兼容性预检

如想在不改动系统的前提下检查宿主机是否具备 KVM、TUN/TAP、FUSE 和 eBPF 支持，先运行预检模式：

```bash
curl -fsSL https://raw.githubusercontent.com/starsrc/Bowl/main/install.sh | \
  bash -s -- --check-only
```

若某项检查未通过，脚本会立即退出并给出具体的缺失项提示，不会对系统做任何修改。

### 执行安装

在 Linux 宿主机上运行安装脚本：

```bash
curl -fsSL https://raw.githubusercontent.com/starsrc/Bowl/main/install.sh | bash
```

脚本会依次完成以下工作：

1. 校验操作系统、CPU 架构、内核版本、`/dev/kvm`、`/dev/net/tun`、`/dev/fuse` 与 eBPF 支持。
2. 安装缺失的系统软件包（`curl`、`tar`、`openssl`、`git`、`ca-certificates`、`fuse3`，若未设置 `BOWL_DATABASE_URL` 则一并安装 `postgresql`）。
3. 将 Go `1.26.5`（或更高版本）安装到 `/usr/local/go`。
4. 从官方发布页下载 Firecracker `v1.11.0` 和 `jailer` 至 `/usr/local/bin/`，并下载与架构匹配的未压缩 `vmlinux-6.1.*` 客户机内核至 `/var/lib/bowl/vmlinux`。
5. 初始化本地 PostgreSQL，创建 `bowl` 角色与数据库（若已指定 `BOWL_DATABASE_URL` 则跳过）。
6. 编译并将 `bowld`、`bowl`、`bowl-agent` 安装至 `/usr/local/bin/`。
7. 创建 `/var/lib/bowl/data` 并生成 `/etc/bowl/bowl.yaml`（默认 `driver: "firecracker"` 并自动生成 `egress.master_key`）。若 `/etc/bowl/bowl.yaml` 已存在，脚本会保留原有配置。

> [!IMPORTANT]
> `install.sh` 从源码克隆并编译，默认 `BOWL_REF` 为 `main`。如需安装指定分支或本地源码目录，运行前设置 `BOWL_REF` 或 `BOWL_SRC_DIR`。

### 安装脚本环境变量覆盖

可通过以下环境变量自定义安装路径、组件版本或外部 PostgreSQL 实例：

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `BOWL_DATABASE_URL` | *（本地 PostgreSQL）* | 连接已有 PostgreSQL 数据库并跳过本地数据库初始化。 |
| `BOWL_SRC_DIR` | *（从 GitHub 克隆）* | 直接使用本地源码目录构建，跳过 `git clone`。 |
| `BOWL_REPO_URL` | `https://github.com/starsrc/Bowl.git` | 要克隆的 Git 仓库地址。 |
| `BOWL_REF` | `main` | 要构建的 Git 分支、标签或提交。 |
| `BOWL_BIN_DIR` | `/usr/local/bin` | `bowld`、`bowl`、`bowl-agent` 的安装目录。 |
| `BOWL_DATA_DIR` | `/var/lib/bowl/data` | 写入 `bowl.yaml` 的对象与块数据存储目录。 |
| `BOWL_KERNEL_IMAGE` | `/var/lib/bowl/vmlinux` | 客户机内核文件的保存路径。 |
| `BOWL_CONFIG_FILE` | `/etc/bowl/bowl.yaml` | 目标配置文件路径。 |
| `BOWL_GO_VERSION` | `1.26.5` | 需要安装的最低 Go 工具链版本。 |
| `BOWL_FIRECRACKER_VERSION` | `v1.11.0` | 要下载的 Firecracker 与 Jailer 版本。 |

例如，连接外部 PostgreSQL 执行安装：

```bash
curl -fsSL https://raw.githubusercontent.com/starsrc/Bowl/main/install.sh | \
  BOWL_DATABASE_URL="postgres://bowl:PASSWORD@DB_HOST:5432/bowl?sslmode=require" \
  bash
```

将 `PASSWORD` 和 `DB_HOST` 替换为你的数据库密码与地址。

## 方式二：从源码构建或运行 mock 模式

在 macOS、无 `/dev/kvm` 的宿主机，或希望直接从本地源码构建的环境下，准备 Go `1.26.5` 和可访问的 PostgreSQL 实例即可。

1. 克隆仓库并进入项目目录：

```bash
git clone https://github.com/starsrc/Bowl.git
cd Bowl
```

2. 构建宿主机二进制程序：

```bash
go build -o ./bin/bowld ./cmd/bowld
go build -o ./bin/bowl ./cmd/bowl
```

3. 可选：如果需要制作自定义 Firecracker 根文件系统镜像，交叉编译静态 Linux 版 `bowl-agent`：

```bash
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
  go build -o ./bin/bowl-agent ./cmd/bowl-agent
```

4. 配置 PostgreSQL 连接字符串并以 mock 模式启动 `bowld`：

```bash
export BOWL_DATABASE_URL="postgres://bowl:bowl@127.0.0.1:5432/bowl?sslmode=disable"
export BOWL_EGRESS_MASTER_KEY="$(openssl rand -hex 32)"
./bin/bowld --data-dir ./data --driver mock
```

在 `--driver mock` 模式下，`BOWL_EGRESS_MASTER_KEY` 为可选项——若未设置，`bowld` 会自动生成开发用主密钥并持久化至 `./data/egress.key`（权限 `0600`）。

## 验证安装

在第二个终端中验证 `bowl` 是否能正常连接 `bowld`：

```bash
sudo bowl health
```

如果是源码构建并以当前用户运行 `bowld`，执行 `./bin/bowl health`（无需 `sudo`）。

输出类似如下内容：

```text
STATUS   ok
DRIVER   firecracker
DATABASE ok
```

> [!TIP]
> `bowld` 会将 `/tmp/bowl/bowld.sock` 的权限设为 `0600`。执行 `bowl` 时需使用与 `bowld` 相同的系统用户（例如 `bowld` 以 `root` 运行时，使用 `sudo bowl`）。

## 下一步

- 前往 [运行第一个沙箱](/zh/docs/quickstart/first-sandbox/)，拉取镜像、启动沙箱、在线快照并派生新分支。
- 阅读 [生产环境部署](/zh/docs/deployment/)，了解 `systemd` 托管、Jailer 加固与独立数据盘配置。
