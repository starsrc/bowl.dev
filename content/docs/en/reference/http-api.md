---
title: HTTP API reference
description: Control plane /v1/ HTTP API transport, error format, and endpoint index for bowld.
lead: bowld exposes a JSON HTTP API under /v1/ over a local Unix domain socket or an optional TCP listener. Use this reference to call Bowl directly from scripts or backend services.
---

## Transport, tracing, and limits

By default, `bowld` serves the `/v1/` API on a Unix domain socket (`/tmp/bowl/bowld.sock`, mode `0600`). To listen on TCP instead or in addition, configure `listen_addr` in `bowl.yaml`.

- **Authentication**: The `/v1/` API has no built-in authentication or TLS. Keep it on the local Unix socket or place an authenticating TLS reverse proxy in front of `listen_addr`.
- **Request size limit**: JSON request bodies are capped at 16 MiB.
- **Distributed tracing**: Every response echoes W3C `traceparent` and `X-Request-ID` headers. If you send `traceparent` or `X-Request-ID` on a request, `bowld` propagates that trace ID into logs, background tasks, and guest `bowl-agent` calls.
- **Go client note**: Bowl's Go client resides under `internal/control/client` and isn't published as an importable external Go SDK module. External clients can call the `/v1/` HTTP endpoints directly.

To send a request over the default Unix domain socket with `curl`:

```bash
curl --unix-socket /tmp/bowl/bowld.sock http://localhost/v1/health
```

## Error format and status codes

All error responses return a JSON object with an `error` field:

```json
{
  "error": {
    "code": "conflict",
    "message": "merge conflict on target branch",
    "errno": "",
    "conflicts": [
      {
        "path": "/app/config.json",
        "reason": "modify/modify"
      }
    ]
  }
}
```

The `errno` field appears on Filesystem in Userspace (FUSE) bridge errors, and `conflicts` appears on three-way merge conflicts.

| Error code | HTTP status | Meaning |
| --- | --- | --- |
| `invalid_input` | `400` | Malformed JSON, missing required field, or invalid parameter |
| `forbidden` | `403` | Operation disallowed by policy or permissions |
| `not_found` | `404` | Requested resource doesn't exist |
| `conflict` | `409` | State conflict or merge conflict |
| `already_exists` | `409` | Resource ID, name, or tag already exists |
| `mount_active` | `409` | Target branch has an active read-write mount |
| `commit_not_ready` | `409` | Commit layer cache is still building (`status` isn't `success`) |
| `not_running` | `409` | Sandbox isn't in `running` state |
| `quota_exceeded` | `413` | Write exceeds volume `max_bytes` or `max_files` quota |
| `commit_failed` | `422` | Commit cache build failed |
| `integrity_mismatch` | `422` | Digest or integrity check failed |
| `internal` | `500` | Unexpected server error |
| `unsupported` | `501` | Feature unsupported on the active platform or driver |
| `upstream_error` | `502` | Registry, guest agent, or upstream dependency failure |

## System and image endpoints

| Method and path | Status | Request body or query parameters | Description |
| --- | --- | --- | --- |
| `GET /v1/health` | `200` (`503` degraded) | — | Return daemon health, driver, database pool stats, task counts, and active sandbox/mount counts |
| `POST /v1/gc` | `200` | — | Run garbage collection to prune unreferenced images and layers |
| `POST /v1/images/pull` | `200` | `{"ref", "platform?", "policy?"}` | Pull an Open Container Initiative (OCI) image |
| `GET /v1/images` | `200` | — | List cached images |
| `GET /v1/images/inspect` | `200` | `?ref=REF&platform=PLATFORM` | Inspect an image |
| `POST /v1/images/tag` | `200` | `{"digest", "ref", "platform?"}` | Tag an image digest |
| `GET /v1/images/tags` | `200` | — | List image tags |
| `DELETE /v1/images` | `200` | `?ref=REF&platform=PLATFORM&force=BOOL` | Remove a tag or image |
| `POST /v1/images/prune` | `200` | — | Remove unreferenced images |

## Volume endpoints

### Volumes, branches, commits, tags, diffs, and merges

| Method and path | Status | Request body or query parameters | Description |
| --- | --- | --- | --- |
| `POST /v1/volumes` | `201` | `?wait=BOOL`; `{"id?", "name?", "kind?", "image_ref?", "platform?", "pull_policy?", "default_branch?", "quota?", "message?", "author?"}` | Create a `data` or `rootfs` volume |
| `GET /v1/volumes` | `200` | — | List volumes |
| `GET /v1/volumes/{id}` | `200` | — | Inspect a volume |
| `PATCH /v1/volumes/{id}/quota` | `200` | `{"max_bytes", "max_files"}` | Update volume quota |
| `DELETE /v1/volumes/{id}` | `204` | — | Delete a volume |
| `POST /v1/volumes/{id}/branches` | `201` | `{"name", "from_ref"}` | Create a branch |
| `GET /v1/volumes/{id}/branches` | `200` | — | List branches |
| `GET /v1/volumes/{id}/branch` | `200` | `?name=BRANCH` | Inspect a branch |
| `DELETE /v1/volumes/{id}/branch` | `204` | `?name=BRANCH` | Delete a branch |
| `POST /v1/volumes/{id}/branch/reset` | `200` | `{"name", "target_ref", "prune?"}` | Reset a branch to another ref |
| `POST /v1/volumes/{id}/branch/discard` | `200` | `{"name"}` | Discard uncommitted writes in the branch upper layer |
| `POST /v1/volumes/{id}/commit` | `201` | `?wait=BOOL`; `{"branch", "expected_parent?", "message?", "author?"}` | Create a commit from uncommitted branch writes |
| `GET /v1/volumes/{id}/commits/{commit_id}` | `200` | — | Inspect a commit and its cache status |
| `POST /v1/volumes/{id}/commits/{commit_id}/wait` | `200` | — | Block until commit cache status reaches `success` or `failed` |
| `POST /v1/volumes/{id}/commits/{commit_id}/retry-cache` | `200` | `{"bypass_dependency?", "reset_attempts?"}` | Retry a failed commit cache build task |
| `GET /v1/volumes/{id}/log` | `200` | `?ref=REF&limit=N&offset=N` | List commit history |
| `GET /v1/volumes/{id}/resolve` | `200` | `?ref=REF` | Resolve a ref to a commit |
| `POST /v1/volumes/{id}/tags` | `201` | `{"name", "target_ref", "message?"}` | Create a tag |
| `GET /v1/volumes/{id}/tags` | `200` | — | List tags |
| `GET /v1/volumes/{id}/tag` | `200` | `?name=TAG` | Inspect a tag |
| `DELETE /v1/volumes/{id}/tag` | `204` | `?name=TAG` | Delete a tag |
| `GET /v1/volumes/{id}/diff` | `200` | `?base=REF&target=REF&subpath=PATH` | Diff two refs |
| `POST /v1/volumes/{id}/merge` | `200` | `?wait=BOOL`; `{"target_branch", "source_ref", "subpath?", "strategy?", "no_fast_forward?", "message?", "author?"}` | Perform a three-way merge |

### Direct file access and mount leases

| Method and path | Status | Request body or query parameters | Description |
| --- | --- | --- | --- |
| `GET /v1/volumes/{id}/fs/stat` | `200` | `?ref=REF&path=PATH` | Return file or directory attributes |
| `GET /v1/volumes/{id}/fs/ls` | `200` | `?ref=REF&path=PATH` | List directory entries |
| `GET /v1/volumes/{id}/fs/file` | `200` | `?ref=REF&path=PATH` | Download file bytes (`application/octet-stream`) |
| `PUT /v1/volumes/{id}/fs/file` | `204` | `?branch=BRANCH&path=PATH&mode=OCTAL`; raw file bytes | Write a file into the branch upper layer |
| `DELETE /v1/volumes/{id}/fs/path` | `204` | `?branch=BRANCH&path=PATH` | Delete a file or directory from the branch upper layer |
| `GET /v1/volumes/{id}/mounts` | `200` | — | List active mount leases |
| `POST /v1/volumes/{id}/mounts` | `201` | `{"branch?", "subpath?", "mode", "holder_kind?", "holder_id", "ttl_seconds?"}` | Acquire a mount lease |
| `POST /v1/volumes/{id}/mounts/{mount_id}/heartbeat` | `200` | `{"ttl_seconds?"}` | Renew an active mount lease |
| `DELETE /v1/volumes/{id}/mounts/{mount_id}` | `204` | — | Release a mount lease |

For Linux host FUSE mounts, `bowl volume mount` also calls POSIX RPC routes under `/v1/volumes/{id}/mounts/{mount_id}/fs/`: `GET statfs`, `GET lookup`, `GET attr`, `PATCH attr`, `GET readdir`, `GET readlink`, `POST create`, `POST mkdir`, `POST symlink`, `POST mknod`, `POST link`, `POST unlink`, `POST rmdir`, `POST rename`, `GET data` (capped at 32 MiB), `PUT data`, `POST sync`, `GET xattr`, `PUT xattr` (capped at 1 MiB), `DELETE xattr`, and `GET xattrs`.

## Sandbox endpoints

| Method and path | Status | Request body or query parameters | Description |
| --- | --- | --- | --- |
| `POST /v1/sandboxes` | `201` | `CreateSandboxRequest` JSON (accepts `existing` or `new_volume`, compute sizing, `egress_policy_id`, `inline_egress`, `inline_secrets`, `exposed_ports`, `ingress`, `env`) | Create and boot a sandbox |
| `GET /v1/sandboxes` | `200` | `?all=BOOL` | List running sandboxes (or all sandboxes when `all=true`) |
| `GET /v1/sandboxes/{id}` | `200` | — | Inspect a sandbox |
| `DELETE /v1/sandboxes/{id}` | `204` | — | Stop and remove a sandbox |
| `POST /v1/sandboxes/{id}/exec` | `200` | `{"command", "args?", "env?", "workdir?", "stdin?", "timeout_ms?"}` | Execute a command inside the sandbox (`stdin`, `stdout`, and `stderr` are base64-encoded in JSON) |
| `POST /v1/sandboxes/{id}/commit` | `201` | `?wait=BOOL`; `{"message?", "author?"}` | Take a live crash-consistent snapshot of a running sandbox |
| `POST /v1/sandboxes/{id}/fork` | `201` | `ForkSandboxRequest` JSON (`new_branch` required; optional `commit_before_fork`, sizing, egress, ingress, and `env` overrides) | Fork a sandbox onto a new branch |
| `POST /v1/sandboxes/{id}/ingress-token` | `200` | `{"ttl_seconds?"}` | Mint a short-lived HMAC-SHA256 ingress token and return exposed URLs |

> [!NOTE]
> The HTTP API supports `inline_egress` and `inline_secrets` directly on `POST /v1/sandboxes` and `POST /v1/sandboxes/{id}/fork`, in addition to referencing reusable policy IDs with `egress_policy_id`.

## Egress endpoints

| Method and path | Status | Request body or query parameters | Description |
| --- | --- | --- | --- |
| `POST /v1/egress/policies` | `201` | `{"id?", "name", "default_action?", "allow_domains?", "deny_domains?", "allow_cidrs?", "deny_cidrs?", "allowed_ports?", "allow_private_ips?", "secret_ids?"}` | Create an egress policy |
| `GET /v1/egress/policies` | `200` | — | List egress policies |
| `GET /v1/egress/policies/{id}` | `200` | — | Inspect an egress policy |
| `PUT /v1/egress/policies/{id}` | `200` | `{"name", "default_action", "allow_domains?", "deny_domains?", "allow_cidrs?", "deny_cidrs?", "allowed_ports?", "allow_private_ips"}` | Replace an egress policy |
| `DELETE /v1/egress/policies/{id}` | `204` | — | Delete an egress policy |
| `POST /v1/egress/policies/{id}/secrets/{secret_id}` | `204` | — | Bind a secret to a policy |
| `DELETE /v1/egress/policies/{id}/secrets/{secret_id}` | `204` | — | Unbind a secret from a policy |
| `POST /v1/egress/secrets` | `201` | `{"id?", "name", "placeholder", "value", "allowed_hosts", "header_names"}` | Create an encrypted secret |
| `GET /v1/egress/secrets` | `200` | — | List secrets (metadata only) |
| `GET /v1/egress/secrets/{id}` | `200` | — | Inspect a secret (metadata only) |
| `PUT /v1/egress/secrets/{id}` | `200` | `{"name", "placeholder", "value?", "allowed_hosts", "header_names"}` | Update a secret |
| `DELETE /v1/egress/secrets/{id}` | `204` | — | Delete a secret |
| `GET /v1/egress/audit` | `200` | `?sandbox_id=ID&decision=DECISION&limit=N&offset=N` | Query redacted egress audit events |

## Background tasks and async polling

Volume creation, commits, and merges trigger asynchronous `build_layer_cache` background tasks. A commit starts in `processing` status and moves to `success` once its compressed tree and ext4 metadata cache are ready (or `failed` on error).

You can synchronize with cache completion in two ways:

- Pass `?wait=true` on `POST /v1/volumes`, `POST /v1/volumes/{id}/commit`, `POST /v1/volumes/{id}/merge`, or `POST /v1/sandboxes/{id}/commit`.
- Call `POST /v1/volumes/{id}/commits/{commit_id}/wait` or poll `GET /v1/volumes/{id}/commits/{commit_id}` and `GET /v1/tasks/{id}`.

| Method and path | Status | Request body or query parameters | Description |
| --- | --- | --- | --- |
| `GET /v1/tasks` | `200` | `?module=MOD&kind=KIND&status=STATUS&limit=N&offset=N` | List background tasks |
| `GET /v1/tasks/{id}` | `200` | — | Inspect a task |
| `GET /v1/tasks/{id}/logs` | `200` | `?limit=N` | List attempt logs for a task |
| `POST /v1/tasks/{id}/retry` | `200` | `{"bypass_dependency?", "reset_attempts?"}` | Retry a failed task |

## Admin observability endpoints

When you configure `observability.admin_addr`, `bowld` starts a separate unauthenticated admin server with the following endpoints:

| Method and path | Description |
| --- | --- |
| `GET /metrics` | Prometheus text exposition metrics for Go runtime, HTTP, object store, volumes, `vhost-user-blk`, PostgreSQL pool, tasks, sandboxes, egress, and ingress |
| `GET /debug/pprof/` | Standard Go profiling endpoints (`cmdline`, `profile`, `symbol`, and `trace`) |
| `POST /debug/flight-recorder` | Dump a Go `runtime/trace` flight recorder snapshot (`bowl-flight-trace.out`) when `observability.flight_recorder_enabled` is `true` (30-second cooldown) |

## Next steps

- Configure daemon addresses and timeouts in the [Configuration reference](/docs/reference/configuration/).
- Monitor metrics and troubleshoot failed tasks in [Monitoring and maintenance](/docs/operations/monitoring/).
