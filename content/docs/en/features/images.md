---
title: Images
description: Pull, inspect, tag, remove, and prune OCI container images in Bowl's deduplicated local image catalog.
lead: Bowl uses standard Open Container Initiative (OCI) container images as read-only baselines for sandbox root filesystems, with automatic layer deduplication across images.
---

## How Bowl stores images

When you pull an OCI image, `bowld` fetches the manifest and compressed layers (`gzip`, `zstd`, or uncompressed tar), verifies layer digests, and unpacks each layer into Bowl's copy-on-write POSIX layer store. Layers are deduplicated by their OCI `ChainID`, so pulling multiple images that share a base layer stores that layer only once on disk.

All image operations live under `bowl image` (alias `bowl img`).

> [!NOTE]
> `bowl image pull` currently supports anonymous OCI registries only. Private registry credentials aren't implemented yet.

## Pull an image

To pull an image by tag or digest:

```bash
bowl image pull alpine:latest
```

To pull a specific platform or control whether Bowl re-fetches an existing image, pass `--platform` and `--policy`:

```bash
bowl image pull ubuntu:24.04 --platform linux/amd64 --policy if_not_present
```

| Flag | Values | Behavior |
| --- | --- | --- |
| `--platform` | `os/arch` or `os/arch/variant` | Overrides `oci.default_platform` (defaults to the host OS and architecture). |
| `--policy` | `if_not_present` (default), `always` | `if_not_present` reuses a matching local image; `always` fetches fresh metadata from the registry. |

### Allow plain HTTP registries in local testing

By default, Bowl requires HTTPS when pulling from OCI registries. If you run a local plaintext HTTP registry for development, start `bowld` with `oci.insecure: true` in `bowl.yaml` (or `--oci-insecure`). Avoid enabling `oci.insecure` in production.

## List and inspect images

To list all images in the local catalog:

```bash
bowl image ls
```

To view full details for an image—including its digest, platform, OCI config, unpacked layer chain, and disk usage—run `inspect`:

```bash
bowl image inspect alpine:latest
```

If you pulled multiple architectures for the same reference, pass `--platform` to select one:

```bash
bowl image inspect ubuntu:24.04 --platform linux/arm64
```

## Manage tags

You can assign additional local tags to any stored image digest without pulling it again:

```bash
bowl image tag IMAGE_DIGEST my-base:v1
```

Replace `IMAGE_DIGEST` with the digest shown by `bowl image ls` or `bowl image inspect`. Pass `--platform` if the digest exists for multiple platforms.

To list all local tags:

```bash
bowl image tags
```

## Remove and prune unused images

To remove a tag or image reference from the catalog:

```bash
bowl image rm my-base:v1
```

If an image has multiple tags or you want to remove an image forcefully, pass `-f` (`--force`):

```bash
bowl image rm alpine:latest --force
```

Removing a tag doesn't delete layers that active volumes still reference. To reclaim unreferenced images and layers across the catalog, run `prune` (or `bowl gc`, which currently runs coordinated image pruning):

```bash
bowl image prune
```

To run system-wide garbage collection:

```bash
bowl gc
```

## Next steps

- Create versioned root filesystems from pulled images in [Volumes and version control](/docs/features/volumes/).
- Boot microVMs directly from an image in [Sandboxes](/docs/features/sandboxes/).
- Look up every image subcommand and flag in the [CLI reference](/docs/reference/cli/).
