---
title: Install Bowl
description: Install Bowl on 64-bit Linux using install.sh or build from source in mock mode on macOS and non-KVM hosts.
lead: Install Bowl on a 64-bit Linux host with KVM using the one-line installer, or build from source to run in mock mode on macOS and non-KVM machines.
---

## Choose your installation method

| Method | Best for | Sandbox driver |
| --- | --- | --- |
| **Linux installer (`install.sh`)** | Production and full-featured Linux hosts (`x86_64` or `aarch64`) with `/dev/kvm`. | `firecracker` |
| **Build from source (mock mode)** | Local development on macOS or cloud VMs without nested KVM. | `mock` |

## Prerequisites for Linux with Firecracker

To run real Firecracker sandboxes, eBPF egress isolation, and FUSE volume mounts, your host must meet these requirements:

- 64-bit Linux (`x86_64` or `aarch64`) with kernel `4.14` or newer (`5.10` or newer recommended)
- Hardware virtualization enabled with `/dev/kvm` accessible
- TUN/TAP device support (`/dev/net/tun`) and FUSE support (`/dev/fuse`)
- eBPF syscall support enabled in the kernel
- Package manager: `apt-get`, `dnf`, or `yum`
- Root privileges (`sudo`) for installation and running `bowld` with Firecracker and egress isolation

> [!NOTE]
> Standard multi-tenant cloud VMs often disable nested virtualization (`/dev/kvm`). For real Firecracker microVMs in the cloud, use a bare-metal instance or a VM flavor with nested KVM enabled.

## Option 1: Install on Linux with install.sh

The `install.sh` script checks host compatibility first, installs missing dependencies, compiles `bowld`, `bowl`, and `bowl-agent` from source, configures PostgreSQL, and writes `/etc/bowl/bowl.yaml`.

### Check host compatibility first

To verify that your host has KVM, TUN/TAP, FUSE, and eBPF support without modifying the system, run the pre-flight check:

```bash
curl -fsSL https://raw.githubusercontent.com/starsrc/Bowl/main/install.sh | \
  bash -s -- --check-only
```

If a check fails, the script exits before installing anything and reports which kernel feature or device is missing.

### Run the installer

On your Linux host, run the installer:

```bash
curl -fsSL https://raw.githubusercontent.com/starsrc/Bowl/main/install.sh | bash
```

The installer performs these steps:

1. Verifies OS, architecture, kernel version, `/dev/kvm`, `/dev/net/tun`, `/dev/fuse`, and eBPF support.
2. Installs missing system packages (`curl`, `tar`, `openssl`, `git`, `ca-certificates`, `fuse3`, and `postgresql` unless `BOWL_DATABASE_URL` is set).
3. Installs Go `1.26.5` (or newer) into `/usr/local/go`.
4. Downloads Firecracker `v1.11.0` and `jailer` into `/usr/local/bin/`, and downloads an uncompressed `vmlinux-6.1.*` guest kernel to `/var/lib/bowl/vmlinux`.
5. Initializes local PostgreSQL with a `bowl` role and database (skipped if you provide `BOWL_DATABASE_URL`).
6. Builds and installs `bowld`, `bowl`, and `bowl-agent` into `/usr/local/bin/`.
7. Prepares `/var/lib/bowl/data` and writes `/etc/bowl/bowl.yaml` with `driver: "firecracker"` and a generated `egress.master_key`. If `/etc/bowl/bowl.yaml` already exists, the installer preserves it.

> [!IMPORTANT]
> `install.sh` clones and compiles from source and defaults `BOWL_REF` to `main`. To install from a specific branch or local checkout, set `BOWL_REF` or `BOWL_SRC_DIR` before running the script.

### Installer environment overrides

To customize paths, versions, or an external PostgreSQL instance, set any of these environment variables when invoking `install.sh`:

| Environment variable | Default | Purpose |
| --- | --- | --- |
| `BOWL_DATABASE_URL` | *(local PostgreSQL)* | Connect to an existing PostgreSQL database and skip local PostgreSQL setup. |
| `BOWL_SRC_DIR` | *(clone from GitHub)* | Build from an existing local repository checkout instead of cloning. |
| `BOWL_REPO_URL` | `https://github.com/starsrc/Bowl.git` | Git repository URL to clone. |
| `BOWL_REF` | `main` | Git branch, tag, or commit to build. |
| `BOWL_BIN_DIR` | `/usr/local/bin` | Target directory for `bowld`, `bowl`, and `bowl-agent`. |
| `BOWL_DATA_DIR` | `/var/lib/bowl/data` | Object and block storage directory written to `bowl.yaml`. |
| `BOWL_KERNEL_IMAGE` | `/var/lib/bowl/vmlinux` | Destination path for the downloaded guest kernel. |
| `BOWL_CONFIG_FILE` | `/etc/bowl/bowl.yaml` | Target configuration file path. |
| `BOWL_GO_VERSION` | `1.26.5` | Minimum Go toolchain version to install. |
| `BOWL_FIRECRACKER_VERSION` | `v1.11.0` | Firecracker and Jailer release version to download. |

For example, to install using an existing PostgreSQL database:

```bash
curl -fsSL https://raw.githubusercontent.com/starsrc/Bowl/main/install.sh | \
  BOWL_DATABASE_URL="postgres://bowl:PASSWORD@DB_HOST:5432/bowl?sslmode=require" \
  bash
```

Replace `PASSWORD` and `DB_HOST` with your PostgreSQL credentials and host address.

## Option 2: Build from source or run in mock mode

If you use macOS, a host without `/dev/kvm`, or want to build from a local checkout, compile Bowl directly with Go `1.26.5` and a reachable PostgreSQL instance.

1. Clone the repository and enter the directory:

```bash
git clone https://github.com/starsrc/Bowl.git
cd Bowl
```

2. Build the host binaries:

```bash
go build -o ./bin/bowld ./cmd/bowld
go build -o ./bin/bowl ./cmd/bowl
```

3. Optional: Cross-compile the static Linux guest agent if you plan to build custom Firecracker rootfs images:

```bash
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 \
  go build -o ./bin/bowl-agent ./cmd/bowl-agent
```

4. Export your PostgreSQL connection string and start `bowld` in mock mode:

```bash
export BOWL_DATABASE_URL="postgres://bowl:bowl@127.0.0.1:5432/bowl?sslmode=disable"
export BOWL_EGRESS_MASTER_KEY="$(openssl rand -hex 32)"
./bin/bowld --data-dir ./data --driver mock
```

In `--driver mock` mode, setting `BOWL_EGRESS_MASTER_KEY` is optional—if you omit it, `bowld` generates and saves a development key at `./data/egress.key` (`0600`).

## Verify your installation

In a second terminal, check that `bowl` can reach `bowld`:

```bash
sudo bowl health
```

If you built from source and run `bowld` as your current user, run `./bin/bowl health` without `sudo`.

The output looks similar to the following:

```text
STATUS   ok
DRIVER   firecracker
DATABASE ok
```

> [!TIP]
> `bowld` sets permissions `0600` on `/tmp/bowl/bowld.sock`. Always run `bowl` as the same user running `bowld` (for example, with `sudo` when `bowld` runs as `root`).

## Next steps

- Follow [Run your first sandbox](/docs/quickstart/first-sandbox/) to pull an image, boot a sandbox, snapshot changes, and fork a branch.
- Read [Production deployment](/docs/deployment/) to configure `systemd`, Jailer hardening, and dedicated storage disks.
