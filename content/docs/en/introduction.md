---
title: Introduction to Bowl
description: Learn what Bowl is, which problems it solves for AI agents and code runners, and how its four core primitives work together.
lead: Bowl provides isolated microVM sandboxes and Git-like durable disks for AI agents, code runners, and automated workflows in one self-contained control plane and CLI.
---

## Why Bowl

AI agents and automated code runners need isolated environments they can create on demand. Isolation alone isn't enough for real work. You also need files that survive across sandbox restarts, fast snapshots before risky edits, parallel branches for concurrent experiments, and strict control over outbound traffic and credentials.

Standard infrastructure forces a trade-off:

- **Containers** start fast but share a host kernel, which gives you thinner isolation for untrusted code.
- **Traditional VMs** provide strong kernel isolation, but treat disks as opaque blobs that you can't branch, diff, or merge cleanly.
- **Custom stacks** that stitch together a VM runner, copy-on-write storage, an egress firewall, and a secret vault become complex to operate and secure.

Bowl brings these capabilities together behind one daemon (`bowld`), one CLI (`bowl`), one configuration file (`bowl.yaml`), and one `/v1/` HTTP API.

## The four primitives

Every workflow in Bowl builds on four core primitives:

| Primitive | What it is | Primary commands |
| --- | --- | --- |
| **Image** | A standard Open Container Initiative (OCI) image stored with layer deduplication as a read-only starting point for sandbox root filesystems. | `bowl image pull`, `ls`, `tag`, `prune` |
| **Volume** | A durable disk that outlives any sandbox, with branches, commits, tags, diffs, three-way merges, quotas, host file access, and Linux FUSE mounts. | `bowl volume create`, `branch`, `commit`, `diff`, `merge`, `fs`, `mount` |
| **Sandbox** | An isolated Firecracker microVM booted from a volume branch. You can run commands, snapshot changes live, fork child sandboxes onto new branches, or remove and recreate sandboxes without losing volume data. | `bowl sandbox create`, `exec`, `commit`, `fork`, `rm` |
| **Egress and ingress** | Default-deny outbound network policies with proxy-side secret injection (so plaintext credentials never enter the sandbox), plus subdomain routing to exposed guest ports. | `bowl egress policy`, `secret`, `audit`, `bowl sandbox ingress-token` |

Images set the read-only baseline, volumes hold durable state and history, sandboxes execute workloads, and egress and ingress control every byte crossing the sandbox boundary.

## Programs in the Bowl suite

Bowl ships as three small Go binaries:

| Binary | Where it runs | Role |
| --- | --- | --- |
| `bowld` | Host | Runs the `/v1/` control API, background task scheduler, Firecracker or mock sandbox runtime, egress proxy and isolator, ingress reverse proxy, and optional observability server. |
| `bowl` | Host | Command-line client that shares `bowl.yaml` with `bowld` and includes the Linux FUSE host volume mount runtime. |
| `bowl-agent` | Inside each sandbox | Lightweight guest agent that serves command execution, live filesystem freeze and thaw, and the ingress bridge over `virtio-vsock`. |

## Platform scope and current limitations

Before you deploy Bowl, review what the current release supports:

- **Single-host control plane**: `bowld` runs on one host backed by **PostgreSQL** for metadata and a local directory (`data_dir`) for object and block storage. SQLite, S3-compatible remote storage, and multi-node scheduling aren't built in.
- **Linux required for real isolation**: Firecracker microVMs, TAP and eBPF egress isolation, and `bowl volume mount` (FUSE) require 64-bit Linux (`x86_64` or `aarch64`) with KVM (`/dev/kvm`), TUN/TAP (`/dev/net/tun`), and FUSE (`/dev/fuse`).
- **Mock mode for local development**: On macOS or hosts without KVM, `--driver auto` falls back to `--driver mock` so you can test images, volumes, host file operations (`bowl volume fs`), and the `/v1/` API locally.
- **Anonymous OCI pulls**: `bowl image pull` currently supports anonymous registries only.
- **No built-in `/v1/` API authentication**: By default, `bowld` listens on a `0600` local Unix socket (`/tmp/bowl/bowld.sock`). If you enable TCP (`listen_addr`), place it behind a private network or an authenticating TLS reverse proxy.

For the full compatibility matrix, see [System requirements and limitations](/docs/reference/requirements/).

## Next steps

- Read [Core concepts](/docs/introduction/concepts/) to understand how volumes, branches, commits, and sandboxes interact.
- Follow [Install Bowl](/docs/quickstart/) to set up Bowl on Linux or build from source in mock mode.
- Review [Benchmarks](/docs/operations/benchmarks/) for verified POSIX compliance, boot latency, and zero-copy storage measurements.
