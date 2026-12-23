---
title: Run your first sandbox
description: Start bowld, pull an OCI image, create and exec inside a sandbox, commit a live snapshot, fork a branch, and inspect volume files from the host.
lead: Walk through a complete Bowl workflow from starting the daemon to snapshotting a running sandbox, forking a parallel branch, and inspecting durable volume files from the host.
---

## Prerequisites

- Bowl installed on Linux or built from source in mock mode. See [Install Bowl](/docs/quickstart/).
- PostgreSQL running and configured in `/etc/bowl/bowl.yaml` or `BOWL_DATABASE_URL`.

> [!IMPORTANT]
> On Linux with `--driver firecracker`, `bowl sandbox create` waits for `bowl-agent` to answer on `virtio-vsock` port `5200` inside the guest VM. Stock container images such as `alpine:latest` don't include `bowl-agent` or a PID 1 init script, so they work out of the box with `--driver mock`, while real Firecracker microVMs require a rootfs image or volume configured to boot `/usr/local/bin/bowl-agent`. See [Sandboxes](/docs/features/sandboxes/) for guest image requirements.

## Start the daemon and check health

1. In your first terminal, start `bowld`. When `/etc/bowl/bowl.yaml` exists, `bowld` loads it automatically:

```bash
sudo bowld
```

If you're testing locally in mock mode from a source build, start `./bin/bowld --data-dir ./data --driver mock` without `sudo` and omit `sudo` from the remaining commands.

2. In a second terminal, verify that the control plane and PostgreSQL connection are healthy:

```bash
sudo bowl health
```

## Pull a base image

Pull `alpine:latest` (or your Firecracker-ready image with `bowl-agent`) into Bowl's local image catalog:

```bash
sudo bowl image pull alpine:latest
```

Confirm that the image is stored locally:

```bash
sudo bowl image ls
```

## Create a sandbox and run a command

Create a sandbox named `demo`. Passing `--image` automatically creates a durable `rootfs` volume on branch `main` and boots the sandbox from it:

```bash
sudo bowl sandbox create --id demo --image alpine:latest
```

Run a command inside the running sandbox:

```bash
sudo bowl sandbox exec demo -- uname -a
```

`bowl sandbox exec` returns the command's stdout, stderr, and exit code directly.

## Commit a live snapshot and fork a branch

1. Create a live, immutable checkpoint of `demo` without stopping it. Pass `--wait` so the CLI waits until the background layer cache finishes building:

```bash
sudo bowl sandbox commit demo -m "initial change" --wait
```

2. Fork a second sandbox `demo-exp` onto a new branch named `exp`. Because the base commit is already ready, `demo-exp` starts with zero-copy storage from the exact same filesystem state while `demo` continues running independently:

```bash
sudo bowl sandbox fork demo --branch exp --id demo-exp
```

3. List active sandboxes to see both `demo` and `demo-exp`:

```bash
sudo bowl sandbox ls
```

## Inspect volume files from the host

Volumes outlive sandboxes and can be inspected from the host without entering a VM.

1. List volumes and note the ID of the volume created for `demo`:

```bash
sudo bowl volume ls
```

2. List files on branch `main` directly from the host:

```bash
sudo bowl volume fs ls VOLUME_ID /etc --ref main
```

Replace `VOLUME_ID` with the volume ID returned by `bowl volume ls`.

On Linux hosts with FUSE (`/dev/fuse` and `fusermount3`), you can also mount a branch to a local directory with `bowl volume mount`. See [Host file access and mounts](/docs/features/volume-files/).

## Clean up

Remove both sandboxes when you finish testing:

```bash
sudo bowl sandbox rm demo-exp
sudo bowl sandbox rm demo
```

> [!WARNING]
> Removing a sandbox doesn't create a commit automatically. Always run `bowl sandbox commit SANDBOX_ID --wait` before `bowl sandbox rm` if you want to save an immutable checkpoint of recent changes.

Your volume and its `main` and `exp` branches remain stored in Bowl. To remove the volume as well, run `sudo bowl volume rm VOLUME_ID`.

## Next steps

- Learn how to tag, diff, and merge branches in [Volumes and version control](/docs/features/volumes/).
- Control outbound traffic and inject API keys safely in [Egress and secret injection](/docs/features/egress/).
- Follow a full multi-branch AI agent workflow in [Branch and roll back an AI agent workspace](/docs/tutorials/agent-branching/).
