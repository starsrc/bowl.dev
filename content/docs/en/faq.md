---
title: Frequently asked questions
description: Answers to common setup, runtime, storage, and networking questions for Bowl.
lead: Find answers to common errors and operational questions encountered when installing, running, and troubleshooting Bowl.
---

## Installation and platform support

### Why does `bowl health` fail with permission denied on `/tmp/bowl/bowld.sock`?

`bowld` creates its Unix domain socket with mode `0600` owned by the user running the daemon. If you started `bowld` with `sudo`, run `bowl` as the same user:

```bash
sudo bowl health
```

Alternatively, configure `listen_addr` on `127.0.0.1` behind an authenticating reverse proxy and point `bowl --host` at that proxy.

### Can you run Bowl on macOS or a server without `/dev/kvm`?

Yes, in `--driver mock` mode. When `driver` is set to `auto` (the default), `bowld` falls back to `mock` automatically on non-Linux hosts or when `firecracker.bin` and `firecracker.kernel_image` aren't set.

In mock mode, you can test images, versioned volumes, `bowl volume fs`, the `/v1/` HTTP API, egress policies, and ingress routing. Real Firecracker microVMs, TAP + eBPF egress isolation, and Linux host FUSE mounts (`bowl volume mount`) require a 64-bit Linux host with `/dev/kvm`, `/dev/net/tun`, and `/dev/fuse`. See [System requirements and limitations](/docs/reference/requirements/) for the full matrix.

### Why does Bowl require PostgreSQL instead of SQLite or S3?

Bowl stores volume commit DAGs, branches, copy-on-write (CoW) layer metadata, image catalogs, egress policies, encrypted secrets, audit logs, and transactional background task queues in PostgreSQL, and stores immutable content blobs and block deltas on local disk (`data_dir`). SQLite and remote S3/OSS object storage backends aren't built into Bowl.

## Sandboxes and lifecycle

### Do you lose files when you run `bowl sandbox rm`?

Volumes outlive sandboxes, and uncommitted writes remain in the branch's persistent upper delta, **but `bowl sandbox rm` doesn't create a commit**. To save a permanent, immutable checkpoint before destroying a sandbox, run `bowl sandbox commit` first:

```bash
bowl sandbox commit SANDBOX_ID -m "save checkpoint" --wait
bowl sandbox rm SANDBOX_ID
```

### What happens to running sandboxes and ingress routes when `bowld` restarts?

During graceful shutdown, `bowld` stops all running sandboxes within `server.shutdown_timeout` (default `15s`). On startup, `bowld` reconciles any database rows left in `running` state to `stopped`.

Because the ingress route table lives in memory, restarting `bowld` clears active ingress routes until you create new sandboxes. Volumes, commits, branches, tags, images, egress policies, secrets, audit logs, and task history persist in PostgreSQL and `data_dir`.

### Why does `bowl sandbox create --volume` fail with a volume kind mismatch?

Only `rootfs` volumes (created with `--kind rootfs --image IMAGE_REF`) can boot a sandbox. `data` volumes are for general-purpose versioned file storage with `bowl volume fs` and `bowl volume mount`, and can't serve as a sandbox root disk.

### Why does `bowl sandbox create` fail with a Unix socket path length error?

Linux `AF_UNIX` sockets have a short path-length limit, so Bowl enforces fewer than 100 bytes for per-sandbox `blk.sock` and `vsock.sock` paths. Keep `data_dir`, `sandbox.work_dir`, `firecracker.chroot_base_dir` (default `/run/bowl/j`), and custom `--id` values short.

## Volumes, commits, and images

### Why does `bowl volume fs write`, `commit`, or `merge` fail with `mount_active`?

HTTP `409` (`mount_active`) means the target branch currently has an active read-write mount—either a running sandbox or a Linux FUSE mount (`bowl volume mount`). Only one read-write holder can attach to a branch at a time.

- For a running sandbox, take a live snapshot with `bowl sandbox commit SANDBOX_ID` or stop the sandbox with `bowl sandbox rm SANDBOX_ID`.
- For a FUSE mount, stop `bowl volume mount` (send `SIGINT` or `SIGTERM`) or inspect active leases with `bowl volume mounts VOLUME_ID`.

### Why does `bowl sandbox fork` fail with `commit_not_ready`?

When Bowl creates a commit, a background `build_layer_cache` task builds the compressed tree and ext4 metadata cache asynchronously (`status` transitions from `processing` to `success`). Forking without `--commit` requires the source branch's head commit to be in `success` state.

Resolve this in one of three ways:

- Pass `--commit` to `bowl sandbox fork` so Bowl commits and waits automatically.
- Pass `--wait` to `bowl sandbox commit` before forking.
- Wait on an existing commit with `bowl volume wait VOLUME_ID COMMIT_ID`.

### How do you resolve a `quota_exceeded` error?

HTTP `413` (`quota_exceeded`, POSIX `EDQUOT`) occurs when a write exceeds a volume's `max_bytes` (default `16 GiB`) or `max_files` (`0` means unlimited) quota. Increase the quota with `bowl volume quota`:

```bash
bowl volume quota VOLUME_ID --max-bytes 34359738368 --max-files 0
```

- `VOLUME_ID`: The ID of the volume returned by `bowl volume ls`.

### Why can't you pull from a private OCI registry?

Open Container Initiative (OCI) image pulls use anonymous authentication only; private registry credentials and tokens aren't implemented. For internal images on a private network, mirror them to an unauthenticated local registry (set `oci.insecure: true` only for plain HTTP registries on a trusted local network).

## Egress and ingress networking

### Why does `bowld` refuse to start with `egress-master-key is required`?

When using the `firecracker` driver with egress enabled, `egress.master_key` (`BOWL_EGRESS_MASTER_KEY`) is mandatory and must be a 64-character hex string (32 bytes) used for AES-256-GCM secret encryption. Generate one with `openssl rand -hex 32` and add it to `bowl.yaml`, or pass `--disable-egress` if you don't need egress controls.

In `mock` mode, `bowld` auto-generates and persists a development key at `<data_dir>/egress.key`.

### Why does `bowl egress secret create` reject a placeholder or missing header?

Bowl enforces two guardrails so secrets aren't leaked accidentally:

- `--placeholder` must be at least 8 characters long.
- Both `--allowed-host` and `--header` are required so the proxy injects real credentials only into explicit HTTP headers on explicit destination hosts.

### Why does `bowl sandbox create --expose 5200` fail?

Port `5200` (or any custom `agent_port` configured on the sandbox) is reserved for `bowl-agent`'s internal `virtio-vsock` control channel and can't be exposed through ingress. Run your guest service on a different port such as `8080`.

## Next steps

- Inspect daemon health and failed background tasks in [Monitoring and maintenance](/docs/operations/monitoring/).
- Ask questions or file a bug report on [Community and support](/docs/community/).
