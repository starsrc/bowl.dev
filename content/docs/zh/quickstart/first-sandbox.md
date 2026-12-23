---
title: 运行第一个沙箱
description: 启动 bowld、拉取 OCI 镜像、创建沙箱并执行命令、在线快照提交、派生并行分支，以及在宿主机上查看数据卷文件。
lead: 用 5 分钟走完一套完整的 Bowl 核心流程：启动守护进程、创建并操作沙箱、在线提交快照、派生并行分支，并在宿主机上直接查看持久化数据卷。
---

## 前置条件

- 已在 Linux 上安装 Bowl，或从源码构建并准备好 mock 模式。参见 [安装 Bowl](/zh/docs/quickstart/)。
- PostgreSQL 已运行，并在 `/etc/bowl/bowl.yaml` 或 `BOWL_DATABASE_URL` 中正确配置。

> [!IMPORTANT]
> 在 Linux 下启用 `--driver firecracker` 时，`bowl sandbox create` 会等待沙箱内的 `bowl-agent` 在 `virtio-vsock` 端口 `5200` 上响应健康检查。标准容器镜像（如 `alpine:latest`）默认不含 `bowl-agent` 或 PID 1 启动脚本，因此它们可在 `--driver mock` 模式下直接运行；在真实 Firecracker 微虚拟机中，需使用配置了启动 `/usr/local/bin/bowl-agent` 的根文件系统镜像或数据卷。详见 [沙箱](/zh/docs/features/sandboxes/)。

## 启动守护进程并检查健康状态

1. 在第一个终端启动 `bowld`。当 `/etc/bowl/bowl.yaml` 存在时，`bowld` 会自动加载该配置：

```bash
sudo bowld
```

如果在本地使用源码构建的 mock 模式，直接运行 `./bin/bowld --data-dir ./data --driver mock`（无需 `sudo`），后续命令也去掉 `sudo`。

2. 在第二个终端确认控制平面和 PostgreSQL 连接正常：

```bash
sudo bowl health
```

## 拉取基础镜像

将 `alpine:latest`（或你准备好的内置 `bowl-agent` 的 Firecracker 镜像）拉取到本地镜像目录：

```bash
sudo bowl image pull alpine:latest
```

查看本地镜像列表，确认拉取成功：

```bash
sudo bowl image ls
```

## 创建沙箱并执行命令

创建名为 `demo` 的沙箱。传入 `--image` 后，Bowl 会自动基于该镜像在 `main` 分支上创建一个持久化的 `rootfs` 数据卷并启动沙箱：

```bash
sudo bowl sandbox create --id demo --image alpine:latest
```

在运行中的沙箱内执行命令：

```bash
sudo bowl sandbox exec demo -- uname -a
```

`bowl sandbox exec` 会直接返回沙箱内命令的标准输出、标准错误和退出码。

## 在线提交快照并派生新分支

1. 在不中断 `demo` 运行的前提下，创建一条不可变的在线快照提交。传入 `--wait` 等待后台层缓存构建完成：

```bash
sudo bowl sandbox commit demo -m "initial change" --wait
```

2. 从 `demo` 派生（fork）第二个沙箱 `demo-exp` 到新分支 `exp`。由于基准提交的缓存已就绪，`demo-exp` 会以写时复制方式共享完全一致的文件系统状态，同时 `demo` 保持独立运行：

```bash
sudo bowl sandbox fork demo --branch exp --id demo-exp
```

3. 查看活跃沙箱列表，确认 `demo` 与 `demo-exp` 均在运行：

```bash
sudo bowl sandbox ls
```

## 在宿主机上直接查看数据卷文件

数据卷独立于沙箱存在，无需进入虚拟机即可在宿主机上查看或编辑其中的文件。

1. 列出数据卷，记下为 `demo` 自动创建的数据卷 ID：

```bash
sudo bowl volume ls
```

2. 直接在宿主机上查看 `main` 分支的目录内容：

```bash
sudo bowl volume fs ls VOLUME_ID /etc --ref main
```

将 `VOLUME_ID` 替换为 `bowl volume ls` 输出的数据卷 ID。

在具备 FUSE（`/dev/fuse` 和 `fusermount3`）的 Linux 宿主机上，还可以使用 `bowl volume mount` 将分支挂载到本地目录。参见 [宿主机文件访问与挂载](/zh/docs/features/volume-files/)。

## 清理沙箱

测试完成后移除两个沙箱：

```bash
sudo bowl sandbox rm demo-exp
sudo bowl sandbox rm demo
```

> [!WARNING]
> 删除沙箱不会自动提交未保存的文件改动。如需将最新改动固化为不可变检查点，先执行 `bowl sandbox commit SANDBOX_ID --wait`，再执行 `bowl sandbox rm`。

删除沙箱后，对应的数据卷以及 `main`、`exp` 分支依然保留在 Bowl 中。如需一并清理数据卷，运行 `sudo bowl volume rm VOLUME_ID`。

## 下一步

- 学习如何管理分支、标签、差异比对与三方合并，参见 [数据卷与版本控制](/zh/docs/features/volumes/)。
- 了解如何限制沙箱出口流量并在代理侧注入 API 密钥，参见 [出口管控与密钥注入](/zh/docs/features/egress/)。
- 跟随完整实战案例体验多分支回滚，参见 [为 AI Agent 工作区创建分支与回滚](/zh/docs/tutorials/agent-branching/)。
