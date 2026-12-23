---
title: 宿主机文件访问与挂载
description: 使用跨平台的 bowl volume fs 读写与删除数据卷文件，或在 Linux 上通过 FUSE 将数据卷分支挂载为本地目录。
lead: 无需启动沙箱，即可在宿主机上直接查看和修改数据卷文件：支持跨平台的 bowl volume fs 命令，以及 Linux 原生 FUSE 挂载。
---

## 选择 volume fs 还是 FUSE 挂载

Bowl 提供两种在宿主机上操作数据卷文件的方式：

| 方式 | 平台支持 | 适用场景 |
| --- | --- | --- |
| **`bowl volume fs`** | Linux、macOS 及所有支持 `bowl` 的系统 | 读取单个文件、列目录、上传初始文件、编写自动化脚本，以及在 mock 模式下使用。 |
| **`bowl volume mount`** | 仅限 Linux（需 `/dev/fuse` 与 `fusermount3`） | 直接用本地编辑器、编译器、`rsync`、`git` 或宿主机测试工具以标准 POSIX 目录方式操作数据卷分支。 |

## 使用 bowl volume fs 跨平台访问文件

`bowl volume fs` 子命令通过 `/v1/` 控制 API 工作，不依赖操作系统特性。

### 读取文件与元信息

读取类命令必须传入 `--ref`（分支名、标签名或提交 ID）：

```bash
bowl volume fs ls VOLUME_ID /workspace --ref main
bowl volume fs stat VOLUME_ID /workspace/app.py --ref main
bowl volume fs cat VOLUME_ID /workspace/app.py --ref main
```

将 `VOLUME_ID` 替换为 `bowl volume ls` 返回的数据卷 ID。

### 写入与删除文件

写入与删除类命令必须传入 `--branch`，改动会直接写入目标分支的可写上层。

将本地文件写入数据卷，并指定八进制文件权限（`--mode`，默认 `0644`）：

```bash
bowl volume fs write VOLUME_ID /workspace/config.yaml \
  --branch main --mode 0644 -f ./local-config.yaml
```

省略 `-f` 时，命令从标准输入读取内容：

```bash
printf 'hello from host\n' | \
  bowl volume fs write VOLUME_ID /workspace/hello.txt --branch main
```

删除分支中的指定文件或路径：

```bash
bowl volume fs rm VOLUME_ID /workspace/hello.txt --branch main
```

如需将宿主机上的修改固化为不可变快照，随后提交该分支：

```bash
bowl volume commit VOLUME_ID --branch main -m "Update workspace files" --wait
```

> [!IMPORTANT]
> 如果目标分支当前存在活跃的读写挂载（运行中的沙箱或读写 FUSE 挂载），`bowl volume fs write` 与 `bowl volume fs rm` 会失败并返回 `mount_active`（`409`）。

## 在 Linux 上使用 FUSE 挂载分支

在具备 `/dev/fuse` 与 `fusermount3`（或 `fusermount`）的 Linux 宿主机上，`bowl volume mount` 可将数据卷分支或子目录挂载为本地目录，提供完整的 POSIX 语义——包括权限、符号链接、硬链接、扩展属性（`xattrs`）、`fsync` 以及反映数据卷配额的 `statfs`。

### 前置条件

- Linux 宿主机已就绪 `/dev/fuse` 且已安装 `fuse3`（`fusermount3`）。
- 本地已创建用于挂载的空目录。
- 读写挂载要求目标分支上没有其他运行中的沙箱或读写 FUSE 挂载。

### 挂载并编辑分支

1. 创建空挂载点目录：

```bash
mkdir -p /mnt/bowl-work
```

2. 在前台挂载目标分支。若分支头提交的层缓存可能仍在构建中，传入 `--wait`：

```bash
bowl volume mount VOLUME_ID /mnt/bowl-work --branch main --wait
```

可选参数：

- `--subpath PATH`：仅挂载数据卷中的指定子目录（默认为 `/`）。
- `--ro`：以只读模式挂载。同一分支允许多个只读挂载并发共享。

3. 在另一个终端中，像操作普通本地目录一样使用 `ls`、`cp`、`git` 或编辑器读写 `/mnt/bowl-work` 下的文件。

4. 操作完成后，在挂载终端按 **Ctrl+C**（或发送 `SIGTERM`）即可正常卸载并释放挂载租约。

5. 可选：将编辑结果提交为新的不可变快照：

```bash
bowl volume commit VOLUME_ID --branch main -m "Host FUSE edits" --wait
```

> [!NOTE]
> `bowl volume mount` 默认启用 `AllowOther: false`，挂载目录仅对执行该命令的系统用户可见。

## 查看活跃挂载与租约规则

每个 FUSE 挂载与运行中的沙箱都持有由 `bowld` 跟踪的租约，并自动发送心跳续期。`bowl volume mount` 使用内置的 `60s` 租约 TTL，而沙箱的挂载租约 TTL 由配置项 `sandbox.lease_ttl` 控制（同样默认为 `60s`）。

列出指定数据卷上当前的活跃挂载：

```bash
bowl volume mounts VOLUME_ID
```

租约互斥规则如下：

- 同一分支同一时刻只允许 **一个** 读写挂载。若重复发起读写挂载，或对已挂载分支执行 `volume fs write/rm`、`volume commit`、`volume merge`，都会返回 `mount_active`（`409`）。
- 同一分支支持任意数量的只读挂载（`--ro`）并发挂载。
- 如果 FUSE 挂载进程异常崩溃而未正常卸载，`bowld` 会在 `60s` 租约 TTL 过期后自动回收租约。

## 下一步

- 管理分支、标签、差异比对与合并，参见 [数据卷与版本控制](/zh/docs/features/volumes/)。
- 了解如何基于 `rootfs` 数据卷启动沙箱，参见 [沙箱](/zh/docs/features/sandboxes/)。
- 调整 FUSE 慢操作日志告警阈值，参见 [监控与日常运维](/zh/docs/operations/monitoring/)。
