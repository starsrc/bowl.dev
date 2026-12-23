---
title: 通过出口密钥注入安全调用外部 API
description: 配置默认拒绝的 Bowl 出口策略与代理侧密钥注入，使沙箱在不持有真实 API 密钥的前提下调用外部 HTTPS API。
lead: Bowl 的出口（egress）代理会在宿主机侧将真实 API 凭据注入出站 HTTPS 请求头，而沙箱内代码仅持有无害占位符，从而防止密钥暴露在沙箱内存、磁盘或日志中。
---

## 前置条件

- 运行在 Linux 宿主机上的 `bowld`，启用了 `--driver firecracker` 与出口功能（`egress.disabled: false` 且已配置 64 位十六进制 `egress.master_key`）。
- 能够启动 `bowl-agent` 并内置 `curl` 与标准根 CA 证书的客户机 rootfs 镜像（`IMAGE_REF`）。
- 宿主机 Shell 中已导出外部 API 密钥环境变量 `OPENAI_API_KEY`（你也可以替换为任意 HTTPS API 域名与请求头名称）。

> [!NOTE]
> 如果 `bowld` 以 `root` 身份运行，在以下 `bowl` 命令前加上 `sudo`（通过管道传入密钥时，在 `sudo` 之前读取当前 Shell 环境变量）。

## 确认出口功能已启用

检查 `bowld` 健康状态并确认出口模块处于开启状态：

```bash
bowl health
```

确认输出中包含 `EGRESS true`：

```text
STATUS   ok
DRIVER   firecracker
DATABASE ok
EGRESS   true
```

若 `EGRESS` 为 `false`，移除 `--disable-egress`（或将 `egress.disabled` 设为 `false`），使用 `openssl rand -hex 32` 生成并配置 `egress.master_key`，然后重启 `bowld`。

## 将 API 密钥录入出口密钥库

通过 `--value-stdin` 将真实密钥写入 Bowl 的 AES-256-GCM 加密密钥库，避免密钥明文出现在 Shell 历史记录或进程命令行参数中：

```bash
printf '%s' "$OPENAI_API_KEY" | bowl egress secret create \
  --id openai-key \
  --name "OpenAI API key" \
  --placeholder BOWL_OPENAI_PLACEHOLDER \
  --allowed-host api.openai.com \
  --header Authorization \
  --value-stdin
```

- `--placeholder`：沙箱内代码用于替代真实密钥的无害占位符（长度至少 8 个字符）。
- `--allowed-host`：允许 `bowld` 注入真实密钥的精确域名或通配域名模式。
- `--header`：允许执行占位符替换的 HTTP 请求头名称。

命令返回密钥元数据，不会输出任何明文密钥值：

```text
ID             openai-key
NAME           OpenAI API key
PLACEHOLDER    BOWL_OPENAI_PLACEHOLDER
ALLOWED_HOSTS  api.openai.com
HEADERS        Authorization
CREATED_AT     2026-12-23T06:45:00Z
UPDATED_AT     2026-12-23T06:45:00Z
```

## 创建默认拒绝的出口策略

创建一条默认拒绝所有出站流量、仅放行 `api.openai.com` 并绑定 `openai-key` 的出口策略：

```bash
bowl egress policy create \
  --id openai-only \
  --name "Allow OpenAI API only" \
  --default-action deny \
  --allow-domain api.openai.com \
  --secret openai-key
```

未指定 `--allowed-port` 时，Bowl 默认仅允许 `443` 端口的 HTTPS CONNECT 隧道与 `80` 端口的明文 HTTP，同时持续封锁内网与云元数据 IP（`allow_private_ips: false`）。

## 启动绑定该策略的沙箱

使用 `openai-only` 策略创建沙箱：

```bash
bowl sandbox create \
  --id api-agent \
  --image IMAGE_REF \
  --egress-policy openai-only
```

- `IMAGE_REF`：兼容 Firecracker 且包含 `bowl-agent` 与 `curl` 的 OCI 镜像引用。

启动 `api-agent` 时，`bowld` 会分配专属 `/30` TAP 网卡并挂载 eBPF TC 防护程序，在宿主机侧对应 TAP IP 上拉起七层代理，生成该沙箱专属的临时 CA 证书，并将其写入沙箱内的 `/run/bowl-egress-ca.pem`。

## 使用占位符调用外部 API

在沙箱内执行 `curl`，请求头中仅填写占位符 `BOWL_OPENAI_PLACEHOLDER`。每次调用 `bowl sandbox exec` 时，Bowl 会自动向沙箱环境注入 `HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY`、`SSL_CERT_FILE`、`NODE_EXTRA_CA_CERTS` 与 `REQUESTS_CA_BUNDLE`：

```bash
bowl sandbox exec api-agent -- \
  curl -fsS \
    -H "Authorization: Bearer BOWL_OPENAI_PLACEHOLDER" \
    https://api.openai.com/v1/models
```

发往 `api.openai.com` 的 HTTPS 请求抵达 `bowld` 出口代理后，代理会使用沙箱临时 CA 终止 TLS，在 `Authorization` 请求头内将 `BOWL_OPENAI_PLACEHOLDER` 替换为解密后的 `OPENAI_API_KEY`，再以全新的上游 TLS 连接转发请求并将 API 响应返回给沙箱。

## 验证策略拦截与防外泄保护

测试沙箱是否无法访问未放行域名或向其他域名泄漏占位符：

```bash
bowl sandbox exec api-agent -- \
  curl -fsS -m 10 \
    -H "Authorization: Bearer BOWL_OPENAI_PLACEHOLDER" \
    https://example.com
```

由于 `example.com` 既不在 `allow_domains` 中，也不在密钥的 `allowed_hosts` 中，该请求会被立即拒绝。

## 查看出口审计日志

查询 PostgreSQL 中记录的 `api-agent` 出口审计事件：

```bash
bowl egress audit --sandbox api-agent --limit 10
```

输出同时记录了放行的 API 调用与被拒绝的请求，所有密钥明文均已脱敏：

```text
ID  SANDBOX_ID  DECISION  PROTOCOL  HOST            PORT  STATUS  DURATION_MS  CREATED_AT
2   api-agent   deny      https     example.com     443   403     1            2026-12-23T06:46:12Z
1   api-agent   allow     https     api.openai.com  443   200     284          2026-12-23T06:45:55Z
```

传入 `--json` 可查看完整审计字段，包括 `secret_injected`、`secret_ids`、`resolved_ip`、`bytes_sent` 与 `bytes_received`。

## 清理资源

完成测试后删除沙箱、策略与密钥：

```bash
bowl sandbox rm api-agent
bowl egress policy rm openai-only
bowl egress secret rm openai-key
```

## 下一步

- 在[出口管控与密钥注入](/zh/docs/features/egress/)中学习 CIDR 规则、策略更新与密钥轮换。
- 查看[安全与加固](/zh/docs/security/)了解主密钥保护与 SSRF 防御机制。
- 在[命令行参考](/zh/docs/reference/cli/)中查阅 `bowl egress` 的全部参数。
