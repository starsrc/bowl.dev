---
title: Benchmarks
description: Verified bare-metal benchmark results for Bowl POSIX compliance, block I/O, lifecycle latency, and zero-copy storage efficiency, plus instructions to run the suite.
lead: Bowl ships a reproducible benchmark suite in `tests/benchmark/` that compares Bowl Firecracker sandboxes against raw host ext4 on the same cloud disk and measures lifecycle scaling and zero-copy storage efficiency.
---

## Test environment

The baseline results below come from a December 20, 2026 run on a bare-metal host where `/dev/kvm` runs natively without hypervisor noisy-neighbor variance.

| Parameter | Baseline specification |
| --- | --- |
| Host instance | Alibaba Cloud Elastic Bare Metal `ecs.ebmc9i.48xlarge` (`ap-southeast-1c`) |
| CPU and memory | Intel Xeon 6982P-C (192 vCPUs, 3 NUMA nodes, `performance` governor), 377.13 GiB RAM |
| Host OS and kernel | Ubuntu 24.04.5 LTS, Linux `6.8.0-151-generic` (`x86_64`) |
| System disk | 200 GiB ESSD PL1 (OS and PostgreSQL `PGDATA`) |
| Data disk | 2,000 GiB ESSD PL2 (`/dev/nvme1n1`, `100,000 IOPS` and `750 MB/s` cap, `ext4`) |
| Sandbox vs. raw parity | Bowl sandbox (`8 vCPU`, `16,384 MiB` RAM, 64 GiB volume, 1 vhost queue, queue size 256) vs. host ext4 pinned with `taskset -c 0-7` |
| Hypervisor and guest | Firecracker `v1.11.0`, Linux `6.1.102` uncompressed `vmlinux` |
| Software versions | Bowl (`--driver firecracker --disable-egress --task-poll-interval 10ms`), Go `1.26.5`, PostgreSQL `16.16` |
| Benchmark tools | `pjdfstest`, `fio 3.38`, `ior 4.0.0` (`mdtest`), `juicefs 1.2.1` |

Both arms ran sequentially on disjoint directories of the same data disk, with PostgreSQL `PGDATA` isolated on the system disk. Cold read tests dropped the guest page cache first and the host page cache second.

## POSIX compliance (`pjdfstest`)

Bowl passes all 8,799 POSIX filesystem assertions across all 17 `pjdfstest` test groups with zero failures and zero Bowl-only regressions.

| Metric | Raw disk (ext4) | Bowl sandbox (rootfs) | Ratio or delta |
| --- | ---: | ---: | ---: |
| Total scripts | 238 | 238 | 0 |
| Assertions passed | 8,799 | 8,799 | 0 |
| Assertions failed | 0 | 0 | 0 |
| Bowl-only regressions | — | 0 | 0 |
| Total duration (s) | 171.15 | 166.20 | 0.97× |

## Block and filesystem I/O (`fio`)

> [!NOTE]
> By default (`volume.block_direct_io: false`), `bowld` serves guest writes to `active.delta` using host buffered I/O and flushes to disk on `VIRTIO_BLK_T_FLUSH` (`end_fsync=1` or `fdatasync=1`). As a result, guest `O_DIRECT` write tests absorb writes in host RAM before flush, while raw disk `O_DIRECT` hits the cloud disk directly. All cold read tests drop both guest and host page caches first.

### Throughput and peak IOPS

| Workload | Raw MiB/s | Sandbox MiB/s | Sandbox/Raw | Raw IOPS | Sandbox IOPS | Raw P99 (µs) | Sandbox P99 (µs) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Seq read 1M buffered 32 GiB (`psync`, 8j, cold) | 750.76 | 749.56 | 99.8% | 750.8 | 749.6 | 139,460.6 | 43,778.1 |
| Seq write 1M buffered 32 GiB (`psync`, 8j, `end_fsync`) | 750.49 | 1,646.01 | 219.3% | 750.5 | 1,646.0 | 317.4 | 33,816.6 |
| Rand read 4K peak (`O_DIRECT`, QD64×8, cold) | 390.65 | 169.06 | 43.3% | 99,986.1 | 43,258.0 | 9,764.9 | 18,481.2 |
| Rand read 4K peak `io_uring` (`O_DIRECT`, QD64×8) | 390.67 | 172.24 | 44.1% | 99,989.9 | 44,072.1 | 9,502.7 | 18,481.2 |
| Rand RW 4K 70/30 (`O_DIRECT`, QD64×8, `end_fsync`) | 390.63 | 79.45 | 20.3% | 99,981.7 | 20,320.5 | 9,764.9 | 41,156.6 |
| Seq write 1M (`O_DIRECT`, QD32×8, `end_fsync`) | 758.58 | 2,433.33 | 320.8% | 748.4 | 2,423.1 | 459,276.3 | 164,626.4 |
| Rand write 4K peak (`O_DIRECT`, QD64×8, `end_fsync`) | 390.61 | 998.49 | 255.6% | 99,975.8 | 255,591.7 | 9,895.9 | 4,079.6 |

### Single-stream QD1 4K latency

| Workload | Raw IOPS | Sandbox IOPS | Raw mean (µs) | Sandbox mean (µs) | Overhead | Sandbox P50 / P95 / P99 (µs) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Rand read 4K (`O_DIRECT`, QD1×1, cold) | 5,414.1 | 4,751.0 | 182.14 | 202.31 | 1.11× | 193.5 / 284.7 / 553.0 |
| Rand read 4K `io_uring` (`O_DIRECT`, QD1×1) | 5,467.4 | 4,855.5 | 180.23 | 198.41 | 1.10× | 189.4 / 284.7 / 577.5 |
| Rand write 4K (`O_DIRECT`, QD1×1, `end_fsync`) | 10,968.1 | 25,107.4 | 85.53 | 29.84 | 0.35× | 30.3 / 33.5 / 37.1 |
| Rand write 4K durable (`O_DIRECT`, QD1×1, `fdatasync=1`) | 4,209.1 | 20,801.2 | 320.63 | 68.43 | 0.21× | 29.1 / 63.7 / 68.1 |

Key takeaways:

- **Sequential read bandwidth**: Bowl delivers `99.8%` of raw disk bandwidth (`749.56 MiB/s` compared to `750.76 MiB/s`) on cold 32 GiB reads.
- **Single-queue read latency**: Bowl adds `18` to `20 µs` (`1.10×` to `1.11×`) over raw disk on cold 4K random reads.
- **High-queue saturation**: Peak 4K cold random read (`43.3k` to `44.1k IOPS`, `43%` to `44%` of raw) reflects the default single `vhost-user-blk` queue (`vhostblk.num_queues: 1`). See [Performance tuning](/docs/operations/tuning/) for queue configuration options.

## Synthesized file and metadata workloads

### `juicefs bench`

This suite runs `--block-size 1M --big-file-size 1G --small-file-size 128K --small-file-count 100`. Between write and read phases, `juicefs bench` drops page cache inside its execution environment, which flushes host cache on raw disk but only guest cache inside the sandbox.

| Concurrency | Operation | Raw disk | Bowl sandbox | Sandbox/Raw |
| --- | --- | ---: | ---: | ---: |
| `-p 1` | Write big file | 3,415.38 MiB/s | 790.54 MiB/s | 23.1% |
| `-p 1` | Read big file | 246.21 MiB/s | 1,338.42 MiB/s | 543.6% |
| `-p 1` | Write small file | 2,766.10 files/s | 1,802.20 files/s | 65.2% |
| `-p 1` | Read small file | 22,188.60 files/s | 9,638.60 files/s | 43.4% |
| `-p 1` | Stat file | 129,532.00 files/s | 180,649.90 files/s | 139.5% |
| `-p 8` | Write big file | 21,979.33 MiB/s | 2,208.24 MiB/s | 10.0% |
| `-p 8` | Read big file | 1,885.83 MiB/s | 5,271.36 MiB/s | 279.5% |
| `-p 8` | Write small file | 18,829.90 files/s | 11,413.40 files/s | 60.6% |
| `-p 8` | Read small file | 75,081.10 files/s | 28,395.40 files/s | 37.8% |
| `-p 8` | Stat file | 469,521.90 files/s | 28,060.00 files/s | 6.0% |

### Parallel metadata (`mdtest`)

In the December 20, 2026 baseline run, all five OpenMPI `mdtest` cases (`flat_serial_np1`, `flat_parallel_np8`, `flat_shared_np8`, `tree_parallel_np8`, and `small_4k_sync_np8`) passed (`exit 0`, 384 s total) on both raw disk and Bowl sandbox. The log parser in `tests/benchmark/mdtest/parse_mdtest.py` was fixed after that capture so subsequent runs populate the summary rate tables automatically.

## Workspace lifecycle and scaling

Single-sandbox latency tests use `8 vCPU` / `16 GiB` RAM sandboxes. Parallel fan-out tests (`L5` and `L6`) use `2 vCPU` / `512 MiB` RAM sandboxes.

Creating a `rootfs` volume from a locally cached `ubuntu:24.04` image (`bowl volume create --kind rootfs --pull-policy never --wait`) completes in **82.56 ms P50** (83.30 ms P95).

### Boot, branch, exec, and teardown

| Profile | Cold boot (ms) | Branch create P50 (ms) | Warm boot P50 / P95 (ms) | `exec true` P50 (ms) | Teardown P50 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Clean volume (`rw`) | 453.84 | 8.14 | 408.53 / 412.33 | 7.69 | 1,155.16 |
| Clean volume (`ro`) | 452.65 | 8.22 | 406.06 / 409.05 | 7.41 | 1,058.57 |
| Repo volume (`rw`) | 495.58 | 8.82 | 409.84 / 411.81 | 7.67 | 1,177.57 |
| Repo volume (`ro`) | 496.90 | 8.59 | 408.51 / 410.33 | 7.66 | 1,058.56 |

### Hot commits and flat O(1) scaling

| Operation | Scale or diff size | P50 (ms) | P95 (ms) |
| --- | --- | ---: | ---: |
| Live commit (`--wait`) | 5 files / 32 KiB | 307.68 | 359.33 |
| Live commit (`--wait`) | 500 files / 16 MiB | 1,110.65 | 1,141.85 |
| Serial fork chain (`sandbox fork --commit`) | 20 iterations | 744.23 | 769.66 |
| Warm boot at history depth `D=1` / `D=50` | 1 to 50 commits | 410.16 / 410.55 | 432.75 / 442.70 |
| Hot commit at history depth `D=1` / `D=50` | 1 to 50 commits | 304.88 / 303.85 | 325.70 / 305.71 |
| Branch create at `B=1` / `B=200` | 1 to 200 branches | 8.35 / 8.39 | — |
| Warm boot at `B=1` / `B=200` | 1 to 200 branches | 409.65 / 412.42 | 415.32 / 428.01 |

### Parallel fork and commit throughput

| Workload | Concurrency | Wall time (ms) | Throughput | Worker P50 (ms) |
| --- | --- | ---: | ---: | ---: |
| Parallel `sandbox fork` (`rw`) | `K=1` | 225.82 | 4.43 sandboxes/s | 225.61 |
| Parallel `sandbox fork` (`rw`) | `K=4` | 229.45 | 17.43 sandboxes/s | 227.62 |
| Parallel `sandbox fork` (`rw`) | `K=8` | 236.20 | 33.87 sandboxes/s | 232.82 |
| Parallel `sandbox fork` (`rw`) | `K=16` | 254.43 | 62.89 sandboxes/s | 239.00 |
| Parallel `sandbox fork` (`ro`) | `K=16` | 257.05 | 62.25 sandboxes/s | 239.73 |
| Concurrent hot commits | `K=8` | 709.40 | 11.28 commits/s | 666.98 |

## Zero-copy storage efficiency

Using a 654.96 MiB base workspace (`10,000` Python files plus a 64 MiB binary file), the storage suite measures true allocated disk blocks (`st_blocks * 512`) across `objects/`, `blocks/branch-deltas/`, and `pg_database_size()`.

| Scenario | Forks (`N`) | Logical size (MiB) | `objects/` delta (MiB) | `branch-deltas/` delta (MiB) | PostgreSQL delta (MiB) | Marginal / fork (KiB) | Zero-copy ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Branches at rest (`branch_only`) | 100 | 66,150.82 | 0.00 | 0.00 | 0.02 | 0.2 | 101.00× |
| Live read-only sandboxes (`sandbox_ro`) | 100 | 66,150.82 | 0.00 | 0.00 | 0.15 | 1.5 | 100.98× |
| Live writable sandboxes (`sandbox_rw`) | 100 | 66,150.82 | 0.00 | 5.47 | 0.16 | 57.6 | 100.14× |

When pruning 45 of 50 branches in a deep 50-generation checkpoint chain, Bowl reclaims **92.9% of `objects/` (146.05 MiB)** and **88.3% of `branch-deltas/` (355.20 MiB)** in **0.01 s**.

## Run the benchmark suite yourself

You can reproduce these benchmarks on any 64-bit Linux host with `/dev/kvm` and a dedicated data disk.

1. Clone the Bowl repository and bootstrap host dependencies (Firecracker, guest kernel, PostgreSQL, and benchmark tools):

   ```bash
   git clone https://github.com/starsrc/Bowl.git
   cd Bowl
   ./tests/benchmark/common/setup_host.sh
   ./tests/benchmark/common/prepare_volumes.sh
   ```

2. Run the full sequential suite, or limit execution to specific suites with `SUITES`:

   ```bash
   # Run all six suites
   ./tests/benchmark/run_all.sh

   # Run only lifecycle and storage suites
   SUITES="lifecycle storage" ./tests/benchmark/run_all.sh
   ```

The runner writes raw JSON measurements and a consolidated `SUMMARY.md` report to `tests/benchmark/runs/`.

## Next steps

- Apply workload-specific optimizations in [Performance tuning](/docs/operations/tuning/).
- Monitor disk, task, and block metrics in [Monitoring and maintenance](/docs/operations/monitoring/).
