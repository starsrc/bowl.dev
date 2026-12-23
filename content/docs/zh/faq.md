---
title: 常见问题（FAQ）
description: Bowl 安装、运行、存储与网络配置中的常见报错及排查解答。
lead: 查找安装、运行与排查 Bowl 过程中常见报错和运维问题的解答。
---

## 安装与平台支持

### 为什么执行 `bowl health` 会提示 `/tmp/bowl/bowld.sock` 权限不足？

`bowld` 创建的 Unix 域套接字权限为 `0600`，归属启动守护进程的用户。如果你通过 `sudo` 启动了 `bowld`，执行 `bowl` 时也需要使用同一用户：

```bash
sudo bowl health
```

另一种做法是将 `listen_addr` 绑定到 `127.0.0.1` 并放在带认证的反向代理之后，再通过 `bowl --host` 连接该代理。

### 可以在 macOS 或没有 `/dev/kvm` 的服务器上运行 Bowl 吗？

可以，使用 `--driver mock` 模式即可。`driver` 为默认值 `auto` 时，`bowld` 在非 Linux 系统或未配置 `firecracker.bin`、`firecracker.kernel_image` 的环境下会自动回退到 `mock` 驱动。

在 `mock` 模式下，你可以正常开发和测试镜像管理、版本化数据卷、`bowl volume fs`、`/v1/` HTTP API、出口策略与入口路由。真实 Firecracker microVM、TAP + eBPF 出口隔离以及 Linux 宿主机 FUSE 挂载（`bowl volume mount`）要求 64 位 Linux 且具备 `/dev/kvm`、`/dev/net/tun` 和 `/dev/fuse`。完整兼容矩阵参见 [系统要求与当前限制](/zh/docs/reference/requirements/)。

### 为什么 Bowl 要求 PostgreSQL 而不支持 SQLite 或 S3？

Bowl 使用 PostgreSQL 持久存储数据卷提交 DAG、分支、写时复制（CoW）层元数据、镜像目录、出口策略、加密密钥、审计日志以及事务型后台任务队列，同时将不可变内容对象和块增量保存在本地磁盘（`data_dir`）。当前版本未内置 SQLite 或远程 S3/OSS 对象存储后端。

## 沙箱与生命周期

### 执行 `bowl sandbox rm` 会丢失文件吗？

数据卷独立于沙箱生命周期存在，未提交的写入仍保留在分支的可写上层增量中，但 **`bowl sandbox rm` 不会自动创建提交**。需要在移除沙箱前保存永久不可变快照时，先执行 `bowl sandbox commit`：

```bash
bowl sandbox commit SANDBOX_ID -m "save checkpoint" --wait
bowl sandbox rm SANDBOX_ID
```

### 重启 `bowld` 时，运行中的沙箱和入口路由会怎样？

优雅退出期间，`bowld` 会在 `server.shutdown_timeout`（默认 `15s`）内停止所有运行中的沙箱；重新启动时，`bowld` 会将数据库中仍标记为 `running` 的记录统一修正为 `stopped`。

由于入口路由表保存在内存中，重启 `bowld` 会清空现有入口路由，直到你创建新的沙箱。数据卷、提交、分支、标签、镜像、出口策略、密钥、审计日志与任务历史均保存在 PostgreSQL 和 `data_dir` 中，不受重启影响。

### 为什么 `bowl sandbox create --volume` 报错提示数据卷类型不匹配？

只有 `rootfs` 类型的数据卷（使用 `--kind rootfs --image IMAGE_REF` 创建）可以作为沙箱根磁盘启动。`data` 类型的数据卷用于 `bowl volume fs` 和 `bowl volume mount` 通用文件存储，不能用于启动沙箱。

### 为什么 `bowl sandbox create` 报 Unix 套接字路径过长错误？

受 Linux `AF_UNIX` 套接字路径长度限制，Bowl 强制要求每个沙箱的 `blk.sock` 与 `vsock.sock` 路径长度小于 100 字节。缩短 `data_dir`、`sandbox.work_dir`、`firecracker.chroot_base_dir`（默认 `/run/bowl/j`）以及自定义 `--id` 即可避免该错误。

## 数据卷、提交与镜像

### 为什么 `bowl volume fs write`、`commit` 或 `merge` 返回 `mount_active`？

HTTP `409`（`mount_active`）表示目标分支当前存在活跃的读写挂载——可能是正在运行的沙箱，也可能是 Linux FUSE 挂载（`bowl volume mount`）。同一分支同一时间只允许一个读写持有者。

- 若被运行中的沙箱占用：使用 `bowl sandbox commit SANDBOX_ID` 在线提交，或先通过 `bowl sandbox rm SANDBOX_ID` 停止沙箱。
- 若被 FUSE 挂载占用：向 `bowl volume mount` 发送 `SIGINT` 或 `SIGTERM` 卸载，或用 `bowl volume mounts VOLUME_ID` 查看活跃租约。

### 为什么 `bowl sandbox fork` 返回 `commit_not_ready`？

创建提交后，后台 `build_layer_cache` 任务会异步构建压缩目录树和 ext4 元数据缓存（提交状态从 `processing` 变为 `success`）。在不传 `--commit` 的情况下执行 `fork`，要求源分支的头提交已经处于 `success` 状态。

你可以通过以下任一方式解决：

- 为 `bowl sandbox fork` 传入 `--commit`，让 Bowl 自动完成提交并等待就绪。
- 派生前在 `bowl sandbox commit` 上传入 `--wait`。
- 使用 `bowl volume wait VOLUME_ID COMMIT_ID` 等待已有提交构建完成。

### 遇到 `quota_exceeded` 错误如何处理？

当写入超出数据卷的 `max_bytes`（默认 `16 GiB`）或 `max_files`（`0` 表示不限制）配额时，Bowl 返回 HTTP `413`（`quota_exceeded`，POSIX `EDQUOT`）。使用 `bowl volume quota` 调高配额：

```bash
bowl volume quota VOLUME_ID --max-bytes 34359738368 --max-files 0
```

- `VOLUME_ID`：通过 `bowl volume ls` 查询到的数据卷 ID。

### 为什么无法从私有 OCI 镜像仓库拉取镜像？

OCI 镜像拉取当前仅支持匿名访问，尚未支持私有仓库的 Docker 凭据或令牌认证。如果在内网部署内部镜像，可将其镜像同步到内网无认证仓库（仅在受信任的本地网络中使用明文 HTTP 仓库时开启 `oci.insecure: true`）。

## 出口与入口网络

### 为什么 `bowld` 启动时报错 `egress-master-key is required`？

使用 `firecracker` 驱动且开启出口管控时，必须提供 `egress.master_key`（`BOWL_EGRESS_MASTER_KEY`），该值为 64 位十六进制字符串（32 字节），用于 AES-256-GCM 密钥加密。使用 `openssl rand -hex 32` 生成并写入 `bowl.yaml`；若不需要出口管控，传入 `--disable-egress`。

在 `mock` 模式下，`bowld` 会自动生成开发用主密钥并持久化到 `<data_dir>/egress.key`。

### 为什么 `bowl egress secret create` 拒绝占位符或提示缺少请求头？

为防止密钥意外泄露，Bowl 强制执行两条校验规则：

- `--placeholder` 长度不能少于 8 个字符。
- `--allowed-host` 与 `--header` 均为必填项，确保出口代理只在指定的目标主机与指定 HTTP 请求头中注入真实凭据。

### 为什么 `bowl sandbox create --expose 5200` 会失败？

端口 `5200`（以及任何自定义的 `agent_port`）保留给 `bowl-agent` 的内部 `virtio-vsock` 控制通道，不能通过入口路由对外暴露。将沙箱内业务服务监听在其它端口（例如 `8080`）即可。

## 下一步

- 在 [监控与日常运维](/zh/docs/operations/monitoring/) 中查看守护进程健康检查与后台任务排查方法。
- 前往 [社区与支持](/zh/docs/community/) 提问或提交故障报告。
