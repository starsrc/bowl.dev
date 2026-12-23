---
title: Volumes and version control
description: Create durable data and rootfs volumes, enforce quotas, and manage branches, commits, tags, diffs, and three-way merges in Bowl.
lead: Volumes are durable POSIX filesystems with built-in Git-like version control—branches, immutable commits, tags, diffs, three-way merges, and real-time quotas—managed under bowl volume.
---

## Volume kinds and quotas

Bowl supports two volume kinds (`--kind`):

| Kind | Initial contents | Primary use |
| --- | --- | --- |
| `data` | Empty POSIX filesystem | General-purpose durable storage accessed with `bowl volume fs` or Linux FUSE `bowl volume mount`. Can't boot a sandbox. |
| `rootfs` | Cloned from an OCI image (`--image`) | Bootable sandbox root filesystem (`ext4` synthesized on demand), also accessible with `bowl volume fs` and `bowl volume mount`. |

Every volume enforces real-time storage and file-count limits:

- **`max_bytes`**: Defaults to `16 GiB` (`17179869184` bytes), configurable globally using `volume.default_max_bytes` in `bowl.yaml` or per volume with `--max-bytes`.
- **`max_files`**: Defaults to `0` (unlimited), configurable per volume with `--max-files`.

Exceeding either limit fails the write with HTTP `413` (`quota_exceeded`, POSIX `EDQUOT`).

## Create and manage volumes

To create an empty `data` volume:

```bash
bowl volume create --name workspace --kind data --max-bytes 4294967296
```

To create a `rootfs` volume from an OCI image and wait until its initial commit cache finishes building:

```bash
bowl volume create --name app-root --kind rootfs \
  --image ubuntu:24.04 --pull-policy if_not_present --wait
```

You can also set `--id`, `--branch` (default `main`), `--platform`, `-m`/`--message`, `--author`, and `--max-files` on creation. `--pull-policy` accepts `if_not_present` (default), `always`, or `never`.

To list, inspect, update quotas on, or remove a volume:

```bash
bowl volume ls
bowl volume inspect VOLUME_ID
bowl volume quota VOLUME_ID --max-bytes 34359738368 --max-files 100000
bowl volume rm VOLUME_ID
```

Replace `VOLUME_ID` with the volume ID from `bowl volume ls`.

## Manage branches

Each volume starts with a default branch (`main`). Every branch points to a base commit and keeps a persistent writable upper layer (`base + upper`) for uncommitted changes.

Create a new branch from `main` (or any existing branch, tag, or commit ID):

```bash
bowl volume branch create VOLUME_ID experiment main
```

List and inspect branches on a volume:

```bash
bowl volume branch ls VOLUME_ID
bowl volume branch inspect VOLUME_ID experiment
```

To discard uncommitted upper-layer writes on a branch without moving its commit pointer:

```bash
bowl volume branch discard VOLUME_ID experiment
```

To reset a branch pointer to an earlier commit or ref (this replaces the branch's upper layer; add `--prune` to prune unreachable commits left behind by the reset):

```bash
bowl volume branch reset VOLUME_ID experiment TARGET_REF --prune
```

To remove a branch when you no longer need it:

```bash
bowl volume branch rm VOLUME_ID experiment
```

> [!NOTE]
> `bowl volume branch` also supports the short alias `bowl volume br`.

## Commit changes and inspect history

When you edit files on a branch (using `bowl volume fs write/rm` or a Linux FUSE mount), changes live in the branch's writable upper layer until you commit them into an immutable snapshot:

```bash
bowl volume commit VOLUME_ID --branch main \
  -m "Add configuration files" --author "dev" --wait
```

Optional flags:

- `--expected-parent COMMIT_ID`: Fails with a conflict (`409`) if the branch head moved concurrently.
- `--wait`: Blocks until the asynchronous `build_layer_cache` task finishes and the commit reaches `status: success`.

> [!IMPORTANT]
> You can't run `bowl volume commit` while the target branch has an active read-write mount (either a running sandbox or a read-write `bowl volume mount`). For a running sandbox, use `bowl sandbox commit SANDBOX_ID` instead; for FUSE, unmount first.

### Wait for or retry commit caches

If you committed without `--wait`, you can wait on a specific commit later:

```bash
bowl volume wait VOLUME_ID COMMIT_ID
```

If a commit cache enters `failed` state, inspect the task logs (`bowl task ls`) and retry cache generation:

```bash
bowl volume retry-cache VOLUME_ID COMMIT_ID --reset-attempts
```

### View history and resolve refs

To list commit history from a branch, tag, or commit ID:

```bash
bowl volume log VOLUME_ID --ref main --limit 20
```

To resolve any ref (branch name, tag name, or commit ID) to its concrete commit ID:

```bash
bowl volume resolve VOLUME_ID main
```

## Manage tags

Tags are named, immutable pointers to specific commits—useful for marking verified baselines before agent runs:

```bash
bowl volume tag create VOLUME_ID v1-baseline main -m "Clean test baseline"
bowl volume tag ls VOLUME_ID
bowl volume tag inspect VOLUME_ID v1-baseline
bowl volume tag rm VOLUME_ID v1-baseline
```

## Diff and merge branches

### Compare two refs

To see added, modified, and deleted entries between any two branches, tags, or commits:

```bash
bowl volume diff VOLUME_ID main experiment
```

To restrict the diff to a single directory subtree, pass `--subpath`:

```bash
bowl volume diff VOLUME_ID main experiment --subpath /workspace
```

### Three-way merge

Merge changes from a source ref into a target branch using three-way merge:

```bash
bowl volume merge VOLUME_ID --target main --source experiment \
  -m "Merge passing experiment" --wait
```

Key merge options:

| Flag | Values | Behavior |
| --- | --- | --- |
| `--strategy` | `fail` (default), `ours`, `theirs` | Controls how Bowl handles conflicting paths. `fail` returns HTTP `409` with a structured list of conflicting paths and reasons. |
| `--subpath` | POSIX path | Limits the merge strictly to files under the given subtree. |
| `--no-ff` | boolean | Forces a merge commit even when a fast-forward merge is possible. |
| `--wait` | boolean | Waits until the resulting merge commit cache reaches `success`. |

Before merging, confirm that the target branch has no active read-write mount and no uncommitted upper-layer writes (commit or discard them first).

## Next steps

- Edit and mount volume branches directly from the host in [Host file access and mounts](/docs/features/volume-files/).
- Boot microVMs from `rootfs` volumes in [Sandboxes](/docs/features/sandboxes/).
- Follow a complete branching and merge scenario in [Branch and roll back an AI agent workspace](/docs/tutorials/agent-branching/).
