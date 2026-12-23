---
title: Egress and secret injection
description: Enforce default-deny outbound network policies, inject API secrets at the host proxy without exposing credentials inside sandboxes, and review egress audit logs.
lead: Bowl enforces default-deny outbound networking for every sandbox and injects encrypted API credentials at the host proxy so plaintext secrets never enter the guest VM.
---

## How egress isolation works

Every sandbox with egress enabled gets its own L7 HTTP and HTTPS CONNECT proxy hosted by `bowld`.

On Linux hosts, `bowld` isolates outbound traffic at the kernel level:

- Allocates a dedicated `/30` IPv4 subnet per sandbox from `egress.tap_cidr` (default `10.200.0.0/16`) and attaches a TAP interface (`btap0`, `btap1`, and so on).
- Disables IPv6 and IPv4 forwarding on the TAP interface.
- Attaches an eBPF traffic-control guard on the TAP interface that allows only ARP and IPv4 TCP traffic from the sandbox's MAC and IP address to its host proxy port. Direct internet connections, UDP, DNS bypasses, host ports, and inter-sandbox packets are dropped in the kernel.

If you create a sandbox without specifying `--egress-policy`, Bowl applies a default-deny policy (`default_action: deny` with no allowed domains).

> [!IMPORTANT]
> On `--driver firecracker`, `egress.master_key` (64 hex characters, representing 32 bytes) is required unless you start `bowld` with `egress.disabled: true` (`--disable-egress`). Never lose `egress.master_key`—Bowl encrypts stored secrets in PostgreSQL with AES-256-GCM using this key.

## Create and manage egress policies

Policies control which domains, CIDRs, and ports a sandbox can reach. Manage them under `bowl egress policy` (alias `bowl egress pol`).

### Policy evaluation rules

- **`default_action`**: `deny` (recommended default) or `allow`.
- **`allow_domains` and `deny_domains`**: Exact hostnames (`api.openai.com`), wildcard subdomains (`*.github.com`), or `*`. Deny rules always take precedence over allow rules.
- **`allow_cidrs` and `deny_cidrs`**: IPv4 or IPv6 addresses and CIDRs. Deny rules always take precedence over allow rules.
- **`allowed_ports`**: Explicit TCP ports (`1`–`65535`). If omitted, Bowl allows only port `80` for plain HTTP and port `443` for HTTPS CONNECT.
- **`allow_private_ips`**: `false` by default. Blocks RFC 1918 private ranges, loopback, link-local addresses (including cloud metadata `169.254.0.0/16`), CGNAT (`100.64.0.0/10`), multicast, and IPv6 private/link-local ranges. Bowl re-checks resolved IPs before dialing to prevent DNS rebinding attacks.

### Create, inspect, and update a policy

Create an allowlist policy permitting GitHub and OpenAI APIs over HTTPS:

```bash
bowl egress policy create \
  --id ai-agent \
  --name "AI agent allowlist" \
  --default-action deny \
  --allow-domain api.openai.com \
  --allow-domain api.github.com \
  --allowed-port 443
```

List, inspect, update, or remove policies (`update` replaces the full policy definition, so include every field you want to keep):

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

Attach the policy when creating or forking a sandbox:

```bash
bowl sandbox create --id agent-1 --image IMAGE_REF --egress-policy ai-agent
```

## Inject secrets at the proxy

Instead of passing real API keys as guest environment variables (where untrusted code could print or exfiltrate them), store the credential as a Bowl **secret** and give the sandbox only a harmless placeholder string.

### How proxy-side injection works

1. You create a secret defining a `placeholder` (at least 8 characters), the real secret `value`, explicit `allowed_hosts`, and explicit `header_names`.
2. You bind the secret to an egress policy and attach that policy to a sandbox.
3. `bowld` generates an ephemeral per-sandbox Certificate Authority (CA), writes it to `/run/bowl-egress-ca.pem` inside the guest, and configures `SSL_CERT_FILE`, `NODE_EXTRA_CA_CERTS`, and `REQUESTS_CA_BUNDLE` automatically during `bowl sandbox exec`.
4. When code inside the sandbox sends an HTTPS request to an allowed host carrying the placeholder in a configured header, the host proxy replaces the placeholder with the real value before forwarding upstream.
5. If code attempts to send the placeholder to a non-allowed host, Bowl detects the placeholder and blocks the request.

### Create and bind a secret

Read the real secret from stdin with `--value-stdin` so it doesn't appear in shell history:

```bash
printf '%s' "$OPENAI_API_KEY" | bowl egress secret create \
  --id openai-key \
  --name "OpenAI API key" \
  --placeholder BOWL_OPENAI_KEY_PLACEHOLDER \
  --allowed-host api.openai.com \
  --header Authorization \
  --value-stdin
```

Bind the secret to your policy (you can also pass `--secret openai-key` directly during `bowl egress policy create`):

```bash
bowl egress policy bind ai-agent openai-key
```

Manage existing secrets and bindings:

```bash
bowl egress secret ls
bowl egress secret inspect openai-key
bowl egress policy unbind ai-agent openai-key
bowl egress secret rm openai-key
```

`bowl egress secret inspect` and `ls` never display plaintext secret values.

> [!TIP]
> To rotate a secret value or update its host list in place, run `bowl egress secret update SECRET_ID` with `--placeholder`, `--allowed-host`, `--header`, and `--value-stdin` (every update replaces the secret fields, so all three metadata flags are required).

## Review egress audit logs

`bowld` logs every outbound request—allowed or denied—to PostgreSQL with the sandbox ID, policy ID, protocol, method, host, port, resolved IP, decision, reason, HTTP status code, byte counts, duration, and whether a secret was injected (secret values are always redacted).

Query recent egress events:

```bash
bowl egress audit --sandbox agent-1 --limit 50
```

Filter specifically for blocked requests to troubleshoot policy denials or detect exfiltration attempts:

```bash
bowl egress audit --sandbox agent-1 --decision deny --limit 50
```

## Next steps

- Follow a complete hands-on secret-injection walkthrough in [Call external APIs with egress secret injection](/docs/tutorials/egress-secrets/).
- Expose HTTP services inside sandboxes in [Ingress routing](/docs/features/ingress/).
- Review host-level security controls in [Security and hardening](/docs/security/).
