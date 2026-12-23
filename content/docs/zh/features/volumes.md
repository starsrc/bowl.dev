---
title: 数据卷与版本控制
description: 创建持久化 data 与 rootfs 数据卷、配置存储配额，并在 Bowl 中管理分支、提交、标签、差异比对与三方合并。
lead: 数据卷是内置类 Git 版本控制能力的持久化 POSIX 文件系统，支持分支、不可变提交、标签、差异比对、三方合并与实时配额，全部操作位于 bowl volume 子命令下。
---

## 数据卷类型与配额

Bowl 支持两种数据卷类型（`--kind`）：

| 类型 | 初始内容 | 主要用途 |
| --- | --- | --- |
| `data` | 空 POSIX 文件系统 | 通用持久化存储，通过 `bowl volume fs` 或 Linux FUSE `bowl volume mount` 访问，不能用于启动沙箱。 |
| `rootfs` | 从 OCI 镜像（`--image`）初始化 | 可启动沙箱的根文件系统（按需合成 `ext4` 块设备），同时支持 `bowl volume fs` 与 `bowl volume mount`。 |

每个数据卷都会实时校验容量与文件数配额：

- **`max_bytes`**：默认 `16 GiB`（`17179869184` 字节），可通过 `bowl.yaml` 中的 `volume.default_max_bytes` 全局调整，或在创建时用 `--max-bytes` 单独指定。
- **`max_files`**：默认 `0`（不限文件数），可通过 `--max-files` 单独限制。

写入超出任一配额时，操作会失败并返回 HTTP `413`（`quota_exceeded`，对应 POSIX `EDQUOT`）。

## 创建与管理数据卷

创建一个空的 `data` 数据卷：

```bash
bowl volume create --name workspace --kind data --max-bytes 4294967296
```

基于 OCI 镜像创建 `rootfs` 数据卷，并等待初始提交缓存构建完成：

```bash
bowl volume create --name app-root --kind rootfs \
  --image ubuntu:24.04 --pull-policy if_not_present --wait
```

创建时还支持 `--id`、`--branch`（默认 `main`）、`--platform`、`-m`/`--message`、`--author` 与 `--max-files`。`--pull-policy` 可选 `if_not_present`（默认）、`always` 或 `never`。

列出、查看详情、修改配额及删除数据卷：

```bash
bowl volume ls
bowl volume inspect VOLUME_ID
bowl volume quota VOLUME_ID --max-bytes 34359738368 --max-files 100000
bowl volume rm VOLUME_ID
```

将 `VOLUME_ID` 替换为 `bowl volume ls` 返回的数据卷 ID。

## 管理分支

每个数据卷默认包含 `main` 分支。每条分支均由基准提交（base）与持久化的可写上层（upper 层）组成，用于承接尚未提交的写入。

基于 `main`（或任意分支、标签、提交 ID）创建新分支：

```bash
bowl volume branch create VOLUME_ID experiment main
```

列出并查看分支详情：

```bash
bowl volume branch ls VOLUME_ID
bowl volume branch inspect VOLUME_ID experiment
```

丢弃分支上尚未提交的可写上层改动（不移动分支提交指针）：

```bash
bowl volume branch discard VOLUME_ID experiment
```

将分支指针重置到指定的历史提交或引用（重置操作会替换该分支的可写上层；传入 `--prune` 可一并清理重置后变为不可达的提交）：

```bash
bowl volume branch reset VOLUME_ID experiment TARGET_REF --prune
```

删除不再需要的分支：

```bash
bowl volume branch rm VOLUME_ID experiment
```

> [!NOTE]
> `bowl volume branch` 支持短别名 `bowl volume br`。

## 提交变更与查看历史

通过 `bowl volume fs write/rm` 或 Linux FUSE 挂载修改文件后，改动保存在分支的可写上层中，执行提交后才会固化为不可变快照：

```bash
bowl volume commit VOLUME_ID --branch main \
  -m "Add configuration files" --author "dev" --wait
```

常用可选参数：

- `--expected-parent COMMIT_ID`：乐观锁校验，若分支头已被并发推进，则返回冲突错误（`409`）。
- `--wait`：等待后台异步 `build_layer_cache` 任务执行完毕，直到提交状态变为 `success`。

> [!IMPORTANT]
> 当目标分支存在活跃的读写挂载（运行中的沙箱或读写模式的 `bowl volume mount`）时，无法执行 `bowl volume commit`。对于运行中的沙箱，改用 `bowl sandbox commit SANDBOX_ID`；对于 FUSE 挂载，先卸载再提交。

### 等待或重试提交缓存

如果提交时未传入 `--wait`，事后可显式等待指定提交的缓存就绪：

```bash
bowl volume wait VOLUME_ID COMMIT_ID
```

若某个提交的缓存构建进入 `failed` 状态，先用 `bowl task ls` 排查任务日志，再重试缓存构建：

```bash
bowl volume retry-cache VOLUME_ID COMMIT_ID --reset-attempts
```

### 查看历史与解析引用

从指定分支、标签或提交 ID 开始查看提交历史：

```bash
bowl volume log VOLUME_ID --ref main --limit 20
```

将任意引用（分支名、标签名或提交 ID）解析为确切的提交 ID：

```bash
bowl volume resolve VOLUME_ID main
```

## 管理标签

标签是指向特定提交的命名不可变指针，适合在 AI Agent 执行任务前标记已验证的干净基线：

```bash
bowl volume tag create VOLUME_ID v1-baseline main -m "Clean test baseline"
bowl volume tag ls VOLUME_ID
bowl volume tag inspect VOLUME_ID v1-baseline
bowl volume tag rm VOLUME_ID v1-baseline
```

## 差异比对与分支合并

### 比对两个引用的差异

查看任意两个分支、标签或提交之间新增、修改与删除的条目：

```bash
bowl volume diff VOLUME_ID main experiment
```

传入 `--subpath` 可将差异比对范围限定在指定子目录内：

```bash
bowl volume diff VOLUME_ID main experiment --subpath /workspace
```

### 三方合并

将源引用的变更三方合并到目标分支：

```bash
bowl volume merge VOLUME_ID --target main --source experiment \
  -m "Merge passing experiment" --wait
```

常用合并选项：

| 参数 | 可选值 | 行为说明 |
| --- | --- | --- |
| `--strategy` | `fail`（默认）、`ours`、`theirs` | 冲突处理策略。`fail` 会在遇到冲突时返回 HTTP `409` 以及结构化的冲突路径和原因列表。 |
| `--subpath` | POSIX 路径 | 仅合并指定子目录下的变更。 |
| `--no-ff` | 布尔值 | 即使满足快进（fast-forward）条件，也强制生成合并提交。 |
| `--wait` | 布尔值 | 等待合并提交的层缓存构建完成（`success`）。 |

合并前，确保目标分支没有活跃的读写挂载，且不存在未提交的可写上层改动（先提交或丢弃）。

## 下一步

- 直接在宿主机上编辑或挂载数据卷分支，参见 [宿主机文件访问与挂载](/zh/docs/features/volume-files/)。
- 基于 `rootfs` 数据卷启动微虚拟机，参见 [沙箱](/zh/docs/features/sandboxes/)。
- 跟随完整实战案例体验分支与合并，参见 [为 AI Agent 工作区创建分支与回滚](/zh/docs/tutorials/agent-branching/)。
