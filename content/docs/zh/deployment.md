---
title: 生产环境部署
description: 在单节点 Linux 宿主机上部署 Bowl，涵盖 PostgreSQL、本地高速存储、Firecracker Jailer、systemd 服务与 TLS 反向代理配置。
lead: Bowl 以单机守护进程（`bowld`）形态运行，搭配 PostgreSQL 与本地 SSD 或 NVMe 存储。本文介绍宿主机存储规划、配置优先级、Firecracker Jailer 加固、进程托管以及网络暴露方案。
---

## 架构与部署边界

生产环境的 Bowl 节点由三个核心组件组成：

- **宿主机上的 `bowld`**：提供 `/v1/` 控制面 API、后台任务调度器、Firecracker microVM 管理器、TAP 与 eBPF 出口隔离器以及可选的入口反向代理。
- **PostgreSQL**：存储数据卷元数据、提交 DAG、分支、标签、OCI 镜像目录、沙箱记录、出口策略、加密密钥、审计日志及后台任务队列。`bowld` 启动时会自动执行数据库迁移。
- **本地存储（`data_dir`）**：保存不可变对象数据块、ext4 基础镜像缓存、分支写时复制（CoW）增量文件以及单沙箱运行时套接字。

> [!NOTE]
> Bowl 当前为基于 PostgreSQL 与本地磁盘的单节点控制面，不内置多节点集群调度、SQLite 元数据引擎或 S3/OSS 远端对象存储后端。

## 宿主机前置条件

部署生产节点前，对照[系统要求与当前限制](/zh/docs/reference/requirements/)核对宿主机环境：

- 64 位 Linux（`x86_64` 或 `aarch64`），内核版本 `4.14` 及以上（推荐 `5.10` 及以上）
- 硬件虚拟化（`/dev/kvm`）、TUN/TAP（`/dev/net/tun`）、FUSE（`/dev/fuse` 与 `fusermount3`）及内核 eBPF 支持
- Firecracker（已验证 `v1.11.0`）、Firecracker `jailer` 及未压缩的 Linux 客户机内核（`vmlinux`）
- PostgreSQL（本地部署或外部托管实例）
- 能够在客户机启动 `/usr/local/bin/bowl-agent` 的 rootfs 镜像（作为 PID 1 或由 init 脚本拉起）

## 隔离存储路径

为获得稳定的 I/O 延迟并简化备份流程，将 PostgreSQL 数据目录（`PGDATA`）与 Bowl 的 `data_dir` 放在不同磁盘上，避免 PostgreSQL 预写日志（WAL）刷盘与沙箱块存储 I/O 争抢带宽。

`bowld` 在 `data_dir`（例如 `/var/lib/bowl/data`）下按以下目录组织文件：

| 路径 | 内容 | 持久性 |
| --- | --- | --- |
| `<data_dir>/objects/` | 分片存储的不可变对象文件 | 持久化（需随 PostgreSQL 一同备份） |
| `<data_dir>/blocks/`（或 `volume.block_data_dir`） | ext4 基础镜像缓存（`image-cache/`）与分支 CoW 增量文件（`branch-deltas/`） | 持久化（`branch-deltas/` 必须保留；`image-cache/` 可从对象重建） |
| `<data_dir>/sandboxes/<sandbox-id>/`（或 `sandbox.work_dir`） | 单沙箱运行时文件与套接字（权限 `0700`） | 临时运行时状态 |
| `/tmp/bowl/bowld.sock`（默认 `unix_socket`） | 控制面 Unix 套接字（权限 `0600`） | 临时运行时套接字 |

> [!IMPORTANT]
> Linux 对 Unix 域套接字路径长度限制严格，Bowl 要求 `blk.sock` 与 `vsock.sock` 的完整路径小于 100 字节。保持 `data_dir`、`sandbox.work_dir`、`firecracker.chroot_base_dir`（默认 `/run/bowl/j`）以及自定义沙箱 ID 尽量简短。

## 配置 `bowl.yaml`

`bowld` 与 `bowl` 命令行工具共用同一份 YAML 配置文件，配置优先级从高到低为：

1. 命令行参数
2. `BOWL_*` 环境变量
3. YAML 配置文件（`--config` 或 `BOWL_CONFIG`）
4. 内置默认值

未指定 `--config` 或 `BOWL_CONFIG` 时，Bowl 按顺序查找以下路径：

1. `./bowl.yaml`
2. `$HOME/.config/bowl/bowl.yaml`
3. `/etc/bowl/bowl.yaml`

`bowld` 启动时会拒绝未知的 YAML 配置键。传入 `--config ""` 可禁用 `bowld` 的默认配置文件查找。

### 生成生产配置文件

为 Firecracker Jailer 创建专用的非 root 系统用户和用户组（例如 UID `10001`、GID `10001`），生成 32 字节十六进制出口主密钥，并编写 `/etc/bowl/bowl.yaml`：

```bash
sudo groupadd --system --gid 10001 bowl-jail
sudo useradd --system --uid 10001 --gid 10001 \
  --home-dir /nonexistent --shell /usr/sbin/nologin bowl-jail
openssl rand -hex 32
```

将生成的 64 位十六进制字符串填入 `/etc/bowl/bowl.yaml` 的 `egress.master_key`：

```yaml
data_dir: "/var/lib/bowl/data"
unix_socket: "/tmp/bowl/bowld.sock"
listen_addr: ""
driver: "firecracker"

database:
  url: "postgres://bowl:DB_PASSWORD@127.0.0.1:5432/bowl?sslmode=require"

volume:
  block_data_dir: "/var/lib/bowl/data/blocks"
  block_direct_io: false
  max_cached_images: 16
  default_max_bytes: 17179869184

firecracker:
  bin: "/usr/local/bin/firecracker"
  jailer_bin: "/usr/local/bin/jailer"
  kernel_image: "/var/lib/bowl/vmlinux"
  chroot_base_dir: "/run/bowl/j"
  jailer_uid: 10001
  jailer_gid: 10001
  require_jailer: true
  cgroup_version: "2"
  cgroup_cpu_quota: "200000 100000"
  cgroup_memory_max: "4294967296"
  cgroup_pids_max: 512

egress:
  disabled: false
  master_key: "EGRESS_MASTER_KEY_HEX"
  tap_cidr: "10.200.0.0/16"
  tap_prefix: "btap"

ingress:
  addr: ":443"
  sandbox_domain: "sandboxes.example.com"
  tls_cert: "/etc/bowl/certs/wildcard.pem"
  tls_key: "/etc/bowl/certs/wildcard.key"
  allow_insecure: false

logging:
  level: "info"
  format: "json"

observability:
  admin_addr: "127.0.0.1:9090"
```

- `DB_PASSWORD`：PostgreSQL `bowl` 角色的密码。
- `EGRESS_MASTER_KEY_HEX`：由 `openssl rand -hex 32` 生成的 64 位十六进制密钥。

`/etc/bowl/bowl.yaml` 同时包含 PostgreSQL 凭据与 `egress.master_key`，创建后立即收紧文件权限：

```bash
sudo chmod 0600 /etc/bowl/bowl.yaml
sudo chown root:root /etc/bowl/bowl.yaml
```

完整的配置键说明见[配置文件参考](/zh/docs/reference/configuration/)。

## 使用 `systemd` 托管 `bowld`

Bowl 仓库目前未随附预编译包、Docker 镜像或内置 `systemd` 单元文件。在 Linux 生产环境中，需由运维人员自行创建并维护 `systemd` 服务。

启用 `--driver firecracker` 与出口隔离时，`bowld` 需要以 `root` 身份运行，以创建 TAP 网卡、挂载 eBPF TC 程序、修改 `/proc/sys/net/ipv{4,6}/conf/<tap>/*` 并调用 Firecracker `jailer`（随后 `jailer` 会在 chroot 与 cgroup 内降权为非 root 的 `jailer_uid` 与 `jailer_gid`）。

参考以下运维示例创建 `/etc/systemd/system/bowld.service`：

```ini
[Unit]
Description=Bowl sandbox and durable volume daemon
After=network-online.target postgresql.service
Wants=network-online.target

[Service]
Type=simple
ExecStart=/usr/local/bin/bowld --config /etc/bowl/bowl.yaml
Restart=on-failure
RestartSec=5s
TimeoutStopSec=30s
LimitNOFILE=1048576

[Install]
WantedBy=multi-user.target
```

加载配置、启动服务并检查健康状态：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now bowld
sudo bowl health
```

`bowld` 创建的 `/tmp/bowl/bowld.sock` 权限为 `0600` 且归属于启动守护进程的账户（`root`），因此在宿主机本地执行 `bowl` 命令时需使用 `sudo` 或同一账户。

## 安全暴露控制面

`/v1/` 控制面 API **没有内置鉴权，也不内置 TLS**。

- **本地运维（推荐默认方案）**：保持 `listen_addr: ""` 为空，仅通过本地 `0600` Unix 套接字（`/tmp/bowl/bowld.sock`）调用控制面。
- **远程调用控制面**：将 `listen_addr` 绑定到回环地址（`"127.0.0.1:8080"`）或私有管理网卡，并在前端部署具备鉴权与 TLS 能力的反向代理（如 Nginx、Caddy 或 Envoy）。

> [!CAUTION]
> 切勿在不可信网络或公网上将 `listen_addr` 绑定到 `0.0.0.0`。任何能访问 `/v1/` 的调用方都可以创建沙箱、读取数据卷并修改出口策略。

### `/v1/` Nginx 反向代理示例

远程编排服务需要通过 HTTPS 访问控制面时，可在 Nginx 层终止 TLS 并强制启用客户端证书（mTLS）或令牌鉴权，再转发至 `127.0.0.1:8080`：

```nginx
server {
    listen 443 ssl;
    server_name bowl-api.internal.example.com;

    ssl_certificate        /etc/nginx/certs/api.pem;
    ssl_certificate_key    /etc/nginx/certs/api.key;
    ssl_client_certificate /etc/nginx/certs/client-ca.pem;
    ssl_verify_client on;

    client_max_body_size 32m;

    location /v1/ {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_read_timeout 300s;
    }
}
```

## 暴露子域名入口

通过 `https://PORT-SANDBOX_ID.SANDBOX_DOMAIN` 对外提供沙箱 Web 服务前，完成以下三步：

1. 为 `*.SANDBOX_DOMAIN` 配置泛域名 DNS `A` 或 `AAAA` 记录，指向 Bowl 宿主机。
2. 签发覆盖 `*.SANDBOX_DOMAIN` 的泛域名 TLS 证书，并配置 `ingress.tls_cert` 与 `ingress.tls_key`。
3. 在宿主机防火墙放行 TCP `443` 端口（或自定义的 `ingress.addr` 端口）。

如果前端接入四层 TCP 负载均衡器，保持 TLS 透传，使 `bowld` 能够继续校验 TLS SNI 与 HTTP `Host` 请求头是否一致。

## 验证部署状态

启动 `bowld` 后，按顺序执行以下检查：

1. 核对守护进程、数据库、出口与入口状态：

   ```bash
   sudo bowl health
   ```

2. 若启用了本地 Prometheus 管理端口，确认指标接口可正常访问：

   ```bash
   curl -fsS http://127.0.0.1:9090/metrics | head -n 20
   ```

3. 拉取 OCI 镜像并确认后台任务队列运行正常：

   ```bash
   sudo bowl image pull alpine:latest
   sudo bowl task ls
   ```

## 下一步

- 前往[性能调优](/zh/docs/operations/tuning/)优化块存储队列、缓存与任务并发参数。
- 查看[监控与日常运维](/zh/docs/operations/monitoring/)配置指标采集、备份与版本升级流程。
- 阅读[安全与加固](/zh/docs/security/)落实纵深防御检查清单。
