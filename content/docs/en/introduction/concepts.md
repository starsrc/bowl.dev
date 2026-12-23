---
title: Core concepts
description: Understand the mental model behind Bowl images, versioned volumes, copy-on-write branches, sandboxes, and network boundaries.
lead: Bowl separates durable filesystem state from compute so you can checkpoint, branch, fork, and destroy sandboxes freely without losing data.
---

## How the four primitives fit together

Think of a Bowl workflow as four stacked layers:

1. You pull an **image** from an OCI registry into Bowl's local deduplicated catalog.
2. You create a **volume** from that image (or as an empty data disk). The volume maintains its own Git-like history of commits, branches, and tags.
3. You boot one or more **sandboxes** from branches of a `rootfs` volume. Each sandbox gets its own kernel and isolated root disk.
4. You attach **egress policies** (and bound secrets) to control outbound traffic, and optionally expose guest HTTP ports with **ingress routing**.

When you remove a sandbox, the underlying volume and its branches stay intact. You can boot a fresh sandbox on the same branch later or inspect its files directly from the host.

## Volumes, commits, and branches

A **volume** is a durable POSIX filesystem with version control built in. Bowl supports two volume kinds:

- **`data` volumes** start empty and store general-purpose files. You can access them from the host using `bowl volume fs` or mount them locally on Linux with `bowl volume mount`, but you can't boot a sandbox from a `data` volume.
- **`rootfs` volumes** start from an OCI image and can be booted as sandbox root filesystems, as well as inspected or mounted from the host.

### Commit DAG and asynchronous caches

Every volume maintains a directed acyclic graph (DAG) of immutable **commits**. Each commit records its parent commit IDs, author, message, and filesystem tree.

When you create a commit, Bowl records the snapshot immediately and schedules a background `build_layer_cache` task to materialize compressed raw and `ext4` metadata caches. A commit moves through these states:

| Status | Meaning |
| --- | --- |
| `processing` | The commit metadata exists, and a background worker is building its layer cache. |
| `success` | The cache is ready. You can boot or fork sandboxes directly from this commit. |
| `failed` | Cache generation failed. Inspect the task with `bowl task ls` and retry with `bowl volume retry-cache`. |

Pass `--wait` to commit or merge commands when you want the CLI to wait until the commit reaches `success`.

### Branches and persistent upper layers

Each **branch** (starting with `main`) points to a base commit and owns a persistent writable upper layer (`base + upper`).

- Any writes from a running sandbox, `bowl volume fs write`, or a read-write FUSE mount land in the branch's writable layer.
- Running a commit freezes that state into a new immutable commit and advances the branch head.
- Only one active read-write mount (either a running sandbox or a read-write `bowl volume mount`) can attach to a branch at a time. Multiple read-only mounts (`--ro`) can share the same branch concurrently.

> [!IMPORTANT]
> Destroying a sandbox with `bowl sandbox rm` doesn't create a commit automatically. To capture an immutable checkpoint that you can fork, diff, or roll back to later, run `bowl sandbox commit` first.

## Sandboxes and guest communication

A **sandbox** binds compute resources (`--vcpu`, `--mem`), a `rootfs` volume branch, and network settings into an isolated runtime.

On Linux with `--driver firecracker`, `bowld`:

- Attaches the volume branch as a copy-on-write `ext4` block device using `vhost-user-blk`.
- Boots a Firecracker microVM (optionally wrapped inside Firecracker `jailer` for chroot and cgroup isolation).
- Communicates with `bowl-agent` inside the guest over `virtio-vsock` port `5200` for command execution (`exec`), environment bootstrap, and live crash-consistent commits (`FIFREEZE` and `FITHAW`).

On macOS or hosts without KVM, `--driver mock` runs an in-process simulated runtime so you can exercise the control plane, volume versioning, and CLI workflows without a Linux VM.

> [!NOTE]
> Sandboxes are ephemeral across `bowld` restarts. Restarting `bowld` stops active sandboxes and clears in-memory ingress routes, while volumes, commits, branches, images, egress policies, and secrets remain persisted in PostgreSQL and `data_dir`.

## Network boundaries

Bowl enforces strict boundaries for both outbound and inbound sandbox traffic:

- **Default-deny egress**: On Linux, each sandbox receives a dedicated `/30` TAP interface guarded by an eBPF traffic-control filter that blocks all traffic except TCP to that sandbox's host-side L7 proxy. Unless you attach a policy allowing specific domains or CIDRs, outbound requests are denied.
- **Proxy-side secret injection**: Instead of placing real API keys inside a sandbox, you store encrypted secrets in Bowl and pass a placeholder token inside the guest. When the sandbox sends a request to an allowed host, the host proxy replaces the placeholder with the real secret inside the configured HTTP header.
- **Subdomain-isolated ingress**: When you expose a guest port (for example, `8080`), Bowl routes `https://8080-SANDBOX_ID.SANDBOX_DOMAIN` over `virtio-vsock` port `5201` to `127.0.0.1:8080` inside the guest. Ingress routes are private by default and require short-lived HMAC tokens.

## Storage and background tasks

`bowld` relies on two storage components and one background task queue:

- **PostgreSQL** stores all metadata: images, layers, volumes, commits, branches, tags, sandboxes, encrypted egress secrets, audit logs, and background tasks. Schema migrations run automatically when `bowld` starts.
- **`data_dir`** stores immutable object blobs (`objects/`), cached `ext4` base images, and per-branch copy-on-write delta files (`blocks/`).
- **Background tasks** (`bowl task`) handle asynchronous work such as building commit caches (`build_layer_cache`) and reclaiming unreferenced layers (`reclaim_layer`).

## Next steps

- Install Bowl on your machine in [Install Bowl](/docs/quickstart/).
- Walk through a complete sandbox and branching session in [Run your first sandbox](/docs/quickstart/first-sandbox/).
- Dive into version control workflows in [Volumes and version control](/docs/features/volumes/).
