---
title: 安全与加固
description: 使用 Firecracker Jailer、控制面访问隔离、出口主密钥保护、默认拒绝网络策略与 TLS 入口在生产环境加固 Bowl。
lead: Bowl 结合硬件虚拟化、Firecracker Jailer 沙箱化、eBPF 出口过滤、代理侧密钥注入与子域名隔离入口，为不可信代码构建多层防御。按本指南逐层加固生产环境。
---

## 隔离架构

Bowl 在不可信的客户机负载与宿主机基础设施之间建立了六道安全边界：

1. **硬件虚拟化隔离**：每个沙箱运行在独立的 Firecracker KVM microVM 中，拥有专属 Linux 内核，从根源消除容器共享内核逃逸风险。
2. **Firecracker Jailer 进程受限**：将每个 microVM 进程关入 chroot 目录，降权为非 root UID 与 GID，并施加 cgroup CPU、内存与 PID 限额。
3. **仅限宿主机的 vsock 代理通道**：沙箱内的 `bowl-agent` 仅接受来自宿主机上下文 ID（CID）`2` 的 vsock 控制连接。客户机端口 `5200` 为系统保留端口，禁止对外暴露。
4. **内核层出口边界**：在 Linux 上，每个沙箱分配独立的 `/30` TAP 网卡，禁用 IPv6 与 IPv4 转发，并在入口挂载 eBPF TC 防护程序，丢弃除 ARP 及该沙箱指定 MAC/IP 发往宿主机专属代理端口的 IPv4 TCP 流量之外的全部数据包。
5. **七层出口策略与密钥保险库**：所有出站请求均经过单沙箱 HTTP/HTTPS CONNECT 代理，执行默认拒绝策略、SSRF 与 DNS 重绑定防护、AES-256-GCM 密钥加密存储及代理侧请求头注入。
6. **子域名隔离入口**：每个暴露端口映射到独立子域名 `PORT-SANDBOX_ID.SANDBOX_DOMAIN`，原生隔离浏览器源，默认启用 HMAC-SHA256 私有鉴权、TLS 1.2+ 与严格 SNI 校验。

## 强制启用 Firecracker Jailer

默认情况下，`bowld` 可以不经过 Jailer 直接拉起 `firecracker`。在生产环境中应强制启用 Firecracker Jailer，防止被攻破的 VMM 进程以 `root` 身份运行或访问宿主机文件系统。

在 `/etc/bowl/bowl.yaml` 中配置以下选项：

```yaml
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
```

- 将 `firecracker.require_jailer` 设为 `true`，确保未正确配置 Jailer 时 `bowld` 拒绝启动任何沙箱。
- 指定专用的非 root `jailer_uid`（`> 0`）和 `jailer_gid`（`> 0`）。Bowl 会将沙箱套接字权限限制为 `0660`，属组设为 `jailer_gid`。
- 保持 `firecracker.chroot_base_dir` 路径简短（如 `/run/bowl/j`），确保 `blk.sock` 与 `vsock.sock` 路径长度低于 Linux 100 字节上限。
- 配置 cgroup v2 的 CPU、内存与 PID 限额，遏制 fork 炸弹与内存耗尽攻击。

## 保护控制面与管理端口

`/v1/` 控制面 API 与 `observability.admin_addr` 管理服务均**不包含内置鉴权或内置 TLS**。

### 控制面（`/v1/`）

- **优先使用本地 Unix 套接字**：保持 `listen_addr: ""` 为空。`bowld` 会以 `0600` 权限创建 `/tmp/bowl/bowld.sock`，仅归属于启动 `bowld` 的操作系统账户。
- **为远程 TCP 访问增加鉴权层**：若远程服务需要调用 `/v1/`，将 `listen_addr` 绑定到 `127.0.0.1:8080`（或私有管理网口），并在前端反向代理层终止 TLS 并启用 mTLS 或强令牌鉴权。Nginx 配置示例见[生产环境部署](/zh/docs/deployment/)。

### 可观测管理端口

- 始终将 `observability.admin_addr` 严格绑定到本机回环地址（`"127.0.0.1:9090"`）或 `0600` Unix 套接字（`"unix:///run/bowl/admin.sock"`）。
- 切勿将 `/debug/pprof/` 或 `/debug/flight-recorder` 暴露给外部网络。

> [!CAUTION]
> 切勿在不可信网络上将 `listen_addr` 或 `observability.admin_addr` 绑定到 `0.0.0.0`。未经鉴权的 `/v1/` 访问权限等同于对沙箱、数据卷和出口策略的完全控制权。

## 保护 `bowl.yaml` 与 `egress.master_key`

`/etc/bowl/bowl.yaml` 保存着高敏感凭据，包括 PostgreSQL 连接串（`database.url`）与 32 字节（64 位十六进制）的 `egress.master_key`。

- 将文件权限收紧为 `0600`（属主 `root:root`），或仅向专用运维组开放 `0640`。切勿允许其他用户读取 `bowl.yaml`。
- 使用 `firecracker` 驱动且启用出口功能（`egress.disabled: false`）时，必须配置 `egress.master_key`；缺失或格式错误时 `bowld` 会拒绝启动。
- `bowld` 使用 `egress.master_key` 以 AES-256-GCM 加密存入 PostgreSQL 的每个出口密钥，并将 `secret_id` 作为附加认证数据（AAD）绑定到密文。API 与 CLI 永远不会返回明文密钥值。
- 对 `egress.master_key` 做加密离线备份。主密钥一旦丢失，现有密文密钥无法恢复。

## 加固出站出口与密钥注入

启用出口隔离后，未显式绑定宽松策略的沙箱默认执行拒绝策略。在生产环境保持以下防线：

- **保持 `allow_private_ips: false`（默认）**：封锁 RFC1918 私网段、回环地址、链路本地及云元数据地址（`169.254.0.0/16`）、CGNAT（`100.64.0.0/10`）、组播地址以及 IPv6 私有/ULA/链路本地/映射网段。Bowl 的 `SafeDialer` 会在解析域名后逐一校验所有目标 IP 再发起连接，防范 DNS 重绑定攻击。
- **仅放行必要域名与端口**：不指定 `--allowed-port` 时，Bowl 默认仅放行 `80`（HTTP）与 `443`（HTTPS CONNECT）端口；也可配置最小化的端口允许列表。拒绝规则优先级始终高于允许规则。
- **在代理侧注入密钥，避免进入沙箱环境变量**：使用 `bowl egress secret create --value-stdin` 录入 API 密钥，并将其严格限定在最小化的 `allowed_hosts` 与 `header_names` 范围内。绑定密钥后，Bowl 会为该沙箱生成临时专属 CA（`/run/bowl-egress-ca.pem`），仅在目标主机与请求头全部匹配时替换占位符。如果沙箱代码向未授权主机发送占位符，Bowl 会检测到泄漏企图并拦截记录。
- **了解出口隧道上限**：七层代理内置单沙箱并发隧道数上限（`128`）、空闲超时（`5m`）与最大隧道存活时间（`1h`），并将脱敏后的请求记录写入 PostgreSQL，可通过 `bowl egress audit` 审计追溯。

完整的出口策略与密钥操作说明见[出口管控与密钥注入](/zh/docs/features/egress/)。

## 加固入口路由

启用子域名入口（`ingress.addr` 与 `ingress.sandbox_domain`）时，落实以下措施：

- **强制启用 TLS**：生产环境切勿设置 `ingress.allow_insecure: true`。提供覆盖 `*.SANDBOX_DOMAIN` 的有效泛域名 TLS 证书（`ingress.tls_cert` 与 `ingress.tls_key`），强制使用 TLS 1.2 及以上版本。
- **保留 SNI 校验**：除非前端代理具备同等的 SNI 与 `Host` 匹配校验，否则不要在 `bowld` 之前终结 TLS；`bowld` 原生对不匹配请求返回 `421 Misdirected Request`。
- **保持沙箱默认私有**：除非暴露的服务本身面向公开且自带鉴权，否则不要启用 `--ingress-public`。私有沙箱要求携带 `X-Bowl-Ingress-Token` 或通过单次消费的 `/_bowl/auth` 端点换取 `HttpOnly; Secure; SameSite=Lax` 属性的 `__Host-bowl_ingress` Cookie；`bowld` 转发前会剥离凭据，并对 Cookie 鉴权的 WebSocket 升级请求强制校验精确 `Origin`。
- **设置并发与带宽限流**：合理配置 `sandbox.ingress_rate_bytes_per_sec` 与 `--ingress-max-conns`，防止带宽耗尽。

入口配置细节见[入口路由](/zh/docs/features/ingress/)。

## 镜像仓库与宿主机卫生

- **保持 `oci.insecure: false`（默认）**：生产环境禁止通过明文 HTTP 拉取镜像。
- **注意仅支持匿名拉取**：Bowl 当前仅支持匿名拉取 OCI 镜像，不支持私有仓库凭据认证。如需使用内部镜像，将其镜像到仅宿主机可达的隔离内网仓库，并在拉取前校验镜像摘要。
- **锁定 rootfs 镜像摘要**：在生产环境创建 `rootfs` 数据卷时，引用不可变的 `sha256` 摘要而非 `:latest` 等可变标签。

## 生产加固检查清单

- [ ] 设置 `driver: "firecracker"` 与 `firecracker.require_jailer: true`，并配置非 root 的 `jailer_uid` 与 `jailer_gid`
- [ ] 配置 Firecracker cgroup v2 CPU、内存与 PID 限额
- [ ] `listen_addr` 留空（仅使用 `0600` Unix 套接字），或绑定至 `127.0.0.1` 并前置鉴权 TLS 反向代理
- [ ] `observability.admin_addr` 关闭，或绑定至 `127.0.0.1` / `0600` Unix 套接字
- [ ] `/etc/bowl/bowl.yaml` 权限设为 `0600`，且 `egress.master_key` 已加密备份
- [ ] 保持 `egress.disabled: false`，启用默认拒绝策略且 `allow_private_ips: false`
- [ ] 保持 `ingress.allow_insecure: false`，配置有效泛域名 TLS 证书且 `--ingress-public=false`
- [ ] 保持 `oci.insecure: false`

## 下一步

- 参考[生产环境部署](/zh/docs/deployment/)配置 `systemd`、存储隔离与反向代理。
- 通过[通过出口密钥注入安全调用外部 API](/zh/docs/tutorials/egress-secrets/)动手实践代理侧密钥注入。
