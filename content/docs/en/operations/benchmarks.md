---
title: Benchmarks
description: Verified full-suite benchmark results for Bowl POSIX compliance, block I/O, parallel metadata, lifecycle scaling, and zero-copy storage efficiency, plus instructions to run the suite.
lead: Bowl ships a reproducible six-suite benchmark harness in `tests/benchmark/` that compares Bowl Firecracker sandboxes against raw host ext4 on the same disk and measures lifecycle scaling and zero-copy storage efficiency.
---

## Test environment

The baseline results below come from a full six-suite run collected on December 20, 2026 on self-hosted host `vm3` (`vm-worker-11`) at Bowl commit `94f41bfa`.

> [!NOTE]
> `vm3` is a KVM virtual machine exposing nested `/dev/kvm` backed by a `virtio-blk` disk (`/dev/vda1`). Because Firecracker boots microVMs inside nested KVM on this host, absolute VM boot times and single-stream QD1 VM-exit latencies are higher than on bare metal, while sandbox and raw disk comparisons still run on the exact same disk and CPU budget.

| Parameter | Baseline specification (`vm3`) |
| --- | --- |
| Host | Self-hosted `vm3` (`vm-worker-11`), nested KVM (`/dev/kvm`) |
| CPU and memory | Intel Xeon Gold 6530 (120 vCPUs, 2 NUMA nodes), 905.48 GiB RAM |
| Host OS and kernel | Debian GNU/Linux 13 (trixie), Linux `6.12.122+deb13-cloud-amd64` (`x86_64`) |
| Data disk | `/dev/vda1` (1,768.37 GiB `ext4`, `virtio-blk`, `scheduler=none`, `nr_requests=256`, mounted at `/mnt/bench-data`) |
| Sandbox vs. raw parity | Bowl sandbox (`8 vCPU`, `16,384 MiB` RAM, 64 GiB volume, 1 vhost queue, queue size 256) vs. host ext4 pinned with `taskset -c 0-7` (`bowld` pinned to NUMA node 0) |
| Hypervisor and guest | Firecracker `v1.11.0`, Linux `6.1.102` uncompressed `vmlinux`, base image `docker.io/library/debian:13-slim` |
| Software versions | Bowl `94f41bfa` (`--driver firecracker --disable-egress --task-poll-interval 10ms`; `fio` enables `--volume-block-direct-io`), Go `1.26.5`, PostgreSQL `17.12` |
| Benchmark tools | `pjdfstest`, `fio 3.38`, `ior 4.0.0` (`mdtest`), `juicefs 1.2.1` |

All six suites (`pjdfstest`, `fio`, `mdtest`, `juicefs-bench`, `lifecycle`, and `storage`) passed sequentially on disjoint paths of `/mnt/bench-data`. Cold read tests drop the guest page cache first and the host page cache second.

## POSIX compliance (`pjdfstest`)

Bowl passes all 8,799 POSIX filesystem assertions across all 17 `pjdfstest` test groups with zero failures, zero skips, and zero Bowl-only regressions.

| Metric | Raw disk (ext4) | Bowl sandbox (rootfs) | Ratio or delta |
| --- | ---: | ---: | ---: |
| Total scripts | 238 | 238 | 0 |
| Assertions passed | 8,799 | 8,799 | 0 |
| Assertions failed | 0 | 0 | 0 |
| Bowl-only regressions | — | 0 | 0 |
| Total duration (s) | 246.14 | 248.63 | 1.01× |

## Block and filesystem I/O (`fio`)

> [!NOTE]
> For fair physical-disk parity, the `fio` suite starts `bowld` with `--volume-block-direct-io` (`BOWL_VOLUME_BLOCK_DIRECT_IO=true`, production default `false`) so `active.delta` bypasses host page cache using `O_DIRECT` and flushes on `VIRTIO_BLK_T_FLUSH`. Sequential workloads run single-pass without `--time_based=1`, committed-layer read jobs run on a freshly booted `--ro` sandbox directly against `SharedImage`, and all read or mixed jobs drop both guest and host page caches first.

### Throughput and peak IOPS

| Workload | Raw MiB/s | Sandbox MiB/s | Sandbox/Raw | Raw IOPS | Sandbox IOPS | Raw P99 (µs) | Sandbox P99 (µs) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Seq write 1M (`O_DIRECT`, QD32×8, 32 GiB, `end_fsync`) | 2,606.84 | 710.40 | 27.3% | 2,606.8 | 710.4 | 168,820.7 | 541,065.2 |
| Seq read 1M (`O_DIRECT`, QD32×8, 32 GiB, cold) | 6,366.43 | 1,460.84 | 22.9% | 6,366.4 | 1,460.8 | 51,118.1 | 258,998.3 |
| Seq write 128K (`O_DIRECT`, QD32×8, 32 GiB, `end_fsync`) | 2,604.56 | 655.18 | 25.2% | 20,836.5 | 5,241.4 | 30,015.5 | 110,624.8 |
| Seq read 128K (`O_DIRECT`, QD32×8, 32 GiB, cold) | 6,255.82 | 1,081.95 | 17.3% | 50,046.6 | 8,655.6 | 9,895.9 | 52,690.9 |
| Rand write 4K peak (`O_DIRECT`, QD64×8, `end_fsync`) | 697.48 | 364.75 | 52.3% | 178,534.2 | 93,355.8 | 5,799.9 | 10,944.5 |
| Rand read 4K peak (`O_DIRECT`, QD64×8, cold) | 878.84 | 189.66 | 21.6% | 224,962.0 | 48,532.0 | 4,292.6 | 20,840.5 |
| Rand RW 4K 70/30 (`O_DIRECT`, QD64×8, `end_fsync`) | 820.40 | 185.98 | 22.7% | 210,002.4 | 47,589.9 | 5,734.4 | 21,889.0 |
| Rand read 4K peak `io_uring` (`O_DIRECT`, QD64×8) | 888.52 | 175.02 | 19.7% | 227,440.6 | 44,785.5 | 4,227.1 | 22,413.3 |
| Seq write 1M buffered 32 GiB (`psync`, 8j, `end_fsync`) | 2,065.30 | 617.86 | 29.9% | 2,065.3 | 617.9 | 1,155.1 | 42,729.5 |
| Seq read 1M buffered 32 GiB (`psync`, 8j, cold) | 5,734.69 | 1,043.50 | 18.2% | 5,734.7 | 1,043.5 | 2,703.4 | 20,316.2 |
| Committed layer seq read 1M (`O_DIRECT`, QD32×8, 8 GiB, cold) | 6,330.76 | 1,975.88 | 31.2% | 6,330.8 | 1,975.9 | 61,079.6 | 235,929.6 |
| Committed layer rand read 4K peak (`O_DIRECT`, QD64×8, cold) | 663.37 | 148.27 | 22.4% | 169,789.6 | 37,923.4 | 5,668.9 | 26,607.6 |

### Single-stream QD1 4K latency

| Workload | Raw IOPS | Sandbox IOPS | Raw mean (µs) | Sandbox mean (µs) | Overhead | Sandbox P50 / P95 / P99 (µs) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Rand read 4K (`O_DIRECT`, QD1×1, cold) | 6,439.8 | 1,518.7 | 146.35 | 595.30 | 4.07× | 593.9 / 675.8 / 815.1 |
| Rand read 4K `io_uring` (`O_DIRECT`, QD1×1) | 7,117.3 | 1,553.3 | 132.74 | 577.53 | 4.35× | 585.7 / 667.6 / 782.3 |
| Rand write 4K (`O_DIRECT`, QD1×1, prealloc, `end_fsync`) | 31,384.7 | 6,261.6 | 27.45 | 136.52 | 4.97× | 132.1 / 166.9 / 214.0 |
| Rand write 4K durable (`O_DIRECT`, QD1×1, prealloc, `fdatasync=1`) | 14,291.2 | 6,545.2 | 93.28 | 254.72 | 2.73× | 127.5 / 154.6 / 197.6 (sync) |

Key takeaways:

- **Physical-disk write IOPS**: With strict host `O_DIRECT`, peak 4K random writes reach `93.4k IOPS` (`52.3%` of raw disk), while 4K random reads (`44.8k` to `48.5k IOPS`) and 70/30 mixed random I/O (`47.6k IOPS`) saturate the default single `vhost-user-blk` queue (`vhostblk.num_queues: 1`). See [Performance tuning](/docs/operations/tuning/) for queue configuration options.
- **Committed layer read path**: Cold 1M sequential reads directly from immutable committed layers (`SharedImage`) reach `1,975.88 MiB/s` (`31.2%` of raw disk), outperforming `active.delta` sequential reads (`1,460.84 MiB/s`).
- **Nested-KVM QD1 overhead**: Single-stream QD1 latencies (`578` to `595 µs` cold read, `255 µs` durable overwrite) include nested-KVM VM-exit latency on `vm3` plus strict host `O_DIRECT` dispatch.

## Parallel metadata and synthesized file workloads

### Parallel metadata (`mdtest`)

All five OpenMPI `mdtest` workloads report mean ops/s across three iterations (higher is better).

| Workload | Operation | Raw mean (ops/s) | Sandbox mean (ops/s) | Sandbox/Raw |
| --- | --- | ---: | ---: | ---: |
| Flat serial (`np=1`, `-n 20000 -u`) | File stat | 588,551.2 | 674,001.1 | 114.5% |
| Flat serial (`np=1`, `-n 20000 -u`) | File removal | 151,678.9 | 226,689.9 | 149.5% |
| Flat per-rank (`np=8`, `-n 10000 -u`) | File stat | 2,646,897.1 | 5,393,617.8 | 203.8% |
| Flat per-rank (`np=8`, `-n 10000 -u`) | File removal | 376,616.5 | 1,297,142.4 | 344.4% |
| Flat per-rank (`np=8`, `-n 10000 -u`) | File creation | 168,189.0 | 12,187.9 | 7.2% |
| Shared directory (`np=8`, `-n 4000`) | File stat | 3,003,146.1 | 6,014,667.8 | 200.3% |
| Shared directory (`np=8`, `-n 4000`) | File removal | 112,165.2 | 350,845.2 | 312.8% |
| Hierarchical tree (`np=8`, `-z 3 -b 4 -I 50 -u`) | Directory stat | 1,215,871.4 | 4,310,073.2 | 354.5% |
| Hierarchical tree (`np=8`, `-z 3 -b 4 -I 50 -u`) | File removal | 530,798.7 | 1,665,362.7 | 313.7% |
| Hierarchical tree (`np=8`, `-z 3 -b 4 -I 50 -u`) | File creation | 349,051.9 | 21,597.6 | 6.2% |
| Small 4 KiB sync (`np=8`, `-F -n 4000 -w 4096 -y -u`) | File creation (`fsync`) | 6,005.8 | 9,320.6 | 155.2% |
| Small 4 KiB sync (`np=8`, `-F -n 4000 -w 4096 -y -u`) | File stat | 2,469,578.8 | 3,506,736.3 | 142.0% |

Guest ext4 (with HTree directory indexing enabled in synthesized superblocks) reaches `5.3M` to `6.0M stat/s` and `1.30M` to `1.67M unlink/s` at `np=8`, and `9,320.6 ops/s` (`155.2%` of raw disk) on durable 4 KiB sync file creation. High-concurrency empty-file creation bursts (`6.2%` to `7.2%`) reflect inode and block allocation traffic hitting single-queue `vhost-user-blk`.

### `juicefs bench`

Both raw disk and Bowl sandbox run with `SKIP_DROP_CACHES=true` (and Bowl's production default `volume.block_direct_io: false`) using `--block-size 1M --big-file-size 1G --small-file-size 128K --small-file-count 1000` as a symmetric warm-VFS application throughput reference.

| Concurrency | Operation | Raw disk | Bowl sandbox | Sandbox/Raw |
| --- | --- | ---: | ---: | ---: |
| `-p 1` | Write big file | 1,922.88 MiB/s | 185.64 MiB/s | 9.7% |
| `-p 1` | Read big file | 5,041.74 MiB/s | 3,347.02 MiB/s | 66.4% |
| `-p 1` | Write small file | 1,755.90 files/s | 779.30 files/s | 44.4% |
| `-p 1` | Read small file | 10,308.90 files/s | 7,579.90 files/s | 73.5% |
| `-p 1` | Stat file | 77,330.70 files/s | 67,506.20 files/s | 87.3% |
| `-p 8` | Write big file | 9,503.02 MiB/s | 872.18 MiB/s | 9.2% |
| `-p 8` | Read big file | 30,488.60 MiB/s | 17,509.99 MiB/s | 57.4% |
| `-p 8` | Write small file | 9,155.90 files/s | 4,141.70 files/s | 45.2% |
| `-p 8` | Read small file | 52,498.50 files/s | 26,367.20 files/s | 50.2% |
| `-p 8` | Stat file | 435,367.10 files/s | 207,623.50 files/s | 47.7% |

## Workspace lifecycle and scaling

Single-sandbox latency tests use `8 vCPU` / `16 GiB` RAM sandboxes on nested KVM. Parallel fan-out tests (`L5` and `L6`) use `2 vCPU` / `512 MiB` RAM sandboxes.

Creating a `rootfs` volume from a locally cached `debian:13-slim` image (`bowl volume create --kind rootfs --pull-policy never --wait`) completes in **346.09 ms P50** (348.39 ms P95).

### Boot, branch, exec, and teardown

| Profile | Cold boot (ms) | Branch create P50 (ms) | Warm boot P50 / P95 (ms) | `exec true` P50 (ms) | Teardown P50 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Clean volume (`rw`) | 3,628.19 | 19.60 | 3,651.65 / 3,735.23 | 21.79 | 337.86 |
| Clean volume (`ro`) | 3,660.94 | 19.32 | 3,630.99 / 3,754.09 | 22.44 | 211.60 |
| Repo volume (`rw`) | 3,715.56 | 18.89 | 3,702.29 / 3,801.75 | 22.04 | 383.63 |
| Repo volume (`ro`) | 3,972.77 | 18.68 | 3,664.05 / 3,752.40 | 21.92 | 211.09 |

### Hot commits and flat O(1) scaling

| Operation | Scale or diff size | P50 (ms) | P95 (ms) |
| --- | --- | ---: | ---: |
| Live commit (`--wait`) | 5 files / 32 KiB | 739.85 | 1,058.30 |
| Live commit (`--wait`) | 500 files / 16 MiB | 4,225.87 | 4,476.00 |
| Kept-open checkpoint cycle (`sandbox commit --wait`) | 20 iterations | 707.13 | 943.10 |
| Serial fork chain (`sandbox fork --commit`) | 20 iterations | 4,457.68 | 4,708.45 |
| Warm boot at history depth `D=1` / `D=50` | 1 to 50 commits | 3,707.13 / 3,677.74 | 3,782.94 / 3,858.97 |
| Hot commit at history depth `D=1` / `D=50` | 1 to 50 commits | 695.93 / 704.81 | 747.92 / 733.40 |
| Branch create at `B=1` / `B=200` | 1 to 200 branches | 19.02 / 17.69 | — |
| Warm boot at `B=1` / `B=200` | 1 to 200 branches | 3,572.87 / 3,662.09 | 3,684.68 / 3,765.08 |
| Hot commit at `B=1` / `B=200` | 1 to 200 branches | 1,208.16 / 1,194.93 | 1,257.92 / 1,243.78 |

### Parallel fork and commit throughput

| Workload | Concurrency | Wall time (ms) | Throughput | Worker P50 (ms) |
| --- | ---: | ---: | ---: | ---: |
| Parallel `sandbox fork` (`rw`) | `K=1` | 1,811.84 | 0.55 sandboxes/s | 1,811.05 |
| Parallel `sandbox fork` (`rw`) | `K=4` | 1,943.26 | 2.06 sandboxes/s | 1,880.56 |
| Parallel `sandbox fork` (`rw`) | `K=8` | 2,038.15 | 3.93 sandboxes/s | 1,978.95 |
| Parallel `sandbox fork` (`rw`) | `K=16` | 2,075.12 | 7.71 sandboxes/s | 1,957.35 |
| Parallel `sandbox fork` (`ro`) | `K=16` | 2,102.70 | 7.61 sandboxes/s | 1,943.08 |
| Concurrent hot commits | `K=8` | 1,813.60 | 4.41 commits/s | 1,728.82 |

Parallel `sandbox fork` scales `14.0×` from `K=1` to `K=16` with only `+146 ms` added to worker P50, and concurrent hot commits scale `4.8×` from `K=1` to `K=8`.

## Zero-copy storage efficiency

Using a 656.63 MiB base workspace (`10,000` Python files plus a 64 MiB binary file), the storage suite measures true allocated disk blocks (`st_blocks * 512`) across `objects/`, `blocks/branch-deltas/`, and `pg_database_size()`.

### Pure zero-copy fan-out (`S1`)

| Scenario | Forks (`N`) | Logical size (MiB) | `objects/` delta (MiB) | `branch-deltas/` delta (MiB) | PostgreSQL delta (MiB) | Marginal / fork (KiB) | Zero-copy ratio |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Branches at rest (`branch_only`) | 100 | 66,319.18 | 0.00 | 0.00 | 0.01 | 0.1 | 101.00× |
| Live read-only sandboxes (`sandbox_ro`) | 100 | 66,319.18 | 0.00 | 0.00 | 0.18 | 1.8 | 100.97× |
| Live writable sandboxes (`sandbox_rw`) | 100 | 66,319.18 | 0.00 | 6.90 | 0.15 | 72.2 | 99.93× |

### Partial mutations and branch pruning (`S2` to `S4`)

With sub-file extent replay on commit and clean delta removal on stop (`94f41bfa`), 50-way committed mutations achieve `42.72×` to `45.10×` zero-copy efficiency—`30×` smaller than whole-file copy-on-write on `append` (`128.52 MiB` compared to `3,906.63 MiB`) and `45×` smaller on `partial_overwrite` (`85.93 MiB` compared to `3,862.82 MiB`).

In a 50-generation checkpoint chain (`33.49 GiB` logical), each checkpoint averages `4.94 MiB` total physical overhead (`37.06×` ratio). Pruning 45 of 50 branches reclaims **87.3% of `objects/` (72.73 MiB)** and **84.3% of `branch-deltas/` (146.69 MiB)** in **0.86 s**.

## Run the benchmark suite yourself

You can reproduce these benchmarks on any 64-bit Linux host with `/dev/kvm` and a dedicated data disk, or drive a remote SSH host using `tests/benchmark/infra/ssh_bench.sh` (default target `vm3`).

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

The runner writes raw JSON measurements and a consolidated `SUMMARY.md` report to `tests/benchmark/runs/`. For the complete unredacted tables and SSH/cloud runner commands, see [`tests/benchmark/README.md`](https://github.com/starsrc/Bowl/blob/main/tests/benchmark/README.md).

## Next steps

- Apply workload-specific optimizations in [Performance tuning](/docs/operations/tuning/).
- Monitor disk, task, and block metrics in [Monitoring and maintenance](/docs/operations/monitoring/).
