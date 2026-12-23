---
title: Release notes
description: Current pre-release status, verified development milestones, and upgrade notes for Bowl.
lead: Track Bowl's current release status, verified repository milestones from git history, and operational upgrade guidance.
---

## Current release status

Bowl is in **pre-1.0 active development** and has **no versioned Git tags (`v*`) or GitHub Releases yet**.

- Recent v2 capabilities live on the `v2/object-store` branch in [starsrc/Bowl](https://github.com/starsrc/Bowl).
- Pre-built release binaries, Docker images, and Helm charts aren't published yet; `install.sh` compiles Bowl from source on Linux.
- By default, `install.sh` checks out `BOWL_REF=main`. To build a specific branch or commit from source, set `BOWL_REF` or pass `BOWL_SRC_DIR` pointing to a local checkout.

## Development milestones

The following chronological summary reflects verified commits on the `v2/object-store` branch through `a67f3bc1`.

### 2026-12-23 — Linux installer and updated documentation (`a67f3bc1`, `b64f5922`)

- Added the one-command Linux installer (`install.sh`) with `--check-only` hardware/kernel preflight checks and automated Go, Firecracker, Jailer, guest `vmlinux` kernel, PostgreSQL, and `/etc/bowl/bowl.yaml` setup.
- Updated English and Chinese repository READMEs with Bowl.dev branding.

### 2026-12-21 — Zero-dependency observability and benchmark runner (`958f365d`, `dc541e4b`, `632cd337`)

- Added structured `log/slog` logging (`json` and `text`), W3C `traceparent` and `X-Request-ID` propagation across HTTP, background tasks, and `bowl-agent`, Prometheus `/metrics` exposition, `/debug/pprof/`, and Go `runtime/trace` flight recorder snapshots (`/debug/flight-recorder`).
- Expanded the benchmark SSH runner with multi-distribution and OpenMPI 5 support.

### 2026-12-20 — Bare-metal benchmarks, block optimizations, FUSE mounts, and unified config (`3ef8ef87`..`e00ad61c`)

- Added the reproducible bare-metal benchmark suite (`pjdfstest`, `fio`, `mdtest`, `juicefs-bench`, `lifecycle`, and `storage`) and captured baseline results.
- Optimized `vhostblk` (netpoller kick waiter, bounded workers, pooled buffers) and `ext4blk` (striped copy-on-write locking, I/O coalescing, optional `O_DIRECT`), added sub-file dirty extent replay on commit, and enabled `FeatureCompatDirIndex` in synthesized ext4 superblocks.
- Added Linux host Filesystem in Userspace (FUSE) volume mounting (`bowl volume mount`), subpath mounts, xattr operations, FUSE HTTP bridge routes, lease management, and POSIX errno mapping.
- Added unified Viper YAML configuration (`bowl.yaml`, `bowl.example.yaml`) shared by `bowld` and `bowl`, and refactored background task scheduling into `control/task`.

### 2026-12-19 — Control plane API, CLI, eBPF egress, and subdomain ingress (`0e781e17`..`a7e101e1`)

- Implemented the stateless `/v1/` HTTP/UDS control plane API, `bowld` daemon, Cobra `bowl` CLI, PostgreSQL sandbox metadata persistence, and ingress token minting (`bowl sandbox ingress-token`).
- Added per-sandbox `/30` TAP interfaces with eBPF TC egress isolation, hardened the L7 egress proxy, AES-256-GCM secret vault, and on-demand TLS MITM secret injection.
- Hardened `vhostblk`, `virtio-vsock`, and Firecracker Jailer integration, and added the subdomain-isolated vsock ingress reverse proxy.

### 2026-12-15 to 2026-12-19 — v2 clean-slate storage and runtime foundation (`6c23e967`..`d036360b`)

- Built the stateless sharded local object store and PostgreSQL copy-on-write (CoW) POSIX layer store.
- Implemented the unified volume module with Git-like branching, commit DAGs, tags, diffs, three-way merges, persistent branch upper layers, quotas, and `ext4blk` CoW block devices.
- Added multi-arch Open Container Initiative (OCI) image pulling with ChainID deduplication and synchronous pruning, along with the sandbox runtime.

## Upgrade and compatibility notes

When upgrading `bowld`, `bowl`, and `bowl-agent` from a newer commit:

1. **Back up before upgrading**: Take a `pg_dump` backup of PostgreSQL and copy `data_dir` and `/etc/bowl/bowl.yaml`. Keep `egress.master_key` intact; losing it makes existing encrypted egress secrets undecryptable.
2. **Expect sandbox and ingress interruption**: Stopping `bowld` gracefully shuts down active sandboxes (within `server.shutdown_timeout`) and clears in-memory ingress routes. Commit any unsaved sandbox work with `bowl sandbox commit` before stopping `bowld`.
3. **Replace all three binaries**: Rebuild and replace `bowld`, `bowl`, and `bowl-agent` (inside your guest rootfs images when agent protocol changes occur) together.
4. **Automatic database migrations**: Starting the updated `bowld` automatically runs forward SQL migrations across all six modules (`layer`, `volume`, `oci`, `control/task`, `sandbox/egress`, and `sandbox`).

## Next steps

- Review full backup, restore, and monitoring steps in [Monitoring and maintenance](/docs/operations/monitoring/).
- Build the latest commit from source in [Build from source and contribute](/docs/development/).
