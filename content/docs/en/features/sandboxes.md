---
title: Sandboxes
description: Create, execute commands in, hot-commit, fork, and remove isolated Bowl sandboxes on Firecracker or mock drivers.
lead: Sandboxes are isolated microVM runtimes booted from rootfs volume branches, with fast command execution, live crash-consistent commits, and zero-copy branching forks.
---

## How sandboxes work

A sandbox pairs compute resources (`--vcpu` and `--mem`) with a `rootfs` volume branch.

- **On Linux (`--driver firecracker`)**: `bowld` attaches the volume branch as a copy-on-write `ext4` disk over `vhost-user-blk`, boots a Firecracker microVM (optionally inside Firecracker `jailer`), and communicates with `bowl-agent` inside the guest over `virtio-vsock` port `5200`.
- **On macOS or non-KVM hosts (`--driver mock`)**: When `driver` is `auto`, `bowld` falls back to an in-process mock runtime so you can test lifecycle APIs, volume commits, and forks without Linux KVM.

All sandbox commands live under `bowl sandbox` (alias `bowl sb`).

> [!IMPORTANT]
> Real Firecracker sandboxes require the guest `rootfs` to start `/usr/local/bin/bowl-agent` at boot (for example, through a PID 1 init script that mounts `/proc`, `/sys`, and `/dev`, brings up `lo`, and executes `/usr/local/bin/bowl-agent`). Stock container images without `bowl-agent` work in `--driver mock` mode, but time out waiting for vsock health checks under `--driver firecracker`. See `tests/benchmark/common/bowl-init.sh` in the Bowl repository for a working guest init script.

## Create a sandbox

You can create a sandbox either from an OCI image (which automatically creates a new `rootfs` volume) or from an existing `rootfs` volume.

### Create from an OCI image

```bash
bowl sandbox create --id agent-1 \
  --image IMAGE_REF \
  --vcpu 2 \
  --mem 1024 \
  -e APP_ENV=staging
```

Replace `IMAGE_REF` with an OCI image reference in your catalog (or a public registry image that Bowl pulls automatically).

### Create from an existing rootfs volume

```bash
bowl sandbox create --id agent-1 \
  --volume VOLUME_ID \
  --branch main \
  --vcpu 2 \
  --mem 1024
```

Only `rootfs` volumes can boot a sandbox—passing a `data` volume fails with a volume kind mismatch. Pass `--ro` to boot the branch read-only (multiple read-only sandboxes can share the same branch concurrently).

### Common creation flags

| Flag | Default | Purpose |
| --- | --- | --- |
| `--id` | auto-generated | Custom sandbox ID. Keep IDs short so Linux Unix socket paths stay under 100 bytes. |
| `--vcpu` | `1` | Number of virtual CPUs allocated to the microVM. |
| `--mem` | `256` | Guest memory in MiB. |
| `--ro` | `false` | Attach the rootfs volume read-only. |
| `--egress-policy` | default-deny | ID of a reusable egress policy to attach. See [Egress and secret injection](/docs/features/egress/). |
| `--expose` | none | Repeatable guest TCP port to expose over ingress (port `5200` is reserved). See [Ingress routing](/docs/features/ingress/). |
| `-e`, `--env` | none | Repeatable `KEY=VALUE` environment variable for guest commands. |

## Run commands inside a sandbox

Execute a single command inside a running sandbox with `bowl sandbox exec`:

```bash
bowl sandbox exec agent-1 --workdir /workspace -- python3 test.py
```

Key `exec` behavior and flags:

- `--workdir PATH`: Working directory inside the guest.
- `-e KEY=VALUE`: Repeatable per-command environment variable.
- `--timeout DURATION`: Maximum runtime (default `30s`). If the command times out, `bowl` exits with code `124`.
- `-i`, `--stdin`: Pipe standard input to the command (also enabled automatically when stdin isn't a TTY).
- Exit codes from the guest command propagate directly as `bowl`'s exit code.

> [!NOTE]
> `bowl sandbox exec` executes one command at a time with buffered stdout and stderr (capped per stream to roughly `11.9 MiB`). Interactive PTY shell sessions (`exec -it`) aren't supported.

When egress is enabled, Bowl automatically sets `HTTP_PROXY`, `HTTPS_PROXY`, `http_proxy`, `https_proxy`, `NO_PROXY`, and `no_proxy` inside `exec` environments (plus `SSL_CERT_FILE`, `NODE_EXTRA_CA_CERTS`, and `REQUESTS_CA_BUNDLE` pointing to `/run/bowl-egress-ca.pem` when secrets are bound). These protected variables override user-supplied values.

## Live commit a running sandbox

Capture a crash-consistent snapshot of a running sandbox without stopping it:

```bash
bowl sandbox commit agent-1 -m "Installed dependencies" --wait
```

During a live commit on Firecracker, `bowl-agent` freezes the guest root filesystem (`FIFREEZE`), `bowld` takes an instant copy-on-write snapshot of the branch delta, and `bowl-agent` immediately thaws (`FITHAW`) so your workload continues running while the commit cache builds in the background.

## Fork a child sandbox onto a new branch

Forking creates a new branch on the same volume and boots a second sandbox from it without copying the underlying disk:

```bash
bowl sandbox fork agent-1 --branch exp-a --id agent-exp-a
```

To snapshot `agent-1`'s live state before forking in one step, add `--commit`:

```bash
bowl sandbox fork agent-1 --branch exp-a --id agent-exp-a \
  --commit -m "Checkpoint before branch"
```

If you omit `--commit`, the source branch's current head commit must already be in `status: success` (otherwise Bowl returns `409 commit_not_ready`). You can also override `--vcpu`, `--mem`, `--ro`, `--egress-policy`, `--expose`, `--ingress-*`, and `-e` on the forked child sandbox.

## Inspect, list, and remove sandboxes

List active running sandboxes (add `-a` or `--all` to include stopped sandboxes recorded in PostgreSQL):

```bash
bowl sandbox ls
bowl sandbox ls --all
```

Inspect a sandbox's status, volume, branch, compute sizing, egress attachment, and exposed ports:

```bash
bowl sandbox inspect agent-1
```

Stop and remove a sandbox:

```bash
bowl sandbox rm agent-1
```

> [!WARNING]
> Removing a sandbox doesn't create an immutable commit automatically. Run `bowl sandbox commit SANDBOX_ID --wait` before `bowl sandbox rm` whenever you want to keep a permanent checkpoint. Restarting `bowld` also stops all active sandboxes and clears in-memory ingress routes.

## Next steps

- Restrict outbound traffic and inject API keys safely in [Egress and secret injection](/docs/features/egress/).
- Expose HTTP servers running inside sandboxes in [Ingress routing](/docs/features/ingress/).
- Walk through a multi-branch agent workflow in [Branch and roll back an AI agent workspace](/docs/tutorials/agent-branching/).
