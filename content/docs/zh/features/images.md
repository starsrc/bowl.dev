---
title: 镜像管理
description: 在 Bowl 的去重本地镜像目录中拉取、查看、打标签、删除及清理 OCI 容器镜像。
lead: Bowl 使用标准 OCI 容器镜像作为沙箱根文件系统的只读起点，并在跨镜像存储时自动按层去重。
---

## Bowl 如何存储镜像

执行镜像拉取时，`bowld` 会下载镜像清单与各压缩层（支持 `gzip`、`zstd` 与未压缩 tar），校验层摘要并将其解包至 Bowl 的写时复制 POSIX 层存储。所有层均按 OCI `ChainID` 去重，因此多个共享基础层的镜像在磁盘上只保留一份公共数据。

所有镜像操作均位于 `bowl image`（别名 `bowl img`）子命令下。

> [!NOTE]
> `bowl image pull` 目前仅支持匿名 OCI 镜像仓库，暂不支持私有仓库认证凭据。

## 拉取镜像

按标签或摘要拉取镜像：

```bash
bowl image pull alpine:latest
```

如需指定目标架构平台或控制本地已存在镜像时的拉取策略，传入 `--platform` 与 `--policy`：

```bash
bowl image pull ubuntu:24.04 --platform linux/amd64 --policy if_not_present
```

| 参数 | 可选值 | 行为说明 |
| --- | --- | --- |
| `--platform` | `os/arch` 或 `os/arch/variant` | 覆盖 `oci.default_platform`（默认使用宿主机操作系统与 CPU 架构）。 |
| `--policy` | `if_not_present`（默认）、`always` | `if_not_present` 直接复用本地已有匹配镜像；`always` 强制向仓库拉取最新元数据。 |

### 本地测试允许明文 HTTP 仓库

默认情况下，Bowl 拉取 OCI 镜像要求使用 HTTPS。如果本地开发搭建了明文 HTTP 镜像仓库，可在 `bowl.yaml` 中设置 `oci.insecure: true`（或启动 `bowld` 时传入 `--oci-insecure`）。生产环境切勿启用 `oci.insecure`。

## 查看与检查镜像

列出本地目录中的全部镜像：

```bash
bowl image ls
```

查看镜像详情（包括摘要、架构平台、OCI 配置、解包后的层链和磁盘占用）：

```bash
bowl image inspect alpine:latest
```

如果同一镜像引用拉取了多个平台架构，通过 `--platform` 指定查看目标：

```bash
bowl image inspect ubuntu:24.04 --platform linux/arm64
```

## 管理本地标签

你可以为本地已存储的任意镜像摘要添加新标签，无需重新拉取：

```bash
bowl image tag IMAGE_DIGEST my-base:v1
```

将 `IMAGE_DIGEST` 替换为 `bowl image ls` 或 `bowl image inspect` 显示的镜像摘要。若同一摘要存在多个平台，附带 `--platform`。

列出所有本地镜像标签：

```bash
bowl image tags
```

## 删除与清理无用镜像

删除本地目录中的指定标签或镜像引用：

```bash
bowl image rm my-base:v1
```

当镜像关联多个标签或需要强制移除时，传入 `-f`（`--force`）：

```bash
bowl image rm alpine:latest --force
```

删除镜像标签不会影响正在被数据卷引用的底层数据。如需回收目录中未被任何数据卷或标签引用的镜像与层，执行 `prune`（`bowl gc` 当前也会触发协同镜像清理）：

```bash
bowl image prune
```

执行系统级垃圾回收：

```bash
bowl gc
```

## 下一步

- 基于已拉取的镜像创建版本化根文件系统，参见 [数据卷与版本控制](/zh/docs/features/volumes/)。
- 直接基于镜像启动隔离微虚拟机，参见 [沙箱](/zh/docs/features/sandboxes/)。
- 查阅全部镜像子命令与参数说明，参见 [命令行参考](/zh/docs/reference/cli/)。
