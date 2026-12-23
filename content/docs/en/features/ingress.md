---
title: Ingress routing
description: Expose HTTP services running inside Bowl sandboxes over isolated subdomains with token and cookie authentication, TLS, and per-sandbox rate limits.
lead: Bowl's built-in ingress reverse proxy routes HTTPS traffic from isolated per-sandbox subdomains directly to guest ports over virtio-vsock, with private authentication enabled by default.
---

## How ingress routing works

When you enable ingress on `bowld` and expose one or more ports on a sandbox, Bowl maps each exposed port to a dedicated subdomain:

```text
https://PORT-SANDBOX_ID.SANDBOX_DOMAIN
```

- `PORT`: A TCP port (`1` to `65535`) exposed on the sandbox, excluding port `5200`.
- `SANDBOX_ID`: The sandbox ID assigned at creation.
- `SANDBOX_DOMAIN`: The base domain configured in `ingress.sandbox_domain` (for example, `sandboxes.example.com`).

When a client connects to that subdomain, `bowld` authenticates the request, enforces concurrency and bandwidth limits, opens a vsock connection to `bowl-agent` on vsock port `5201`, and bridges the stream to `127.0.0.1:PORT` inside the sandbox.

Each `PORT-SANDBOX_ID` host gets its own browser origin, which isolates cookies, local storage, and cross-origin access between sandboxes and between ports on the same sandbox.

> [!IMPORTANT]
> `bowld` stores ingress routes in memory. When `bowld` restarts, active sandboxes stop and the ingress route table clears until you create new sandboxes.

## Configure ingress on `bowld`

Ingress is disabled by default. To enable it, configure `ingress.addr`, `ingress.sandbox_domain`, and TLS credentials in `bowl.yaml`:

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

Point a wildcard DNS record (`*.sandboxes.example.com`) at the host running `bowld`, and provide a matching wildcard TLS certificate. For all ingress configuration keys and environment variables, see the [Configuration reference](/docs/reference/configuration/).

> [!CAUTION]
> Bowl requires TLS 1.2 or newer by default (`ingress.allow_insecure: false`). Only set `ingress.allow_insecure: true` in local development environments where plain HTTP is acceptable.

### TLS and SNI enforcement

When TLS is enabled, `bowld` verifies that the TLS Server Name Indication (SNI) hostname matches the HTTP `Host` header on every request. If they don't match, `bowld` rejects the request with HTTP `421 Misdirected Request`.

## Expose ports on a sandbox

To expose one or more guest ports when creating a sandbox, pass `--expose` to `bowl sandbox create` (or `bowl sandbox fork`):

```bash
bowl sandbox create \
  --id web-app \
  --image IMAGE_REF \
  --expose 8080 \
  --expose 3000
```

- `IMAGE_REF`: An OCI image reference whose rootfs boots `bowl-agent` (or any pulled image when running in `--driver mock`).

Port `5200` is reserved for the `bowl-agent` control channel. Attempting to expose port `5200` returns an error.

> [!NOTE]
> The service inside your sandbox must bind to `127.0.0.1:PORT` (or `0.0.0.0:PORT`). `bowl-agent` bridges ingress traffic to loopback inside the guest and doesn't require a public network interface on the guest.

## Authenticate ingress requests

Exposed sandboxes are private by default (`--ingress-public=false`). When you create a private sandbox with `--expose`, `bowld` generates a 32-byte per-sandbox HMAC-SHA256 signing secret.

To mint a short-lived authentication token, run `bowl sandbox ingress-token`:

```bash
bowl sandbox ingress-token web-app --ttl 15m
```

The output includes the raw token and ready-to-open authentication URLs for every exposed port:

```text
SANDBOX_ID     web-app
TOKEN          TOKEN_VALUE
EXPIRES_AT     2026-12-23T07:15:00Z
EXPOSED_PORTS  3000,8080
URL_3000       https://3000-web-app.sandboxes.example.com/_bowl/auth?token=TOKEN_VALUE
URL_8080       https://8080-web-app.sandboxes.example.com/_bowl/auth?token=TOKEN_VALUE
```

You can authenticate requests in two ways:

- **HTTP header (APIs and scripts)**: Send `X-Bowl-Ingress-Token: TOKEN_VALUE` on each request. Header tokens remain reusable until they expire.
- **Browser cookie exchange (interactive web UIs)**: Open `URL_8080` (or send a `GET` or `POST` request to `/_bowl/auth?token=TOKEN_VALUE`). Bowl consumes the token once, tracks it in an in-memory replay cache (up to 10,000 entries), sets an `HttpOnly; Secure; SameSite=Lax` cookie named `__Host-bowl_ingress`, and returns a `303 See Other` redirect to `/` (or a sanitized relative `next` path).

Before forwarding a request to the guest service, `bowld` strips both `X-Bowl-Ingress-Token` and `__Host-bowl_ingress` so guest code never sees ingress credentials.

For WebSocket and other HTTP Upgrade requests authenticated with a cookie, `bowld` enforces an exact `Origin` header match (`https://PORT-SANDBOX_ID.SANDBOX_DOMAIN`) to prevent cross-site WebSocket hijacking.

### Public ingress

If a sandbox serves intentionally public content and doesn't require Bowl's token gate, pass `--ingress-public` when creating or forking the sandbox:

```bash
bowl sandbox create \
  --id public-demo \
  --image IMAGE_REF \
  --expose 8080 \
  --ingress-public
```

> [!WARNING]
> Any client that can reach `ingress.addr` can send requests to a `--ingress-public` sandbox without authentication. Keep ingress private unless your guest application enforces its own access controls.

## Rate limits and connection isolation

`bowld` creates a dedicated `http.Transport` connection pool for each sandbox so slow upstreams in one sandbox don't exhaust connections for another.

You can set per-sandbox limits when creating or forking a sandbox:

| Option | Scope | Default | Behavior |
| --- | --- | --- | --- |
| `--ingress-max-conns` | Per sandbox | `64` | Returns HTTP `429 Too Many Requests` when exceeded |
| `--ingress-max-bytes-per-sec` | Per sandbox (proxy) | `0` (disabled) | Adds a per-sandbox bidirectional (read and write) cap; can tighten below the daemon cap, not exceed it |
| `sandbox.ingress_rate_bytes_per_sec` | Daemon-wide (vsock) | `52428800` (`50 MiB/s`) | Always enforces a bidirectional (read and write) cap on every sandbox vsock ingress connection |

To tighten limits on a sandbox, pass both flags during creation:

```bash
bowl sandbox create \
  --id preview-1 \
  --image IMAGE_REF \
  --expose 8080 \
  --ingress-max-conns 16 \
  --ingress-max-bytes-per-sec 10485760
```

## Next steps

- Follow the [Expose a web service from a sandbox](/docs/tutorials/expose-service/) tutorial for an end-to-end walkthrough.
- Review [Security and hardening](/docs/security/) for TLS and network hardening guidance.
- See the [CLI reference](/docs/reference/cli/) for all `bowl sandbox` flags.
