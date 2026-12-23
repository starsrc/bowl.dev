---
title: 出口管控与密钥注入
description: 为沙箱实施默认拒绝的出口网络策略、在宿主机代理侧安全注入 API 密钥，并查询出口审计日志。
lead: Bowl 为每个沙箱提供默认拒绝的出口网络隔离，并在宿主机代理侧完成加密 API 密钥注入，确保明文凭据永不进入客户机虚拟机。
---

## 出口隔离如何工作

启用出口管控后，`bowld` 为每个沙箱启动独立的 L7 HTTP 与 HTTPS CONNECT 代理。

在 Linux 宿主机上，`bowld` 在内核层强制隔离出站流量：

- 从 `egress.tap_cidr`（默认 `10.200.0.0/16`）为每个沙箱分配独立的 `/30` IPv4 子网，并创建专属 TAP 网卡（如 `btap0`、`btap1`）。
- 在该 TAP 网卡上禁用 IPv6 及 IPv4 转发。
- 在 TAP 网卡上挂载 eBPF 流量控制（TC）过滤程序，仅放行来自沙箱指定 MAC 与 IP 发往宿主机代理端口的 ARP 与 IPv4 TCP 数据包。所有直连外网、UDP、绕过代理的 DNS 请求、宿主机其他端口及沙箱间横向流量均在内核层直接丢弃。

创建沙箱时若未指定 `--egress-policy`，Bowl 自动套用默认拒绝策略（`default_action: deny` 且允许列表为空）。

> [!IMPORTANT]
> 使用 `--driver firecracker` 时，除非在启动 `bowld` 时设置 `egress.disabled: true`（`--disable-egress`），否则必须配置 `egress.master_key`（64 位十六进制字符，对应 32 字节密钥）。妥善备份 `egress.master_key`——Bowl 使用该主密钥以 AES-256-GCM 加密 PostgreSQL 中的出口密钥，丢失后将无法解密已有密钥。

## 创建与管理出口策略

出口策略决定沙箱可以访问哪些域名、CIDR 和端口，相关命令位于 `bowl egress policy`（别名 `bowl egress pol`）。

### 策略匹配规则

- **`default_action`**：`deny`（推荐默认）或 `allow`。
- **`allow_domains` 与 `deny_domains`**：支持精确域名（`api.openai.com`）、通配子域名（`*.github.com`）或 `*`。拒绝规则始终优先于允许规则。
- **`allow_cidrs` 与 `deny_cidrs`**：支持 IPv4/IPv6 地址与网段，拒绝规则始终优先于允许规则。
- **`allowed_ports`**：显式允许的 TCP 端口（`1`–`65535`）。未配置时，明文 HTTP 默认仅允许 `80` 端口，HTTPS CONNECT 默认仅允许 `443` 端口。
- **`allow_private_ips`**：默认为 `false`，自动拦截 RFC 1918 私网段、回环地址、链路本地地址（包含云元数据地址 `169.254.0.0/16`）、CGNAT（`100.64.0.0/10`）、组播以及对应的 IPv6 私网与链路本地段。代理在建连前会重新校验 DNS 解析得到的全部 IP，防范 DNS 重绑定攻击。

### 创建、查看与更新策略

创建一条仅放行 GitHub 与 OpenAI HTTPS API 的允许列表策略：

```bash
bowl egress policy create \
  --id ai-agent \
  --name "AI agent allowlist" \
  --default-action deny \
  --allow-domain api.openai.com \
  --allow-domain api.github.com \
  --allowed-port 443
```

列出、查看、更新或删除策略（`update` 会全量替换策略定义，因此需传入所有希望保留的字段）：

```bash
bowl egress policy ls
bowl egress policy inspect ai-agent
bowl egress policy update ai-agent \
  --name "AI agent allowlist" \
  --default-action deny \
  --allow-domain api.openai.com \
  --allow-domain api.github.com \
  --allow-domain pypi.org \
  --allowed-port 443
bowl egress policy rm ai-agent
```

创建或派生沙箱时绑定策略：

```bash
bowl sandbox create --id agent-1 --image IMAGE_REF --egress-policy ai-agent
```

## 代理侧密钥注入

与其将真实 API 密钥直接放入沙箱环境变量（不可信代码可能打印或外传密钥），不如将密钥托管在 Bowl 中，仅把无害的占位符传给沙箱。

### 密钥注入流程

1. 创建一条密钥记录，定义 `placeholder`（至少 8 个字符）、真实密钥 `value`、明确的 `allowed_hosts` 和允许注入的 `header_names`。
2. 将密钥绑定到出口策略，再将该策略关联到沙箱。
3. `bowld` 为该沙箱生成临时专属 CA 证书，通过引导流程写入沙箱内的 `/run/bowl-egress-ca.pem`，并在 `bowl sandbox exec` 中自动配置 `SSL_CERT_FILE`、`NODE_EXTRA_CA_CERTS` 与 `REQUESTS_CA_BUNDLE`。
4. 沙箱内的代码向允许目标主机发起 HTTPS 请求并在指定请求头携带占位符时，宿主机代理会在转发上游前将占位符替换为真实密钥。
5. 如果沙箱内的代码试图把占位符发送到非允许主机，Bowl 会检出占位符并拦截该请求。

### 创建并绑定密钥

使用 `--value-stdin` 从标准输入读入真实密钥，避免密钥残留在 Shell 历史记录中：

```bash
printf '%s' "$OPENAI_API_KEY" | bowl egress secret create \
  --id openai-key \
  --name "OpenAI API key" \
  --placeholder BOWL_OPENAI_KEY_PLACEHOLDER \
  --allowed-host api.openai.com \
  --header Authorization \
  --value-stdin
```

将密钥绑定到策略（也可在 `bowl egress policy create` 时直接传入 `--secret openai-key`）：

```bash
bowl egress policy bind ai-agent openai-key
```

管理已有密钥与绑定关系：

```bash
bowl egress secret ls
bowl egress secret inspect openai-key
bowl egress policy unbind ai-agent openai-key
bowl egress secret rm openai-key
```

`bowl egress secret inspect` 与 `ls` 永远不会输出明文密钥值。

> [!TIP]
> 如需原地轮换密钥或更新允许主机列表，执行 `bowl egress secret update SECRET_ID` 并传入 `--placeholder`、`--allowed-host`、`--header` 与 `--value-stdin`（每次更新都会替换密钥字段，这三个元数据参数均为必填）。

## 查询出口审计日志

`bowld` 会将沙箱发出的每一条出口请求（无论放行还是拒绝）记录到 PostgreSQL，包含沙箱 ID、策略 ID、协议、请求方法、目标主机、端口、解析 IP、决策结果、原因、HTTP 状态码、收发字节数、耗时以及是否触发密钥注入（真实密钥值始终脱敏）。

查看指定沙箱最近的出口请求记录：

```bash
bowl egress audit --sandbox agent-1 --limit 50
```

仅筛选被拦截的请求，用于排查策略误拦或发现外传尝试：

```bash
bowl egress audit --sandbox agent-1 --decision deny --limit 50
```

## 下一步

- 动手演练完整密钥注入流程，参见 [通过出口密钥注入安全调用外部 API](/zh/docs/tutorials/egress-secrets/)。
- 将沙箱内的 Web 服务对外暴露，参见 [入口路由](/zh/docs/features/ingress/)。
- 了解宿主机层面的纵深防护配置，参见 [安全与加固](/zh/docs/security/)。
