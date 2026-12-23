---
title: Branch and roll back an AI agent workspace
description: Learn how to checkpoint a Bowl sandbox, fork parallel experiment branches, compare diffs, merge the winner, and roll back failed changes.
lead: When an AI coding agent tries multiple fixes in parallel, Bowl lets you checkpoint a clean baseline, fork independent sandboxes onto new branches in milliseconds, inspect exact diffs, merge the winning branch into `main`, and discard failed experiments.
---

## Prerequisites

- A running `bowld` daemon reachable by `bowl` (`bowl health` returns `STATUS ok`).
- A pulled OCI image reference (`IMAGE_REF`). On Linux with `--driver firecracker`, use an image whose rootfs boots `bowl-agent`. On macOS or non-KVM hosts using `--driver mock`, any pulled image (such as `alpine:latest`) works for control-plane and volume workflows.

> [!NOTE]
> If `bowld` runs as `root` with the default `0600` Unix socket, prefix the `bowl` commands below with `sudo`.

## Create a baseline workspace and commit it

1. Create a sandbox named `agent-main` from your image. Bowl automatically creates a `rootfs` volume with default branch `main`:

   ```bash
   bowl sandbox create \
     --id agent-main \
     --image IMAGE_REF \
     --volume-name agent-workspace
   ```

   - `IMAGE_REF`: An OCI image reference already pulled or pullable from your registry.

   Record the `VOLUME_ID` shown in the output (you can also retrieve it later with `bowl sandbox inspect agent-main`).

2. Seed a project file inside the sandbox:

   ```bash
   bowl sandbox exec agent-main -- sh -c \
     'mkdir -p /workspace && printf "timeout = 5\nretries = 1\n" > /workspace/config.ini'
   ```

3. Take a live crash-consistent snapshot on `main` and wait for the commit cache to finish building:

   ```bash
   bowl sandbox commit agent-main \
     -m "baseline workspace" \
     --wait
   ```

   Passing `--wait` ensures the commit status reaches `success` before you fork child sandboxes from it.

## Fork two parallel experiment branches

Fork `agent-main` onto two independent branches (`exp-a` and `exp-b`). Each fork boots its own isolated sandbox backed by zero-copy storage from the `main` commit:

```bash
bowl sandbox fork agent-main --branch exp-a --id agent-exp-a
bowl sandbox fork agent-main --branch exp-b --id agent-exp-b
```

Verify all three sandboxes are running on separate branches:

```bash
bowl sandbox ls
```

The output looks similar to the following:

```text
ID           STATUS   VOLUME_ID          BRANCH  VCPU  MEM_MIB  CREATED_AT
agent-main   running  vol_01j9example01  main    1     256      2026-12-23T06:40:00Z
agent-exp-a  running  vol_01j9example01  exp-a   1     256      2026-12-23T06:40:05Z
agent-exp-b  running  vol_01j9example01  exp-b   1     256      2026-12-23T06:40:06Z
```

## Run competing changes and commit each branch

1. Apply a clean configuration update in `agent-exp-a` and commit it:

   ```bash
   bowl sandbox exec agent-exp-a -- sh -c \
     'printf "timeout = 15\nretries = 3\n" > /workspace/config.ini && printf "ok\n" > /workspace/tests.txt'
   bowl sandbox commit agent-exp-a \
     -m "increase timeout and retries" \
     --wait
   ```

2. Apply a broken change in `agent-exp-b` and commit it:

   ```bash
   bowl sandbox exec agent-exp-b -- sh -c \
     'printf "timeout = -1\n" > /workspace/config.ini && rm -f /workspace/tests.txt'
   bowl sandbox commit agent-exp-b \
     -m "broken negative timeout" \
     --wait
   ```

## Compare branch diffs from the host

Inspect what each branch changed relative to `main` without booting another VM:

```bash
bowl volume diff VOLUME_ID main exp-a --subpath /workspace
bowl volume diff VOLUME_ID main exp-b --subpath /workspace
```

- `VOLUME_ID`: The `VOLUME_ID` printed when you created `agent-main`.

You can also read files directly from any committed branch using `bowl volume fs cat`:

```bash
bowl volume fs cat VOLUME_ID /workspace/config.ini --ref exp-a
```

The output displays the contents from `exp-a`:

```text
timeout = 15
retries = 3
```

## Merge the winning branch into `main`

Merging into `main` requires that `main` has no active read-write mount and no uncommitted upper writes.

1. Remove the running sandboxes (your committed snapshots remain durable in the volume):

   ```bash
   bowl sandbox rm agent-exp-a
   bowl sandbox rm agent-exp-b
   bowl sandbox rm agent-main
   ```

2. Merge `exp-a` into `main` and wait for the resulting commit cache:

   ```bash
   bowl volume merge VOLUME_ID \
     --target main \
     --source exp-a \
     --message "merge exp-a config fix" \
     --wait
   ```

   If `main` didn't diverge after the baseline commit, Bowl performs a fast-forward merge (pass `--no-ff` to force a merge commit). If two branches modified the same file, `--strategy fail` (the default) returns HTTP `409` listing every conflicting path; you can resolve automatically with `--strategy ours` or `--strategy theirs`, or scope the merge to a directory with `--subpath /workspace`.

3. Verify the commit history and merged file on `main`:

   ```bash
   bowl volume log VOLUME_ID --ref main --limit 5
   bowl volume fs cat VOLUME_ID /workspace/config.ini --ref main
   ```

## Roll back or discard unwanted work

Depending on whether bad writes are committed or uncommitted, Bowl provides two rollback commands:

- **Discard uncommitted writes on a branch** (for example, after a sandbox exited without committing):

  ```bash
  bowl volume branch discard VOLUME_ID main
  ```

- **Reset a branch pointer to an earlier commit or tag**:

  ```bash
  bowl volume branch reset VOLUME_ID main TARGET_COMMIT_ID
  ```

  - `TARGET_COMMIT_ID`: Commit ID from `bowl volume log VOLUME_ID --ref main` (or a tag name). Add `--prune` to reclaim unreachable commits.

## Clean up the losing branch

Remove the experiment branches you no longer need. Deleting unused branches schedules `reclaim_layer` background tasks to free disk space:

```bash
bowl volume branch rm VOLUME_ID exp-b
bowl volume branch rm VOLUME_ID exp-a
```

## Next steps

- Learn all branching, tagging, and merge options in [Volumes and version control](/docs/features/volumes/).
- Edit volume files directly from your host in [Host file access and mounts](/docs/features/volume-files/).
- Explore live sandbox options in [Sandboxes](/docs/features/sandboxes/).
