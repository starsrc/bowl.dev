---
title: Build from source and contribute
description: Set up a local Go development environment, build Bowl binaries, run tests, and contribute changes.
lead: Build bowld, bowl, and bowl-agent from source, run the Go test suite against PostgreSQL, and follow the repository's coding and contribution conventions.
---

## Prerequisites

Before building or testing Bowl from source, install the following tools:

- **Go `1.26.5`**: Matches the toolchain version in `go.mod`.
- **PostgreSQL**: Required to run integration tests and `bowld` locally (for example, a local PostgreSQL 16 or 17 instance).
- **`sqlc` `v1.31.1`** (optional): Required only when you modify SQL migrations or queries in `sqlc.yaml`.
- **`ast-grep`** (optional): Required by the repository's `.githooks/pre-commit` hook.

## Clone and build from source

1. Clone the repository and enter the project directory:

   ```bash
   git clone https://github.com/starsrc/Bowl.git
   cd Bowl
   ```

2. Build the host daemon (`bowld`) and CLI (`bowl`):

   ```bash
   go build -o ./bin/bowld ./cmd/bowld
   go build -o ./bin/bowl ./cmd/bowl
   ```

   Because Bowl commits its `vendor/` directory (`vendor/modules.txt`), you can pass `-mod=vendor` to build offline.

3. Optional: Cross-compile a static Linux `bowl-agent` binary for Firecracker guest rootfs images:

   ```bash
   CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o ./bin/bowl-agent ./cmd/bowl-agent
   ```

   Replace `amd64` with `arm64` when targeting 64-bit ARM (`aarch64`) Linux hosts.

## Develop locally with the mock driver

On macOS or any Linux host without `/dev/kvm`, run `bowld` with `--driver mock` against a local PostgreSQL database to develop and test volumes, images, egress policies, ingress routing, and the `/v1/` API.

1. Start PostgreSQL and set `BOWL_DATABASE_URL`:

   ```bash
   export BOWL_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/postgres?sslmode=disable"
   ```

2. Start `bowld` in mock mode:

   ```bash
   ./bin/bowld --data-dir ./data --driver mock
   ```

   In mock mode, `bowld` automatically runs database migrations on startup and persists a development egress master key at `./data/egress.key`.

3. In another terminal, verify the local daemon with `./bin/bowl health`:

   ```bash
   ./bin/bowl health
   ```

## Run tests and regenerate SQL queries

### Go test suite

Most integration tests use PostgreSQL when `BOWL_TEST_DATABASE_URL` is set. Export the connection URL and run the full suite:

```bash
export BOWL_TEST_DATABASE_URL="postgres://postgres:postgres@127.0.0.1:5432/postgres?sslmode=disable"
go test ./...
```

### Regenerate `sqlc` packages

Bowl uses `sqlc` across six database modules (`layer`, `volume`, `oci`, `control/task`, `sandbox/egress`, and `sandbox`), all configured in `sqlc.yaml`. Whenever you edit a migration or SQL query file under `internal/**/metadata/sql/`, regenerate the Go packages:

```bash
sqlc generate
```

## Repository structure

| Path | Purpose |
| --- | --- |
| `cmd/bowld` | Daemon entrypoint, configuration validation, driver wiring, and observability server |
| `cmd/bowl` | Cobra CLI commands, exit code mapping, and output formatters |
| `cmd/bowl-agent` | Guest `virtio-vsock` RPC server and ingress bridge |
| `internal/config` | Unified `bowl.yaml`, environment variable, and flag loader |
| `internal/objectstore` | Sharded local immutable object store |
| `internal/layer` | PostgreSQL copy-on-write (CoW) POSIX layer store |
| `internal/oci` | Multi-arch Open Container Initiative (OCI) image pull, catalog, and prune |
| `internal/volume` | Volumes, commit DAG, branches, tags, diff, merge, quotas, `ext4blk`, and mount sessions |
| `internal/sandbox` | Sandbox lifecycle, Firecracker/Jailer/mock drivers, `vhostblk`, egress, and ingress |
| `internal/control` | `/v1/` HTTP API server, background task scheduler, DTOs, and internal Go client |
| `internal/mount` | Linux Filesystem in Userspace (FUSE) runtime (`go-fuse/v2`) |
| `internal/obs` | Structured `slog` logging, W3C `traceparent`, Prometheus metrics, and flight recorder |
| `tests/benchmark` | Reproducible bare-metal benchmark suite |

## Contribution guidelines

Bowl doesn't have a standalone `CONTRIBUTING.md` file yet, so follow these repository conventions when submitting pull requests to [starsrc/Bowl](https://github.com/starsrc/Bowl):

- **Keep changes focused**: Follow YAGNI (You Aren't Gonna Need It) and KISS (Keep It Simple, Stupid). Prefer small, targeted pull requests with tests covering the behavior you change.
- **Enable the repository pre-commit hook**: Bowl includes `.githooks/pre-commit`, which uses `ast-grep` (`.githooks/nocomments.yml`) to enforce zero comments in `.go` files. Enable it before committing:

  ```bash
  git config core.hooksPath .githooks
  ```

- **Verify before opening a pull request**: Run `go test ./...` (and `sqlc generate` if you changed SQL files) and make sure `git status` is clean.
- **Open an issue for larger changes**: Before starting a major feature or architectural change, open an issue on [GitHub Issues](https://github.com/starsrc/Bowl/issues) to discuss scope and design.

## Next steps

- Join discussions or report bugs on [Community and support](/docs/community/).
- Review recent engineering milestones in the [Release notes](/docs/release-notes/).
