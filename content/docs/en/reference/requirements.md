---
title: System requirements and limitations
description: Supported operating systems, hardware prerequisites, software dependencies, and current limitations for Bowl.
lead: Review host hardware, kernel, and software requirements before deploying Bowl, along with current platform and product limitations.
---

## Host platform compatibility

Bowl's full Firecracker sandbox runtime, TAP + eBPF egress isolation, and host Filesystem in Userspace (FUSE) mounts run on 64-bit Linux only. On macOS and Linux hosts without KVM, you can run `--driver mock` to develop and test the control plane, volumes, images, and API.

| Capability | Linux (`x86_64` / `aarch64`) with KVM | macOS or non-KVM Linux (`--driver mock`) |
| --- | --- | --- |
| Control plane (`bowld`) and CLI (`bowl`) | Supported | Supported |
| Open Container Initiative (OCI) image pull, tag, and prune | Supported | Supported |
| Versioned volumes (branches, commits, tags, diff, merge, quotas) | Supported | Supported |
| Host file commands (`bowl volume fs`) | Supported | Supported |
| Host FUSE mount (`bowl volume mount`) | Supported (requires `/dev/fuse` and `fusermount3`) | Not supported |
| Real Firecracker microVM sandboxes | Supported (requires `/dev/kvm`) | Mock VMM only |
| Linux TAP + eBPF TC egress isolation | Supported (requires `/dev/net/tun` and BPF) | Loopback proxy only |
| Subdomain ingress routing | Supported | Supported |

## Linux host prerequisites

To run production Firecracker sandboxes and host FUSE mounts on Linux, your host requires:

- **Architecture**: 64-bit `x86_64` or `aarch64`.
- **Kernel**: Linux `4.14` or newer (`5.10` or newer recommended).
- **Hardware virtualization**: `/dev/kvm` available (Intel VT-x, AMD-V, or ARM virtualization enabled on bare metal or nested-virtualization hosts).
- **Networking**: `/dev/net/tun` available and kernel BPF syscall support (`CONFIG_BPF_SYSCALL`) not disabled.
- **Host FUSE mounts**: `/dev/fuse` and `fuse3` (`fusermount3`, or fallback `fusermount`).
- **Privileges**: Running `bowld` with `--driver firecracker` and egress enabled requires root privileges (or equivalent capabilities including `CAP_NET_ADMIN`, `CAP_BPF`/`CAP_SYS_ADMIN`, and device access to `/dev/kvm` and `/dev/net/tun`) to create TAP interfaces, attach eBPF traffic-control guards, configure TAP sysctls, and invoke Firecracker `jailer`.
- **Package manager (for `install.sh`)**: `apt-get`, `dnf`, or `yum`.

To verify host compatibility without modifying your machine, run the preflight check:

```bash
curl -fsSL https://raw.githubusercontent.com/starsrc/Bowl/main/install.sh | bash -s -- --check-only
```

## Software dependencies

| Dependency | Version / Requirement | Purpose |
| --- | --- | --- |
| PostgreSQL | Reachable PostgreSQL server (bare-metal benchmarks verified on PostgreSQL 16.16; dev harness uses PostgreSQL 17) | Required metadata store for volumes, layers, images, sandboxes, egress policies, encrypted secrets, audit logs, and tasks |
| Go | `1.26.5` | Required to compile `bowld`, `bowl`, and `bowl-agent` from source (installed automatically by `install.sh`) |
| Firecracker and Jailer | `v1.11.0` (default installed by `install.sh`) | MicroVM hypervisor and optional production chroot/cgroup wrapper |
| Guest Linux kernel | Uncompressed `vmlinux` (`6.1.x` downloaded by `install.sh`) | Boot kernel for Firecracker microVMs |
| `fuse3` | `fusermount3` (or `fusermount`) | Required on Linux hosts using `bowl volume mount` |

## Guest rootfs image requirements

Real Firecracker sandboxes boot a `rootfs` volume and wait for `bowl-agent` to answer health checks on `virtio-vsock` port `5200`.

- Standard container images such as `alpine:latest` work in `--driver mock` mode because no guest kernel boots.
- In `--driver firecracker` mode, the guest `rootfs` image must include `/usr/local/bin/bowl-agent` and a PID 1 init script that mounts `/proc`, `/sys`, and `/dev`, brings up `lo`, and executes `bowl-agent` (or you must point `firecracker.kernel_boot_args` at your init binary).

## Current limitations

Keep the following boundaries in mind when planning a Bowl deployment:

- **Single-node control plane**: Bowl doesn't include built-in multi-node clustering or distributed scheduling. Each `bowld` instance manages local storage and local microVMs backed by PostgreSQL.
- **PostgreSQL and local disk only**: PostgreSQL is required for metadata, and local disk (`data_dir`) stores immutable objects and block deltas. SQLite and remote S3/OSS object storage backends aren't built in.
- **No built-in control plane authentication or TLS**: The `/v1/` API defaults to a local `0600` Unix domain socket. If you enable `listen_addr`, put an authenticating TLS reverse proxy in front of it.
- **Anonymous OCI image pulls only**: Pulling images from private registries with Docker credentials or registry tokens isn't implemented.
- **No interactive PTY shell attach**: `bowl sandbox exec` runs a single command with optional stdin piping, buffered stdout and stderr (capped at roughly 11.9 MiB per stream within a 32 MiB frame limit), exit code propagation, and a configurable timeout. Interactive TTY allocation isn't supported.
- **Ephemeral sandboxes and ingress routes on restart**: Restarting `bowld` stops active sandboxes, marks any stale `running` database rows as `stopped`, and clears the in-memory ingress route table. Volumes, commits, branches, tags, images, egress policies, secrets, audit logs, and task history persist.
- **Unix socket path length limit**: Linux `AF_UNIX` path limits require Bowl to enforce fewer than 100 bytes for per-sandbox `blk.sock` and `vsock.sock` paths. Keep `data_dir`, `sandbox.work_dir`, `firecracker.chroot_base_dir`, and custom sandbox IDs short.
- **Reserved guest port**: Port `5200` (or a custom `agent_port`) is reserved for `bowl-agent` control traffic and can't be exposed through ingress.
- **Source-only distribution**: The repository doesn't publish pre-built release binaries, Docker images, Helm charts, or `systemd` unit files. `install.sh` compiles Bowl from source on Linux.
- **No built-in backup CLI**: Back up and restore Bowl using standard PostgreSQL (`pg_dump`) and filesystem (`data_dir` and `bowl.yaml`) procedures.

## Next steps

- Install Bowl on a supported host in [Install Bowl](/docs/quickstart/).
- Harden a single-node host in [Security and hardening](/docs/security/).
