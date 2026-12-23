---
title: Call external APIs with egress secret injection
description: Configure a default-deny Bowl egress policy and proxy-side secret injection so sandboxes call external HTTPS APIs without ever holding the real API key.
lead: Bowl's egress proxy injects real API credentials into outbound HTTPS headers on the host while guest code sees only an inert placeholder token, keeping API keys out of sandbox memory, disks, and logs.
---

## Prerequisites

- A Linux host running `bowld` with `--driver firecracker` and egress enabled (`egress.disabled: false` and a 64-character hex `egress.master_key` configured).
- A guest rootfs image (`IMAGE_REF`) that boots `bowl-agent` and includes `curl` and standard root CA certificates.
- An external API key exported in your host shell as `OPENAI_API_KEY` (you can substitute any HTTPS API endpoint and header name).

> [!NOTE]
> If `bowld` runs as `root`, prefix `bowl` commands with `sudo` (or preserve environment variables when piping secrets).

## Verify egress is enabled

Confirm that `bowld` is healthy and has egress active:

```bash
bowl health
```

Verify the output shows `EGRESS true`:

```text
STATUS   ok
DRIVER   firecracker
DATABASE ok
EGRESS   true
```

If `EGRESS` is `false`, remove `--disable-egress` (or set `egress.disabled: false`), configure `egress.master_key` (generate one with `openssl rand -hex 32`), and restart `bowld`.

## Store your API key as an egress secret

Create a secret in Bowl's AES-256-GCM encrypted vault by piping the value through `--value-stdin` so the key doesn't appear in your shell history or process list:

```bash
printf '%s' "$OPENAI_API_KEY" | bowl egress secret create \
  --id openai-key \
  --name "OpenAI API key" \
  --placeholder BOWL_OPENAI_PLACEHOLDER \
  --allowed-host api.openai.com \
  --header Authorization \
  --value-stdin
```

- `--placeholder`: An inert token (minimum 8 characters) that guest code sends in place of the real secret.
- `--allowed-host`: The exact host or wildcard pattern where `bowld` is allowed to inject the real secret.
- `--header`: The HTTP header name where placeholder replacement occurs.

The output confirms the secret metadata without printing the secret value:

```text
ID             openai-key
NAME           OpenAI API key
PLACEHOLDER    BOWL_OPENAI_PLACEHOLDER
ALLOWED_HOSTS  api.openai.com
HEADERS        Authorization
CREATED_AT     2026-12-23T06:45:00Z
UPDATED_AT     2026-12-23T06:45:00Z
```

## Create a default-deny egress policy

Create a policy that denies all outbound traffic by default, allows only `api.openai.com`, and binds the `openai-key` secret:

```bash
bowl egress policy create \
  --id openai-only \
  --name "Allow OpenAI API only" \
  --default-action deny \
  --allow-domain api.openai.com \
  --secret openai-key
```

If you omit `--allowed-port`, Bowl restricts HTTPS CONNECT tunnels to port `443` and plain HTTP to port `80`. Private and cloud metadata IP addresses remain blocked (`allow_private_ips: false`).

## Start a sandbox attached to the policy

Boot a sandbox bound to `openai-only`:

```bash
bowl sandbox create \
  --id api-agent \
  --image IMAGE_REF \
  --egress-policy openai-only
```

- `IMAGE_REF`: Your Firecracker-compatible OCI image reference containing `bowl-agent` and `curl`.

When `api-agent` starts, `bowld` allocates a dedicated `/30` TAP interface with an eBPF TC guard, starts an L7 proxy bound to that sandbox's host TAP IP, generates an ephemeral per-sandbox CA certificate, and installs it inside the guest at `/run/bowl-egress-ca.pem`.

## Call the external API using the placeholder

Run `curl` inside the sandbox passing only `BOWL_OPENAI_PLACEHOLDER`. On every `bowl sandbox exec` call, Bowl automatically injects `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`, `SSL_CERT_FILE`, `NODE_EXTRA_CA_CERTS`, and `REQUESTS_CA_BUNDLE` into the guest environment:

```bash
bowl sandbox exec api-agent -- \
  curl -fsS \
    -H "Authorization: Bearer BOWL_OPENAI_PLACEHOLDER" \
    https://api.openai.com/v1/models
```

When the HTTPS request reaches `bowld`'s egress proxy for `api.openai.com`, the proxy intercepts TLS using the sandbox's ephemeral CA, replaces `BOWL_OPENAI_PLACEHOLDER` with the decrypted `OPENAI_API_KEY` inside the `Authorization` header, forwards the request upstream over a fresh TLS connection, and returns the API response to the sandbox.

## Verify exfiltration and policy blocking

Test that the sandbox can't reach unapproved hosts or leak the placeholder elsewhere:

```bash
bowl sandbox exec api-agent -- \
  curl -fsS -m 10 \
    -H "Authorization: Bearer BOWL_OPENAI_PLACEHOLDER" \
    https://example.com
```

The command fails because `example.com` isn't in `allow_domains` and isn't in the secret's `allowed_hosts`.

## Inspect the egress audit log

Query the PostgreSQL audit log for `api-agent`:

```bash
bowl egress audit --sandbox api-agent --limit 10
```

The output lists both the allowed API request and the denied request, with secret values redacted:

```text
ID  SANDBOX_ID  DECISION  PROTOCOL  HOST            PORT  STATUS  DURATION_MS  CREATED_AT
2   api-agent   deny      https     example.com     443   403     1            2026-12-23T06:46:12Z
1   api-agent   allow     https     api.openai.com  443   200     284          2026-12-23T06:45:55Z
```

Pass `--json` to see full fields including `secret_injected`, `secret_ids`, `resolved_ip`, `bytes_sent`, and `bytes_received`.

## Clean up

Remove the sandbox, policy, and secret when finished:

```bash
bowl sandbox rm api-agent
bowl egress policy rm openai-only
bowl egress secret rm openai-key
```

## Next steps

- Learn all policy rules, CIDR filters, and update commands in [Egress and secret injection](/docs/features/egress/).
- Review key management and SSRF defenses in [Security and hardening](/docs/security/).
- See all `bowl egress` flags in the [CLI reference](/docs/reference/cli/).
