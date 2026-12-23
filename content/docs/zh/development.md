---
title: 从源码构建与参与贡献
description: 搭建本地 Go 开发环境、编译 Bowl 二进制文件、运行测试并了解如何通过 GitHub Issues 参与协作。
lead: 从源码编译 bowld、bowl 与 bowl-agent，在 PostgreSQL 上运行 Go 测试套件，并了解如何通过 GitHub Issues 与维护者协作和反馈。
---

## 前提条件

开始构建或测试前，在本地安装以下工具：

- **Go `1.26.5`**：与 `go.mod` 中声明的工具链版本保持一致。
- **PostgreSQL**：运行集成测试及本地 `bowld` 必需（例如本地 PostgreSQL 16 或 17 实例）。
- **`sqlc` `v1.31.1`**（可选）：仅在修改 `sqlc.yaml` 涵盖的 SQL 迁移或查询文件时需要。
- **`ast-grep`**（可选）：仓库的 `.githooks/pre-commit` 钩子依赖此工具。

## 克隆仓库并编译

1. 克隆源码仓库并进入项目目录：

   ```bash
   git clone https://github.com/starsrc/Bowl.git
   cd Bowl
   ```

2. 编译宿主机守护进程（`bowld`）和命令行客户端（`bowl`）：

   ```bash
   go build -o ./bin/bowld ./cmd/bowld
   go build -o ./bin/bowl ./cmd/bowl
   ```

   仓库已提交 `vendor/` 目录（`vendor/modules.txt`），离线环境下可追加 `-mod=vendor` 参数编译。

3. 可选：为 Firecracker 客体 rootfs 镜像交叉编译静态链接的 Linux `bowl-agent`：

   ```bash
   CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o ./bin/bowl-agent ./cmd/bowl-agent
   ```

   目标宿主机为 64 位 ARM（`aarch64`）Linux 时，将 `amd64` 替换为 `arm64`。

## 使用 mock 驱动进行本地开发

在 macOS 或没有 `/dev/kvm` 的 Linux 主机上，使用 `--driver mock` 连接本地 PostgreSQL 即可开发与调试数据卷、镜像、出口策略、入口路由及 `/v1/` API。

1. 启动 PostgreSQL 并设置 `BOWL_DATABASE_URL`：

   ```bash
   export BOWL_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/postgres?sslmode=disable"
   ```

2. 以 `mock` 模式启动 `bowld`：

   ```bash
   ./bin/bowld --data-dir ./data --driver mock
   ```

   在 `mock` 模式下，`bowld` 启动时会自动执行数据库迁移，并在 `./data/egress.key` 持久化开发用出口主密钥。

3. 在另一个终端中执行 `./bin/bowl health` 验证本地守护进程状态：

   ```bash
   ./bin/bowl health
   ```

## 运行测试与重新生成 SQL 代码

### Go 测试套件

设置 `BOWL_TEST_DATABASE_URL` 后，绝大多数集成测试都会连接 PostgreSQL 运行。导出连接串并执行全量测试：

```bash
export BOWL_TEST_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/postgres?sslmode=disable"
go test ./...
```

### 重新生成 `sqlc` 包

Bowl 在六个数据库模块（`layer`、`volume`、`oci`、`control/task`、`sandbox/egress` 和 `sandbox`）中使用 `sqlc`，统一配置在 `sqlc.yaml`。修改 `internal/**/metadata/sql/` 下的迁移或查询文件后，运行以下命令重新生成 Go 代码：

```bash
sqlc generate
```

## 代码仓库结构

| 路径 | 职责 |
| --- | --- |
| `cmd/bowld` | 守护进程入口、配置校验、驱动装配与可观测性管理服务 |
| `cmd/bowl` | Cobra CLI 命令、退出码映射与输出格式化 |
| `cmd/bowl-agent` | 客体 `virtio-vsock` RPC 服务与入口桥接 |
| `internal/config` | 统一的 `bowl.yaml`、环境变量与参数加载器 |
| `internal/objectstore` | 分片本地不可变对象存储 |
| `internal/layer` | 基于 PostgreSQL 的写时复制（CoW）POSIX 存储层 |
| `internal/oci` | 多架构 OCI 镜像拉取、目录管理与清理 |
| `internal/volume` | 数据卷、提交 DAG、分支、标签、差异、合并、配额、`ext4blk` 与挂载会话 |
| `internal/sandbox` | 沙箱生命周期、Firecracker/Jailer/mock 驱动、`vhostblk`、出口与入口 |
| `internal/control` | `/v1/` HTTP API 服务、后台任务调度器、DTO 与内部 Go 客户端 |
| `internal/mount` | 基于 `go-fuse/v2` 的 Linux FUSE 挂载运行时 |
| `internal/obs` | 结构化 `slog` 日志、W3C `traceparent`、Prometheus 指标与飞行记录器 |
| `tests/benchmark` | 可复现的裸金属性能基准测试套件 |

## 参与贡献

> [!IMPORTANT]
> Bowl 仅通过 [GitHub Issues](https://github.com/starsrc/Bowl/issues) 接受协作与贡献，不接受外部 Pull Request。

如果你希望参与协作或贡献想法，直接在 [GitHub Issues](https://github.com/starsrc/Bowl/issues) 提交 Issue：

- **反馈故障**：提供运行环境、最小复现命令、错误输出以及脱敏后的配置（见[提交故障报告](/zh/docs/community/)）。
- **提出需求或改进建议**：描述你要解决的问题、实际使用场景及设计思路；构思方案时保持克制，遵循 YAGNI 与 KISS 原则。
- **反馈文档或性能问题**：指出不够清晰的文档说明、过时参数或你的裸金属压测结果。

在本地复现问题或调试源码时，可以参考仓库的开发约定：

- **启用仓库预提交钩子**：仓库自带 `.githooks/pre-commit`，借助 `ast-grep`（`.githooks/nocomments.yml`）检查 `.go` 文件中不含注释：

  ```bash
  git config core.hooksPath .githooks
  ```

- **本地测试验证**：运行 `go test ./...`（修改 SQL 后同步运行 `sqlc generate`），确认当前测试套件表现。

## 下一步

- 在 [社区与支持](/zh/docs/community/) 中加入讨论或提交故障报告。
- 在 [版本更新](/zh/docs/release-notes/) 中查阅近期工程里程碑。
