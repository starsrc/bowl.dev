---
title: 沙箱
description: 在 Firecracker 或 mock 驱动下创建沙箱、执行命令、在线热提交、零拷贝派生分支以及管理沙箱生命周期。
lead: 沙箱是基于 rootfs 数据卷分支启动的隔离微虚拟机运行时，支持快速命令执行、崩溃一致性在线提交以及写时复制分支派生。
---

## 沙箱如何工作

每个沙箱将计算规格（`--vcpu` 与 `--mem`）绑定到一个 `rootfs` 数据卷分支：

- **Linux（`--driver firecracker`）**：`bowld` 通过 `vhost-user-blk` 将数据卷分支挂载为写时复制 `ext4` 磁盘，启动 Firecracker 微虚拟机（可选启用 Firecracker `jailer`），并通过 `virtio-vsock` 端口 `5200` 与沙箱内的 `bowl-agent` 通信。
- **macOS 或无 KVM 宿主机（`--driver mock`）**：当 `driver` 为 `auto` 时，`bowld` 自动回退至进程内模拟运行时，用于无 KVM 环境下的控制平面接口、数据卷提交和派生流程调试。

所有沙箱操作均位于 `bowl sandbox`（别名 `bowl sb`）子命令下。

> [!IMPORTANT]
> 真实 Firecracker 沙箱要求客户机 `rootfs` 在启动时拉起 `/usr/local/bin/bowl-agent`（例如通过 PID 1 初始化脚本挂载 `/proc`、`/sys` 和 `/dev`，启用 `lo` 网卡，再执行 `/usr/local/bin/bowl-agent`）。未包含 `bowl-agent` 的标准容器镜像可以在 `--driver mock` 模式下运行，但在 `--driver firecracker` 下会因等待 vsock 健康检查而超时。可参考 Bowl 仓库中的 `tests/benchmark/common/bowl-init.sh` 编写客户机初始化脚本。

## 创建沙箱

你可以直接从 OCI 镜像创建沙箱（自动生成新的 `rootfs` 数据卷），也可以挂载已有的 `rootfs` 数据卷。

### 基于 OCI 镜像创建

```bash
bowl sandbox create --id agent-1 \
  --image IMAGE_REF \
  --vcpu 2 \
  --mem 1024 \
  -e APP_ENV=staging
```

将 `IMAGE_REF` 替换为本地镜像目录中的镜像引用（或可匿名拉取的公开镜像引用）。

### 基于已有 rootfs 数据卷创建

```bash
bowl sandbox create --id agent-1 \
  --volume VOLUME_ID \
  --branch main \
  --vcpu 2 \
  --mem 1024
```

仅 `rootfs` 类型的数据卷可用于启动沙箱，传入 `data` 数据卷会因类型不匹配而报错。传入 `--ro` 可只读启动分支，多个只读沙箱可并发共享同一分支。

### 常用创建参数

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `--id` | 自动生成 | 自定义沙箱 ID。建议保持简短，确保 Linux Unix Socket 路径总长度小于 100 字节。 |
| `--vcpu` | `1` | 分配给微虚拟机的虚拟 CPU 核数。 |
| `--mem` | `256` | 沙箱内存大小（单位 MiB）。 |
| `--ro` | `false` | 以只读方式挂载根文件系统数据卷。 |
| `--egress-policy` | 默认拒绝 | 绑定的可复用出口策略 ID。参见 [出口管控与密钥注入](/zh/docs/features/egress/)。 |
| `--expose` | 无 | 要通过入口路由暴露的沙箱 TCP 端口（可重复指定，端口 `5200` 保留禁用）。参见 [入口路由](/zh/docs/features/ingress/)。 |
| `-e`、`--env` | 无 | 注入沙箱命令环境的 `KEY=VALUE` 环境变量（可重复指定）。 |

## 在沙箱内执行命令

使用 `bowl sandbox exec` 在运行中的沙箱内执行单条命令：

```bash
bowl sandbox exec agent-1 --workdir /workspace -- python3 test.py
```

关键参数与行为：

- `--workdir PATH`：指定沙箱内的工作目录。
- `-e KEY=VALUE`：为当前命令注入额外环境变量（可重复指定）。
- `--timeout DURATION`：命令超时时间（默认 `30s`）。超时时 `bowl` 返回退出码 `124`。
- `-i`、`--stdin`：向命令传递标准输入（标准输入非 TTY 时也会自动开启）。
- 沙箱内命令的退出码会直接作为 `bowl` 的进程退出码返回。

> [!NOTE]
> `bowl sandbox exec` 每次执行单条命令并缓冲标准输出与标准错误（单流上限约 `11.9 MiB`），暂不支持交互式 PTY 终端（`exec -it`）。

启用出口管控时，Bowl 会在 `exec` 环境中自动注入 `HTTP_PROXY`、`HTTPS_PROXY`、`http_proxy`、`https_proxy`、`NO_PROXY` 与 `no_proxy`；当绑定了出口密钥时，还会额外注入指向 `/run/bowl-egress-ca.pem` 的 `SSL_CERT_FILE`、`NODE_EXTRA_CA_CERTS` 与 `REQUESTS_CA_BUNDLE`。这些受保护的环境变量会覆盖用户自行传入的同名变量。

## 在线热提交运行中的沙箱

无需停止沙箱，即可对运行中的文件系统生成崩溃一致性快照提交：

```bash
bowl sandbox commit agent-1 -m "Installed dependencies" --wait
```

在 Firecracker 模式下执行在线提交时，`bowl-agent` 先通过 `FIFREEZE` 冻结根文件系统，`bowld` 瞬间对分支增量文件做写时复制快照，随后 `bowl-agent` 立即调用 `FITHAW` 解冻，让沙箱内的工作负载几乎无感继续运行，提交层缓存则在后台异步构建。

## 派生（fork）子沙箱到新分支

派生操作会在同一数据卷上创建新分支，并零拷贝启动一个独立的子沙箱：

```bash
bowl sandbox fork agent-1 --branch exp-a --id agent-exp-a
```

如需一步完成“先对 `agent-1` 在线提交，再派生子沙箱”，传入 `--commit`：

```bash
bowl sandbox fork agent-1 --branch exp-a --id agent-exp-a \
  --commit -m "Checkpoint before branch"
```

如果省略 `--commit`，源分支当前的头提交必须已处于 `success` 状态，否则返回 `409 commit_not_ready`。派生时还可为子沙箱单独覆盖 `--vcpu`、`--mem`、`--ro`、`--egress-policy`、`--expose`、`--ingress-*` 与 `-e`。

## 查看、列出与删除沙箱

列出当前运行中的沙箱（加上 `-a` 或 `--all` 可一并查看 PostgreSQL 中记录的已停止沙箱）：

```bash
bowl sandbox ls
bowl sandbox ls --all
```

查看指定沙箱的状态、关联数据卷与分支、计算资源、出口策略以及暴露端口：

```bash
bowl sandbox inspect agent-1
```

停止并移除沙箱：

```bash
bowl sandbox rm agent-1
```

> [!WARNING]
> 删除沙箱不会自动生成不可变提交。如需保留永久检查点，先执行 `bowl sandbox commit SANDBOX_ID --wait`，再删除沙箱。重启 `bowld` 同样会停止所有运行中的沙箱并清空内存中的入口路由。

## 下一步

- 管控沙箱对外访问并安全注入 API 密钥，参见 [出口管控与密钥注入](/zh/docs/features/egress/)。
- 将沙箱内的 HTTP 服务安全暴露给外部客户端，参见 [入口路由](/zh/docs/features/ingress/)。
- 跟随完整实战案例体验多分支回滚，参见 [为 AI Agent 工作区创建分支与回滚](/zh/docs/tutorials/agent-branching/)。
