---
title: Expose a web service from a sandbox
description: Configure Bowl subdomain ingress, start an HTTP server inside a sandbox, mint a short-lived authentication token, and access the service over HTTPS.
lead: Bowl lets you expose HTTP services running inside a sandbox on an isolated subdomain (`https://PORT-SANDBOX_ID.SANDBOX_DOMAIN`) without opening guest network ports or exposing credentials to guest code.
---

## Prerequisites

- A Linux host running `bowld` with `--driver firecracker`.
- A guest rootfs image (`IMAGE_REF`) that boots `bowl-agent` and includes `python3` (or another HTTP server binary).
- A wildcard DNS record (`*.SANDBOX_DOMAIN`) pointing to your Bowl host and a matching wildcard TLS certificate (`TLS_CERT_PATH` and `TLS_KEY_PATH`).

> [!TIP]
> For local development without TLS certificates, you can temporarily set `ingress.allow_insecure: true`, `ingress.addr: "127.0.0.1:8443"`, and `ingress.sandbox_domain: "localhost"`, then send requests with `curl --resolve` over `http://`. Never enable `ingress.allow_insecure: true` in production.

## Enable ingress in `bowl.yaml`

Add an `ingress` block to your `bowl.yaml` configuration file:

```yaml
ingress:
  addr: ":443"
  sandbox_domain: "SANDBOX_DOMAIN"
  tls_cert: "TLS_CERT_PATH"
  tls_key: "TLS_KEY_PATH"
  allow_insecure: false
```

- `SANDBOX_DOMAIN`: Base domain for sandbox subdomains (for example, `sandboxes.example.com`).
- `TLS_CERT_PATH`: Path to the PEM-encoded wildcard TLS certificate for `*.SANDBOX_DOMAIN`.
- `TLS_KEY_PATH`: Path to the PEM-encoded private key for that certificate.

Restart `bowld` and verify ingress is active:

```bash
bowl health
```

Confirm the output reports `INGRESS true` and your configured `SANDBOX_DOMAIN`:

```text
STATUS          ok
DRIVER          firecracker
DATABASE        ok
EGRESS          true
INGRESS         true
SANDBOX_DOMAIN  sandboxes.example.com
```

## Create a sandbox with an exposed port

Create a sandbox named `web-preview` exposing guest port `8080`. Ingress is private by default (`--ingress-public=false`):

```bash
bowl sandbox create \
  --id web-preview \
  --image IMAGE_REF \
  --expose 8080
```

- `IMAGE_REF`: Your Firecracker-compatible OCI image reference containing `bowl-agent` and `python3`.

Verify `EXPOSED_PORTS 8080` and `INGRESS_PUBLIC false` appear in the output.

## Start an HTTP server inside the sandbox

Create an index page and launch Python's built-in HTTP server bound to `127.0.0.1:8080` in the background so `bowl sandbox exec` returns promptly:

```bash
bowl sandbox exec web-preview -- sh -c \
  'mkdir -p /srv/www && printf "<h1>Hello from Bowl</h1>\n" > /srv/www/index.html && nohup python3 -m http.server 8080 --bind 127.0.0.1 --directory /srv/www >/tmp/http.log 2>&1 </dev/null &'
```

Confirm the server is listening locally inside the guest:

```bash
bowl sandbox exec web-preview -- \
  python3 -c 'import urllib.request; print(urllib.request.urlopen("http://127.0.0.1:8080/").read().decode())'
```

The output prints `<h1>Hello from Bowl</h1>`.

## Mint an ingress authentication token

Generate a 15-minute HMAC-SHA256 ingress token for `web-preview`:

```bash
bowl sandbox ingress-token web-preview --ttl 15m
```

The output includes the token and a one-time browser authentication URL:

```text
SANDBOX_ID     web-preview
TOKEN          TOKEN_VALUE
EXPIRES_AT     2026-12-23T07:15:00Z
EXPOSED_PORTS  8080
URL_8080       https://8080-web-preview.sandboxes.example.com/_bowl/auth?token=TOKEN_VALUE
```

## Verify live requests over the subdomain

### Access from `curl` or an API client

Pass the token in the `X-Bowl-Ingress-Token` header:

```bash
curl -fsS \
  -H "X-Bowl-Ingress-Token: TOKEN_VALUE" \
  https://8080-web-preview.SANDBOX_DOMAIN/
```

- `TOKEN_VALUE`: The `TOKEN` value returned by `bowl sandbox ingress-token`.

The output returns the page served by the sandbox:

```text
<h1>Hello from Bowl</h1>
```

Verify that unauthenticated requests are rejected:

```bash
curl -i https://8080-web-preview.SANDBOX_DOMAIN/
```

`bowld` returns HTTP `401 Unauthorized` without reaching the guest service.

### Access from a web browser

Open the `URL_8080` address (`https://8080-web-preview.SANDBOX_DOMAIN/_bowl/auth?token=TOKEN_VALUE`) in your browser. Bowl validates and consumes the one-time token, sets the `HttpOnly; Secure; SameSite=Lax` `__Host-bowl_ingress` cookie for that subdomain, redirects you to `/`, and strips the cookie before forwarding requests to `127.0.0.1:8080` inside the sandbox.

> [!IMPORTANT]
> `bowld` holds ingress routes in memory. If you restart `bowld`, active sandboxes stop and their ingress routes clear until you create new sandboxes.

## Clean up

Remove the sandbox when finished:

```bash
bowl sandbox rm web-preview
```

Removing the sandbox immediately unregisters its ingress route.

## Next steps

- Review TLS, SNI, WebSocket origin checks, and rate limits in [Ingress routing](/docs/features/ingress/).
- Configure production TLS and wildcard DNS in [Production deployment](/docs/deployment/).
- Learn how to protect external API calls from the same sandbox in [Call external APIs with egress secret injection](/docs/tutorials/egress-secrets/).
