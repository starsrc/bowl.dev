---
title: 为 AI Agent 工作区创建分支与回滚
description: 学习如何为 Bowl 沙箱创建基线快照提交、并行派生多条实验分支、对比文件差异、合并胜出分支并回滚失败变更。
lead: 当 AI Agent 需要并行尝试多种代码修复方案时，Bowl 支持对干净基线做在线快照提交，在毫秒级派生（fork）多条独立分支沙箱，从宿主机直接对比差异，并将胜出分支合并回 `main` 或一键回滚失败实验。
---

## 前置条件

- 已启动并正常运行 `bowld`（执行 `bowl health` 返回 `STATUS ok`）。
- 已准备好可用的 OCI 镜像引用（`IMAGE_REF`）。在 Linux 上使用 `--driver firecracker` 时，镜像的 rootfs 需要启动 `bowl-agent`；在 macOS 或无 KVM 宿主机上使用 `--driver mock` 时，任意已拉取镜像（如 `alpine:latest`）均可用于体验控制面与数据卷工作流。

> [!NOTE]
> 如果 `bowld` 以 `root` 身份运行并使用默认 `0600` Unix 套接字，在以下 `bowl` 命令前加上 `sudo`。

## 创建基线工作区并提交快照

1. 从镜像创建名为 `agent-main` 的沙箱。Bowl 会自动创建一个默认分支为 `main` 的 `rootfs` 数据卷：

   ```bash
   bowl sandbox create \
     --id agent-main \
     --image IMAGE_REF \
     --volume-name agent-workspace
   ```

   - `IMAGE_REF`：已拉取或可从镜像仓库拉取的 OCI 镜像引用。

   记下输出中的 `VOLUME_ID`（后续也可通过 `bowl sandbox inspect agent-main` 查询）。

2. 在沙箱内初始化项目配置文件：

   ```bash
   bowl sandbox exec agent-main -- sh -c \
     'mkdir -p /workspace && printf "timeout = 5\nretries = 1\n" > /workspace/config.ini'
   ```

3. 对 `main` 执行在线崩溃一致性快照提交，并等待提交缓存构建完成：

   ```bash
   bowl sandbox commit agent-main \
     -m "baseline workspace" \
     --wait
   ```

   传入 `--wait` 可确保该提交状态变为 `success`，满足后续派生的前置要求。

## 并行派生两条实验分支

从 `agent-main` 派生两条互不干扰的分支（`exp-a` 与 `exp-b`）。每次派生都会基于 `main` 的最新提交零拷贝启动一个独立沙箱：

```bash
bowl sandbox fork agent-main --branch exp-a --id agent-exp-a
bowl sandbox fork agent-main --branch exp-b --id agent-exp-b
```

确认三个沙箱分别运行在不同分支上：

```bash
bowl sandbox ls
```

输出示例如下：

```text
ID           STATUS   VOLUME_ID        BRANCH  VCPU  MEM_MIB  CREATED_AT
agent-main   running  vol_01j9example01  main    1     256      2026-12-23T06:40:00Z
agent-exp-a  running  vol_01j9example01  exp-a   1     256      2026-12-23T06:40:05Z
agent-exp-b  running  vol_01j9example01  exp-b   1     256      2026-12-23T06:40:06Z
```

## 执行竞争实验并分别提交

1. 在 `agent-exp-a` 中应用正确的配置更新并提交：

   ```bash
   bowl sandbox exec agent-exp-a -- sh -c \
     'printf "timeout = 15\nretries = 3\n" > /workspace/config.ini && printf "ok\n" > /workspace/tests.txt'
   bowl sandbox commit agent-exp-a \
     -m "increase timeout and retries" \
     --wait
   ```

2. 在 `agent-exp-b` 中模拟一次错误改动并提交：

   ```bash
   bowl sandbox exec agent-exp-b -- sh -c \
     'printf "timeout = -1\n" > /workspace/config.ini && rm -f /workspace/tests.txt'
   bowl sandbox commit agent-exp-b \
     -m "broken negative timeout" \
     --wait
   ```

## 从宿主机对比分支差异

无需再启动额外虚拟机，在宿主机上直接查看两条实验分支相对 `main` 的变更差异：

```bash
bowl volume diff VOLUME_ID main exp-a --subpath /workspace
bowl volume diff VOLUME_ID main exp-b --subpath /workspace
```

- `VOLUME_ID`：创建 `agent-main` 时返回的 `VOLUME_ID`。

你还可以用 `bowl volume fs cat` 直接读取任意已提交分支中的文件内容：

```bash
bowl volume fs cat VOLUME_ID /workspace/config.ini --ref exp-a
```

输出显示 `exp-a` 分支中的配置内容：

```text
timeout = 15
retries = 3
```

## 将胜出分支合并回 `main`

向 `main` 执行合并前，`main` 不能存在活跃的可写挂载，也不能有未提交的上层写入。

1. 删除运行中的沙箱（已提交的快照会持久保存在数据卷中）：

   ```bash
   bowl sandbox rm agent-exp-a
   bowl sandbox rm agent-exp-b
   bowl sandbox rm agent-main
   ```

2. 将 `exp-a` 合并到 `main` 并等待新提交缓存构建就绪：

   ```bash
   bowl volume merge VOLUME_ID \
     --target main \
     --source exp-a \
     --message "merge exp-a config fix" \
     --wait
   ```

   如果 `main` 在基线提交之后没有分叉，Bowl 会执行快进合并（传入 `--no-ff` 可强制生成合并提交）。若两条分支修改了同一文件，默认的 `--strategy fail` 会返回 HTTP `409` 并列出所有冲突路径；你可以使用 `--strategy ours` 或 `--strategy theirs` 自动裁决，或使用 `--subpath /workspace` 仅合并指定子目录。

3. 验证 `main` 的提交历史与合并后的文件内容：

   ```bash
   bowl volume log VOLUME_ID --ref main --limit 5
   bowl volume fs cat VOLUME_ID /workspace/config.ini --ref main
   ```

## 回滚或丢弃不需要的变更

针对未提交写入与已提交变更，Bowl 分别提供了两条回滚命令：

- **丢弃分支上的未提交写入**（例如沙箱在未提交状态下退出后残留的脏数据）：

  ```bash
  bowl volume branch discard VOLUME_ID main
  ```

- **将分支指针重置到历史提交或标签**：

  ```bash
  bowl volume branch reset VOLUME_ID main TARGET_COMMIT_ID
  ```

  - `TARGET_COMMIT_ID`：`bowl volume log VOLUME_ID --ref main` 返回的提交 ID（或标签名）。附加 `--prune` 可清理重置后不可达的提交。

## 清理淘汰分支

删除不再需要的实验分支。移除分支后，`bowld` 会自动调度 `reclaim_layer` 后台任务回收磁盘空间：

```bash
bowl volume branch rm VOLUME_ID exp-b
bowl volume branch rm VOLUME_ID exp-a
```

## 下一步

- 在[数据卷与版本控制](/zh/docs/features/volumes/)中学习完整的分支、标签与三路合并能力。
- 在[宿主机文件访问与挂载](/zh/docs/features/volume-files/)中了解如何在宿主机直接读写或 FUSE 挂载数据卷。
- 在[沙箱](/zh/docs/features/sandboxes/)中查看更多沙箱生命周期选项。
