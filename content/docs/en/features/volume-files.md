---
title: Host file access and mounts
description: Read, write, and delete volume files cross-platform with bowl volume fs, or mount a volume branch to a local Linux directory with FUSE.
lead: Inspect and modify volume files directly from the host without starting a sandbox, using cross-platform bowl volume fs commands or Linux FUSE mounts.
---

## Choose between volume fs and FUSE mount

Bowl offers two ways to interact with volume files from the host:

| Method | Platform support | Best for |
| --- | --- | --- |
| **`bowl volume fs`** | Linux, macOS, and any host with `bowl` | Reading single files, listing directories, uploading seed files, scripting, and working in mock mode. |
| **`bowl volume mount`** | Linux only (`/dev/fuse` + `fusermount3`) | Opening a volume branch with local editors, compilers, `rsync`, `git`, or host test runners as a standard POSIX directory. |

## Access files cross-platform with bowl volume fs

The `bowl volume fs` subcommands operate over the `/v1/` control API and work on every operating system.

### Read files and metadata

Read commands require `--ref` (a branch name, tag name, or commit ID):

```bash
bowl volume fs ls VOLUME_ID /workspace --ref main
bowl volume fs stat VOLUME_ID /workspace/app.py --ref main
bowl volume fs cat VOLUME_ID /workspace/app.py --ref main
```

Replace `VOLUME_ID` with your volume ID from `bowl volume ls`.

### Write and delete files

Write and delete commands require `--branch` and write directly into that branch's persistent upper layer.

Write a local file into a volume with explicit octal permissions (`--mode`, default `0644`):

```bash
bowl volume fs write VOLUME_ID /workspace/config.yaml \
  --branch main --mode 0644 -f ./local-config.yaml
```

Pipe data from stdin by omitting `-f`:

```bash
printf 'hello from host\n' | \
  bowl volume fs write VOLUME_ID /workspace/hello.txt --branch main
```

Remove a file or path from a branch:

```bash
bowl volume fs rm VOLUME_ID /workspace/hello.txt --branch main
```

To persist host edits as an immutable snapshot, commit the branch afterward:

```bash
bowl volume commit VOLUME_ID --branch main -m "Update workspace files" --wait
```

> [!IMPORTANT]
> `bowl volume fs write` and `bowl volume fs rm` fail with `mount_active` (`409`) if the target branch currently has an active read-write mount (either a running sandbox or a read-write FUSE mount).

## Mount a branch locally on Linux with FUSE

On Linux hosts with `/dev/fuse` and `fusermount3` (or `fusermount`), `bowl volume mount` mounts a volume branch or subdirectory onto a local mountpoint with full POSIX semantics—including permissions, symlinks, hard links, extended attributes (`xattrs`), `fsync`, and `statfs` reporting volume quotas.

### Prerequisites

- Linux host with `/dev/fuse` and `fuse3` (`fusermount3`) installed.
- An existing empty directory for the mountpoint.
- For read-write mounts, no other running sandbox or read-write FUSE mount attached to the same branch.

### Mount and edit a branch

1. Create an empty mountpoint directory:

```bash
mkdir -p /mnt/bowl-work
```

2. Mount the branch in the foreground. Pass `--wait` if the branch's head commit cache might still be building:

```bash
bowl volume mount VOLUME_ID /mnt/bowl-work --branch main --wait
```

Optional flags:

- `--subpath PATH`: Mount only a subdirectory of the volume (defaults to `/`).
- `--ro`: Mount read-only. Multiple read-only mounts can share the same branch concurrently.

3. In another terminal, read or modify files under `/mnt/bowl-work` using normal host tools (`ls`, `cp`, `git`, or your editor).

4. When finished, press **Ctrl+C** in the mount terminal (or send `SIGTERM`) to unmount cleanly and release the mount lease.

5. Optional: Commit your edits into a new immutable snapshot:

```bash
bowl volume commit VOLUME_ID --branch main -m "Host FUSE edits" --wait
```

> [!NOTE]
> `bowl volume mount` sets `AllowOther: false`, so the mounted directory is accessible only to the user who ran `bowl volume mount`.

## Inspect active mounts and leases

Every FUSE mount (and running sandbox) holds a lease tracked by `bowld` with automatic heartbeats. `bowl volume mount` uses a built-in `60s` lease TTL, while sandbox mount leases use `sandbox.lease_ttl` (also `60s` by default).

To list active mounts on a volume:

```bash
bowl volume mounts VOLUME_ID
```

Key lease rules:

- Only **one** read-write mount can attach to a branch at a time. Attempting a second read-write mount, a `volume fs write/rm`, a `volume commit`, or a `volume merge` into that branch returns `mount_active` (`409`).
- Multiple read-only mounts (`--ro`) can attach to the same branch at the same time.
- If a FUSE mount process crashes without unmounting cleanly, `bowld` automatically expires its lease after the `60s` lease TTL.

## Next steps

- Manage branches, tags, diffs, and merges in [Volumes and version control](/docs/features/volumes/).
- Learn how sandboxes boot from `rootfs` volumes in [Sandboxes](/docs/features/sandboxes/).
- Tune FUSE slow-operation logging thresholds in [Monitoring and maintenance](/docs/operations/monitoring/).
