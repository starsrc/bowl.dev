---
title: CLI reference
description: Complete command, flag, and exit code reference for bowl, bowld, and bowl-agent.
lead: Use the bowl command-line client to manage images, versioned volumes, sandboxes, egress rules, and background tasks. This page also documents exit codes and flags for bowld and bowl-agent.
---

## Global flags and transport selection

All `bowl` subcommands accept the following global flags. In command syntax lines on this page, `UPPER_SNAKE_CASE` tokens represent values you provide, and square brackets (`[...]`) indicate optional arguments.

| Flag | Short | Environment variable | Config key | Default | Description |
| --- | --- | --- | --- | --- | --- |
| `--config PATH` | `-c` | `BOWL_CONFIG` | — | Auto-search | Path to the YAML configuration file |
| `--host URL` | — | `BOWL_HOST`, `BOWL_CLIENT_HOST` | `client.host` | `""` | Control plane HTTP or HTTPS base URL (adds `http://` if you omit the scheme) |
| `--socket PATH` | — | `BOWL_SOCKET`, `BOWL_CLIENT_SOCKET` | `client.socket` | `/tmp/bowl/bowld.sock` | Control plane Unix domain socket path |
| `--json` | — | `BOWL_JSON`, `BOWL_CLIENT_JSON` | `client.json` | `false` | Print raw pretty-printed JSON output |
| `--quiet` | `-q` | `BOWL_QUIET`, `BOWL_CLIENT_QUIET` | `client.quiet` | `false` | Print primary IDs or names only |

To choose the control plane transport, `bowl` checks sources in the following order, from highest to lowest precedence:

1. `--host`
2. `--socket`
3. `BOWL_HOST` or `BOWL_CLIENT_HOST`
4. `BOWL_SOCKET` or `BOWL_CLIENT_SOCKET`
5. `client.host` in `bowl.yaml`
6. `client.socket` in `bowl.yaml`
7. `unix_socket` in `bowl.yaml`
8. `/tmp/bowl/bowld.sock`

> [!NOTE]
> `bowl` doesn't include a `version` subcommand or `--version` flag in the current build.

## Exit codes

`bowl` maps API and client errors to consistent process exit codes so scripts can handle failure conditions deterministically.

| Exit code | Meaning |
| --- | --- |
| `0` | Command succeeded |
| `1` | General, server, or network error |
| `2` | Invalid flag, usage error, or invalid input (`HTTP 400`) |
| `3` | Resource not found (`HTTP 404`) |
| `4` | Conflict, resource already exists, active mount, commit not ready, or sandbox not running (`HTTP 409`) |
| `124` | `bowl sandbox exec` timed out |
| `N` | Non-zero guest process exit code propagated by `bowl sandbox exec` |

`bowld` exits with `0` on `--help` or graceful shutdown, `2` on invalid flags or configuration, and `1` on runtime errors.

## System commands

Use system commands to check daemon status and reclaim unused image layers.

| Command | Description |
| --- | --- |
| `bowl health` | Check control plane health, active driver, database pool stats, task counts, active sandboxes, and mount counts |
| `bowl gc` | Run coordinated garbage collection to prune unreferenced images and layers |

## Image commands

Manage Open Container Initiative (OCI) images with `bowl image` (alias `bowl img`). For conceptual guidance and workflows, see [Images](/docs/features/images/).

| Command | Aliases | Flags | Description |
| --- | --- | --- | --- |
| `bowl image pull REF` | — | `--platform OS/ARCH[/VARIANT]`, `--policy if_not_present\|always` | Pull an OCI image from a registry |
| `bowl image ls` | `list` | — | List cached images |
| `bowl image inspect REF` | — | `--platform` | Inspect image metadata, layers, and usage |
| `bowl image tag DIGEST REF` | — | `--platform` | Create or update a local tag for an image digest |
| `bowl image tags` | — | — | List local image tags |
| `bowl image rm REF` | `remove`, `delete` | `--platform`, `-f`/`--force` | Remove a tag or image |
| `bowl image prune` | — | — | Remove unreferenced images and reclaim layers |

## Volume commands

Manage durable `data` and `rootfs` volumes, branches, commits, tags, diffs, merges, host file operations, and Linux Filesystem in Userspace (FUSE) mounts with `bowl volume` (alias `bowl vol`). For detailed workflows, see [Volumes and version control](/docs/features/volumes/) and [Host file access and mounts](/docs/features/volume-files/).

### Core volume lifecycle

| Command | Aliases | Flags | Description |
| --- | --- | --- | --- |
| `bowl volume create` | — | `--id`, `--name`, `--kind data\|rootfs`, `--image`, `--platform`, `--pull-policy if_not_present\|always\|never`, `--branch`, `--max-bytes`, `--max-files`, `-m`/`--message`, `--author`, `--wait` | Create a new `data` or `rootfs` volume |
| `bowl volume ls` | `list` | — | List all volumes |
| `bowl volume inspect VOLUME_ID` | — | — | Inspect volume metadata and quota |
| `bowl volume quota VOLUME_ID` | — | `--max-bytes`, `--max-files` | Update byte and file-count quotas |
| `bowl volume rm VOLUME_ID` | `remove`, `delete` | — | Delete a volume |

### Branches

Use `bowl volume branch` (alias `bowl volume br`) to manage branches on a volume.

| Command | Aliases | Flags | Description |
| --- | --- | --- | --- |
| `bowl volume branch create VOLUME_ID NAME [FROM_REF]` | — | `--from REF` | Create a branch from a commit, tag, or branch |
| `bowl volume branch ls VOLUME_ID` | `list` | — | List branches on a volume |
| `bowl volume branch inspect VOLUME_ID NAME` | — | — | Inspect branch head commit and upper layer status |
| `bowl volume branch reset VOLUME_ID NAME TARGET_REF` | — | `--prune` | Reset a branch to another ref, optionally pruning unreachable commits |
| `bowl volume branch discard VOLUME_ID NAME` | — | — | Discard uncommitted writes in the branch upper layer |
| `bowl volume branch rm VOLUME_ID NAME` | `remove`, `delete` | — | Delete a branch |

### Commits, tags, diffs, and merges

| Command | Aliases | Flags | Description |
| --- | --- | --- | --- |
| `bowl volume commit VOLUME_ID` | — | `--branch`, `--expected-parent`, `-m`/`--message`, `--author`, `--wait` | Snapshot uncommitted branch writes into an immutable commit |
| `bowl volume log VOLUME_ID` | — | `--ref`, `--limit`, `--offset` | Show commit history |
| `bowl volume resolve VOLUME_ID [REF]` | — | `--ref` | Resolve a branch, tag, or commit ID to a commit |
| `bowl volume wait VOLUME_ID COMMIT_ID` | — | — | Wait until a commit's layer cache build completes |
| `bowl volume retry-cache VOLUME_ID COMMIT_ID` | — | `--bypass-dependency`, `--reset-attempts` | Retry a failed commit cache task |
| `bowl volume tag create VOLUME_ID NAME TARGET_REF` | — | `-m`/`--message` | Create a named tag pointing to a commit |
| `bowl volume tag ls VOLUME_ID` | `list` | — | List tags on a volume |
| `bowl volume tag inspect VOLUME_ID NAME` | — | — | Inspect a tag |
| `bowl volume tag rm VOLUME_ID NAME` | `remove`, `delete` | — | Delete a tag |
| `bowl volume diff VOLUME_ID BASE_REF TARGET_REF` | — | `--subpath PATH` | Compare filesystem changes between two refs |
| `bowl volume merge VOLUME_ID` | — | `--target BRANCH`, `--source REF`, `--subpath PATH`, `--strategy fail\|ours\|theirs`, `--no-ff`, `-m`/`--message`, `--author`, `--wait` | Three-way merge a source ref into a target branch |

### Host filesystem and FUSE mounts

| Command | Aliases | Flags | Description |
| --- | --- | --- | --- |
| `bowl volume fs ls VOLUME_ID [PATH]` | `list` | `--ref` (required) | List directory entries |
| `bowl volume fs stat VOLUME_ID PATH` | — | `--ref` (required) | Inspect file or directory attributes |
| `bowl volume fs cat VOLUME_ID PATH` | — | `--ref` (required) | Print file contents to stdout |
| `bowl volume fs write VOLUME_ID PATH` | — | `--branch` (required), `--mode OCTAL` (default `0644`), `-f`/`--file PATH` | Write file contents from stdin or a local file into the branch upper layer |
| `bowl volume fs rm VOLUME_ID PATH` | `remove`, `delete` | `--branch` (required) | Delete a file or directory from the branch upper layer |
| `bowl volume mount VOLUME_ID MOUNTPOINT` | — | `--branch` (default `main`), `--subpath` (default `/`), `--ro`, `--wait` | Mount a volume branch onto a local directory on Linux (runs in the foreground until `SIGINT` or `SIGTERM`) |
| `bowl volume mounts VOLUME_ID` | — | — | List active mount leases for a volume |

## Sandbox commands

Manage isolated microVM sandboxes with `bowl sandbox` (alias `bowl sb`). For lifecycle details, see [Sandboxes](/docs/features/sandboxes/).

| Command | Aliases | Flags | Description |
| --- | --- | --- | --- |
| `bowl sandbox create` | — | `--id`, `--volume`, `--branch`, `--ro`, `--image`, `--volume-name`, `--max-bytes`, `--max-files`, `--vcpu` (default `1`), `--mem` (default `256` MiB), `--egress-policy`, `--expose PORT` (repeatable), `--ingress-public`, `--ingress-max-conns`, `--ingress-max-bytes-per-sec`, `-e`/`--env K=V` (repeatable) | Create and start a sandbox from an existing `rootfs` volume or an OCI image |
| `bowl sandbox ls` | `list` | `-a`/`--all` | List running sandboxes (pass `-a` to include stopped sandboxes) |
| `bowl sandbox inspect SANDBOX_ID` | — | — | Inspect sandbox configuration, runtime state, egress attachment, and ingress summary |
| `bowl sandbox rm SANDBOX_ID` | `remove`, `delete` | — | Stop and remove a sandbox without committing unsaved rootfs writes |
| `bowl sandbox exec SANDBOX_ID -- COMMAND [ARGS...]` | — | `--workdir`, `-e`/`--env K=V` (repeatable), `--timeout` (default `30s`), `-i`/`--stdin` | Execute a command inside a running sandbox |
| `bowl sandbox commit SANDBOX_ID` | — | `-m`/`--message`, `--author`, `--wait` | Freeze the rootfs, take a live snapshot, and thaw without stopping the sandbox |
| `bowl sandbox fork SANDBOX_ID` | — | `--branch` (required), `--id`, `--commit`, `-m`/`--message`, `--author`, `--ro`, `--vcpu`, `--mem`, `--egress-policy`, `--expose PORT` (repeatable), `--ingress-public`, `--ingress-max-conns`, `--ingress-max-bytes-per-sec`, `-e`/`--env K=V` (repeatable) | Fork a sandbox onto a new volume branch |
| `bowl sandbox ingress-token SANDBOX_ID` | — | `--ttl DURATION` (default `15m`) | Mint a short-lived HMAC-SHA256 ingress token and print exposed port URLs |

> [!TIP]
> `bowl sandbox exec` automatically reads standard input when stdin isn't connected to a terminal. Pass `-i` when you want to read stdin explicitly.

## Egress commands

Manage default-deny egress policies, encrypted secrets, and audit logs with `bowl egress`. For setup walkthroughs, see [Egress and secret injection](/docs/features/egress/).

### Egress policies

Use `bowl egress policy` (alias `bowl egress pol`) to manage outbound network policies.

| Command | Aliases | Flags | Description |
| --- | --- | --- | --- |
| `bowl egress policy create` | — | `--id`, `--name`, `--default-action allow\|deny`, `--allow-domain`, `--deny-domain`, `--allow-cidr`, `--deny-cidr`, `--allowed-port`, `--allow-private-ips`, `--secret` | Create an egress policy |
| `bowl egress policy ls` | `list` | — | List egress policies |
| `bowl egress policy inspect POLICY_ID` | — | — | Inspect a policy and its bound secrets |
| `bowl egress policy update POLICY_ID` | — | `--name`, `--default-action`, `--allow-domain`, `--deny-domain`, `--allow-cidr`, `--deny-cidr`, `--allowed-port`, `--allow-private-ips` | Replace the full egress policy definition (omitted optional fields are cleared) |
| `bowl egress policy rm POLICY_ID` | `remove`, `delete` | — | Delete an egress policy |
| `bowl egress policy bind POLICY_ID SECRET_ID` | — | — | Bind a secret to a policy |
| `bowl egress policy unbind POLICY_ID SECRET_ID` | — | — | Unbind a secret from a policy |

### Egress secrets and audit logs

Use `bowl egress secret` (alias `bowl egress sec`) to manage secrets injected at the egress proxy, and `bowl egress audit` to query recorded outbound traffic.

| Command | Aliases | Flags | Description |
| --- | --- | --- | --- |
| `bowl egress secret create` | — | `--id`, `--name`, `--placeholder`, `--value`, `--value-stdin`, `--allowed-host`, `--header` | Create an encrypted secret (placeholder minimum length is 8 characters; `--allowed-host` and `--header` are required) |
| `bowl egress secret ls` | `list` | — | List secrets (metadata only; plaintext values are never returned) |
| `bowl egress secret inspect SECRET_ID` | — | — | Inspect secret metadata |
| `bowl egress secret update SECRET_ID` | — | `--name`, `--placeholder` (required), `--value`, `--value-stdin`, `--allowed-host` (required), `--header` (required) | Update a secret's metadata or value (`--placeholder`, `--allowed-host`, and `--header` are required on every update) |
| `bowl egress secret rm SECRET_ID` | `remove`, `delete` | — | Delete a secret |
| `bowl egress audit` | — | `--sandbox`, `--decision`, `--limit` (default `100`), `--offset` | Query redacted egress audit events |

## Task commands

Inspect and retry background cache-build and layer-reclaim tasks with `bowl task`.

| Command | Aliases | Flags | Description |
| --- | --- | --- | --- |
| `bowl task ls` | `list` | `--module`, `--kind`, `--status`, `--limit`, `--offset` | List background tasks |
| `bowl task inspect TASK_ID` | — | — | Inspect task payload, status, lease, and error details |
| `bowl task logs TASK_ID` | — | `--limit` | View execution attempt logs for a task |
| `bowl task retry TASK_ID` | — | `--bypass-dependency`, `--reset-attempts` | Retry a failed task |

## Daemon and guest agent flags

### `bowld` flags

`bowld` accepts `--config PATH` (environment variable `BOWL_CONFIG`) plus a flag for every configuration key except `firecracker.default_net_rx_rate.*`, `firecracker.default_net_tx_rate.*`, and `client.*`. Pass `--config ""` to disable default config file discovery.

For the full list of `bowld` flags, defaults, and environment variable mappings, see the [Configuration reference](/docs/reference/configuration/).

### `bowl-agent` flags

`bowl-agent` runs inside Firecracker guest microVMs and communicates with `bowld` over `virtio-vsock`.

| Flag | Type | Default | Description |
| --- | --- | --- | --- |
| `--port` | uint | `5200` | Vsock port for the control RPC server (`health`, `bootstrap`, `exec`, `freeze`, `thaw`) |
| `--listen-unix` | string | `""` | Optional Unix domain socket path for local testing |
| `--ingress-port` | uint | `5201` | Vsock port for the guest ingress bridge |
| `--ingress-listen-unix` | string | `""` | Optional Unix domain socket path for local ingress testing |
| `--ca-cert-path` | string | `/run/bowl-egress-ca.pem` | Destination path where `bootstrap` writes the ephemeral egress CA certificate |

## Next steps

- Look up every YAML key and environment variable in the [Configuration reference](/docs/reference/configuration/).
- Automate Bowl over HTTP with the [HTTP API reference](/docs/reference/http-api/).
