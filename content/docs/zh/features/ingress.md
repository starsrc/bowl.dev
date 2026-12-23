---
title: 入口路由
description: 通过隔离的子域名对外暴露 Bowl 沙箱内的 HTTP 服务，支持令牌与 Cookie 鉴权、TLS 校验以及单沙箱限流。
lead: Bowl 内置的入口（ingress）反向代理通过 virtio-vsock 将隔离的单沙箱子域名 HTTPS 流量直接转发到沙箱内端口，并默认启用私有鉴权。
---

## 入口路由的工作原理

在 `bowld` 上启用入口路由并在沙箱上暴露端口后，Bowl 会为每个暴露的端口分配独立子域名：

```text
https://PORT-SANDBOX_ID.SANDBOX_DOMAIN
```

- `PORT`：沙箱暴露的 TCP 端口（`1` 到 `65535`，不包括保留端口 `5200`）。
- `SANDBOX_ID`：创建沙箱时指定的沙箱 ID。
- `SANDBOX_DOMAIN`：`ingress.sandbox_domain` 配置的基础域名（例如 `sandboxes.example.com`）。

客户端访问该子域名时，`bowld` 先完成鉴权与并发、带宽限流，再通过 vsock 端口 `5201` 连接沙箱内的 `bowl-agent`，并将流量桥接到沙箱内部的 `127.0.0.1:PORT`。

每个 `PORT-SANDBOX_ID` 主机名都拥有独立的浏览器源（origin），从而在不同沙箱之间以及同一沙箱的不同端口之间隔离 Cookie、本地存储和跨域访问。

> [!IMPORTANT]
> `bowld` 将入口路由表保存在内存中。重启 `bowld` 会停止运行中的沙箱并清空内存路由表，需要重新创建沙箱才能恢复路由。

## 在 `bowld` 中配置入口路由

入口路由默认关闭。在 `bowl.yaml` 中配置 `ingress.addr`、`ingress.sandbox_domain` 以及 TLS 证书即可启用：

```yaml
ingress:
  addr: ":443"
  sandbox_domain: "sandboxes.example.com"
  tls_cert: "/etc/bowl/certs/wildcard.pem"
  tls_key: "/etc/bowl/certs/wildcard.key"
  allow_insecure: false
  response_header_timeout: "15s"
  idle_conn_timeout: "60s"
  max_response_header_bytes: 65536
```

将泛域名 DNS 记录（`*.sandboxes.example.com`）解析到运行 `bowld` 的宿主机，并配置对应的泛域名 TLS 证书。完整的入口配置项与环境变量见[配置文件参考](/zh/docs/reference/configuration/)。

> [!CAUTION]
> Bowl 默认强制使用 TLS 1.2 及以上版本（`ingress.allow_insecure: false`）。仅可在接受明文 HTTP 的本地开发环境中将 `ingress.allow_insecure` 设为 `true`。

### TLS 与 SNI 校验

启用 TLS 后，`bowld` 会校验每个请求的 TLS SNI 主机名与 HTTP `Host` 请求头是否一致。两者不匹配时，`bowld` 返回 HTTP `421 Misdirected Request`。

## 暴露沙箱端口

创建或派生（fork）沙箱时，使用 `--expose` 暴露一个或多个沙箱内端口：

```bash
bowl sandbox create \
  --id web-app \
  --image IMAGE_REF \
  --expose 8080 \
  --expose 3000
```

- `IMAGE_REF`：根文件系统能够启动 `bowl-agent` 的 OCI 镜像引用（在 `--driver mock` 模式下可使用任意已拉取的镜像）。

端口 `5200` 保留给 `bowl-agent` 控制通道使用，尝试暴露 `5200` 会返回错误。

> [!NOTE]
> 沙箱内的服务监听 `127.0.0.1:PORT`（或 `0.0.0.0:PORT`）即可。`bowl-agent` 会将入口流量桥接到沙箱内部回环地址，沙箱无需对外暴露网卡端口。

## 入口请求鉴权

暴露端口的沙箱默认采用私有访问模式（`--ingress-public=false`）。创建私有入口沙箱时，`bowld` 会为该沙箱自动生成 32 字节的 HMAC-SHA256 签名密钥。

运行 `bowl sandbox ingress-token` 签发短期访问令牌：

```bash
bowl sandbox ingress-token web-app --ttl 15m
```

命令输出包含原始令牌，以及每个暴露端口对应的浏览器鉴权链接：

```text
SANDBOX_ID     web-app
TOKEN          TOKEN_VALUE
EXPIRES_AT     2026-12-23T07:15:00Z
EXPOSED_PORTS  3000,8080
URL_3000       https://3000-web-app.sandboxes.example.com/_bowl/auth?token=TOKEN_VALUE
URL_8080       https://8080-web-app.sandboxes.example.com/_bowl/auth?token=TOKEN_VALUE
```

你可以通过以下两种方式完成鉴权：

- **HTTP 请求头（适用于 API 与脚本）**：在每次请求中携带 `X-Bowl-Ingress-Token: TOKEN_VALUE`。请求头令牌在过期前可重复使用。
- **浏览器 Cookie 换取（适用于交互式 Web 界面）**：在浏览器中打开 `URL_8080`（或向 `/_bowl/auth?token=TOKEN_VALUE` 发起 `GET` 或 `POST` 请求）。Bowl 会单次消费该令牌，将其写入内存防重放缓存（最多记录 10,000 条），下发属性为 `HttpOnly; Secure; SameSite=Lax` 的 `__Host-bowl_ingress` Cookie，并返回 `303 See Other` 重定向到 `/`（或经过校验的相对路径 `next`）。

将请求转发到沙箱内部服务之前，`bowld` 会剥离 `X-Bowl-Ingress-Token` 请求头与 `__Host-bowl_ingress` Cookie，确保沙箱内代码无法读取入口凭据。

对于使用 Cookie 鉴权的 WebSocket 及其他 HTTP Upgrade 请求，`bowld` 会严格校验 `Origin` 请求头是否完全匹配 `https://PORT-SANDBOX_ID.SANDBOX_DOMAIN`，防止跨站 WebSocket 劫持。

### 公开入口

如果沙箱提供面向公开访问的内容且不需要 Bowl 令牌鉴权，可在创建或派生沙箱时传入 `--ingress-public`：

```bash
bowl sandbox create \
  --id public-demo \
  --image IMAGE_REF \
  --expose 8080 \
  --ingress-public
```

> [!WARNING]
> 任何能够访问 `ingress.addr` 的客户端都无需鉴权即可访问 `--ingress-public` 沙箱。除非沙箱内应用自行实现了完整的访问控制，否则应保持入口为私有模式。

## 限流与连接隔离

`bowld` 为每个沙箱维护独立的 `http.Transport` 连接池，避免单个沙箱的上游慢请求耗尽其他沙箱的连接资源。

你可以在创建或派生沙箱时按需收紧限流参数：

| 配置项 | 作用范围 | 默认值 | 行为说明 |
| --- | --- | --- | --- |
| `--ingress-max-conns` | 单沙箱 | `64` | 超出并发上限时返回 HTTP `429 Too Many Requests` |
| `--ingress-max-bytes-per-sec` | 单沙箱（代理层） | `0`（不启用） | 叠加单沙箱双向（读与写）速率上限；可低于守护进程上限，但无法超出 |
| `sandbox.ingress_rate_bytes_per_sec` | 守护进程级（vsock 层） | `52428800`（`50 MiB/s`） | 始终对每个沙箱的 vsock 入口连接施加双向（读与写）速率上限 |

在创建沙箱时同时收紧并发数与带宽上限：

```bash
bowl sandbox create \
  --id preview-1 \
  --image IMAGE_REF \
  --expose 8080 \
  --ingress-max-conns 16 \
  --ingress-max-bytes-per-sec 10485760
```

## 下一步

- 阅读[从沙箱对外暴露 Web 服务](/zh/docs/tutorials/expose-service/)完成端到端实操。
- 查看[安全与加固](/zh/docs/security/)了解 TLS 与网络隔离最佳实践。
- 在[命令行参考](/zh/docs/reference/cli/)中查阅 `bowl sandbox` 的全部参数。
