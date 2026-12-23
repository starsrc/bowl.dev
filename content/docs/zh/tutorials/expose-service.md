---
title: 从沙箱对外暴露 Web 服务
description: 配置 Bowl 子域名入口路由，在沙箱内启动 HTTP 服务，签发短期鉴权令牌并通过 HTTPS 验证实时访问。
lead: Bowl 允许你通过隔离的子域名（`https://PORT-SANDBOX_ID.SANDBOX_DOMAIN`）安全暴露沙箱内运行的 HTTP 服务，既无需开放客户机网卡端口，也不会把入口凭据暴露给沙箱代码。
---

## 前置条件

- 运行在 Linux 宿主机上的 `bowld`（使用 `--driver firecracker`）。
- 能够启动 `bowl-agent` 并包含 `python3`（或其他 HTTP 服务程序）的客户机 rootfs 镜像（`IMAGE_REF`）。
- 指向 Bowl 宿主机的泛域名 DNS 记录（`*.SANDBOX_DOMAIN`）及对应的泛域名 TLS 证书（`TLS_CERT_PATH` 与 `TLS_KEY_PATH`）。

> [!TIP]
> 在没有 TLS 证书的本地开发环境中，你可以临时设置 `ingress.allow_insecure: true`、`ingress.addr: "127.0.0.1:8443"` 与 `ingress.sandbox_domain: "localhost"`，再配合 `curl --resolve` 通过 `http://` 验证。生产环境切勿开启 `ingress.allow_insecure: true`。

## 在 `bowl.yaml` 中启用入口路由

在 `bowl.yaml` 中添加 `ingress` 配置段：

```yaml
ingress:
  addr: ":443"
  sandbox_domain: "SANDBOX_DOMAIN"
  tls_cert: "TLS_CERT_PATH"
  tls_key: "TLS_KEY_PATH"
  allow_insecure: false
```

- `SANDBOX_DOMAIN`：沙箱子域名的基础域名（例如 `sandboxes.example.com`）。
- `TLS_CERT_PATH`：覆盖 `*.SANDBOX_DOMAIN` 的 PEM 编码泛域名 TLS 证书路径。
- `TLS_KEY_PATH`：对应证书的 PEM 编码私钥路径。

重启 `bowld` 并验证入口模块已激活：

```bash
bowl health
```

确认输出中 `INGRESS` 为 `true` 且 `SANDBOX_DOMAIN` 与配置一致：

```text
STATUS          ok
DRIVER          firecracker
DATABASE        ok
EGRESS          true
INGRESS         true
SANDBOX_DOMAIN  sandboxes.example.com
```

## 创建暴露端口的沙箱

创建名为 `web-preview` 的沙箱并暴露沙箱内端口 `8080`。入口默认处于私有模式（`--ingress-public=false`）：

```bash
bowl sandbox create \
  --id web-preview \
  --image IMAGE_REF \
  --expose 8080
```

- `IMAGE_REF`：兼容 Firecracker 且包含 `bowl-agent` 与 `python3` 的 OCI 镜像引用。

确认命令输出中显示 `EXPOSED_PORTS 8080` 与 `INGRESS_PUBLIC false`。

## 在沙箱内启动 HTTP 服务

写入一个首页文件，并在后台启动监听 `127.0.0.1:8080` 的 Python 内置 HTTP 服务器，确保 `bowl sandbox exec` 正常返回：

```bash
bowl sandbox exec web-preview -- sh -c \
  'mkdir -p /srv/www && printf "<h1>Hello from Bowl</h1>\n" > /srv/www/index.html && nohup python3 -m http.server 8080 --bind 127.0.0.1 --directory /srv/www >/tmp/http.log 2>&1 </dev/null &'
```

验证服务已在沙箱内部回环地址上就绪：

```bash
bowl sandbox exec web-preview -- \
  python3 -c 'import urllib.request; print(urllib.request.urlopen("http://127.0.0.1:8080/").read().decode())'
```

输出应打印 `<h1>Hello from Bowl</h1>`。

## 签发入口鉴权令牌

为 `web-preview` 签发有效期 15 分钟的 HMAC-SHA256 入口令牌：

```bash
bowl sandbox ingress-token web-preview --ttl 15m
```

输出包含原始令牌以及用于浏览器单次换取 Cookie 的鉴权 URL：

```text
SANDBOX_ID     web-preview
TOKEN          TOKEN_VALUE
EXPIRES_AT     2026-12-23T07:15:00Z
EXPOSED_PORTS  8080
URL_8080       https://8080-web-preview.sandboxes.example.com/_bowl/auth?token=TOKEN_VALUE
```

## 通过子域名验证实时访问

### 使用 `curl` 或 API 客户端访问

在请求头中携带 `X-Bowl-Ingress-Token`：

```bash
curl -fsS \
  -H "X-Bowl-Ingress-Token: TOKEN_VALUE" \
  https://8080-web-preview.SANDBOX_DOMAIN/
```

- `TOKEN_VALUE`：`bowl sandbox ingress-token` 返回的 `TOKEN` 值。

输出返回沙箱内服务提供的页面内容：

```text
<h1>Hello from Bowl</h1>
```

验证不携带令牌的请求会被拦截：

```bash
curl -i https://8080-web-preview.SANDBOX_DOMAIN/
```

`bowld` 会直接返回 HTTP `401 Unauthorized`，不会将请求转发到沙箱内部服务。

### 使用浏览器访问

在浏览器中打开 `URL_8080`（`https://8080-web-preview.SANDBOX_DOMAIN/_bowl/auth?token=TOKEN_VALUE`）。Bowl 会校验并单次消费该令牌，为该子域名种下 `HttpOnly; Secure; SameSite=Lax` 属性的 `__Host-bowl_ingress` Cookie，重定向至 `/`，并在转发请求到沙箱内 `127.0.0.1:8080` 前剥离 Cookie。

> [!IMPORTANT]
> `bowld` 将入口路由保存在内存中。重启 `bowld` 会停止运行中的沙箱并清空内存路由，需要重新创建沙箱才能恢复路由。

## 清理资源

测试完成后删除沙箱：

```bash
bowl sandbox rm web-preview
```

删除沙箱后会立即注销其入口路由。

## 下一步

- 在[入口路由](/zh/docs/features/ingress/)中了解 TLS、SNI、WebSocket `Origin` 校验与限流细节。
- 在[生产环境部署](/zh/docs/deployment/)中配置生产级泛域名 DNS 与 TLS 证书。
- 在[通过出口密钥注入安全调用外部 API](/zh/docs/tutorials/egress-secrets/)中学习如何为同一沙箱配置安全的出站 API 调用。
