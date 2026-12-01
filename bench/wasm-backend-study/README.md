# Wasm backend study: direct vs LLVM

**Stage 1 stopped at the release size gate.** [Decision and frozen candidate](report/stage1-decision.md) · [VM experiments and confirmation criteria](report/stage1-vm.md)

Material behind the plan to make Silk's direct backend beat LLVM on release
WebAssembly, measured on this repository's benchmarks (crdt-bench,
font-parse-bench, font-shape-bench, css-layout-first-bench). Compiler work is on
the `claude/magical-gates-4s5duz` branch of `silk-lang/silk`.

- [Release preflight](results/release-preflight.md) records the shipping correctness and size checks and the isolated counted-loop fix.
- `report/wasm-plan.html`: the plan, with the measured evidence and current progress.
- `scripts/`: the measurement harness as it was used.
  - `runall.py`: interleaved, core-pinned runs of every workload, with geomeans
    against the `llvm` variant. Set `ENGINE=v8` to run through `v8run.mjs`.
  - `modbench.sh`: builds the benchmarks with a given compiler.
  - `runbench.sh`: times the variants that `modbench.sh` built.
  - `cbuild.sh`, `ctest.sh`, `corpus.sh`: build, unit-test and corpus-check a
    compiler worktree. These run under one lock, because a compiler build peaks
    at about 13 GB.
  - `buildall.sh`, `buildvar.sh`, `warm.sh`: cold, no-op and edit build times.
  - `variant.sh`: makes one-line compiler variants. `ablate.sh` and the
    `clang-*` wrappers run the LLVM ablations, SIMD and binaryen
    post-processing. `prof.py` reads wasmtime guest profiles.

  The scripts hard-code the session scratchpad path (`S=...`) and the toolchain
  location, so set those before reusing them.
- `designs/`: the design for each Stage 1 and Stage 2 item, plus an
  independent critique of it. Each critique's `revisedApproach` is the plan
  of record.
- `results/`: raw run outputs. `final-*` is the baseline suite on wasmtime and
  V8, `simdprobe-bench.txt` is the SIMD-by-default measurement, `buildtimes.txt`
  and `warm.txt` are the build-time numbers, and `corpus-gate/` holds the
  corpus check JSON (baselines and the loop-rotation fix).
- `patches/inline-always-reach-trace-wip.patch`: the paused inline-always
  prototype (a trace of the inliner's reach cap). This is not production code.

## Check release target features

The pinned LLVM release links with `--strip-all`. Save the shipping module before
building the metadata copy below. Use the same Silk binary, sources, stdlib and
release options for both builds. The extra link keeps LLVM's `target_features`
custom section. Only the original shipping module supplies size and timing data.

```sh
study="$PWD/bench/wasm-backend-study"
pkg=ui-restyle-bench
module="build/wasm32-wasip1/release/$pkg.wasm"
out=$(mktemp -d)
silk build -p "$pkg" --target wasm32-wasip1 --release --backend llvm
cp "$module" "$out/llvm.wasm"
PATH="/path/to/the/shipping/clang/bin:$PATH" SILK_CLANG="$study/scripts/clang-keep-features" \
  silk build -p "$pkg" --target wasm32-wasip1 --release --backend llvm --cache-dir "$out/metadata-cache"
cp "$module" "$out/llvm-features.wasm"
silk build -p "$pkg" --target wasm32-wasip1 --release --backend direct
node "$study/scripts/check-features.mjs" "$out/llvm.wasm" "$module" "$out/llvm-features.wasm"
```

The check requires Node and `wasm-tools` (tested with 1.240.0). It verifies that
removing the retained section reproduces the shipping binary byte for byte, then
validates both backends from MVP plus the features LLVM declared. It prints the
binary hashes and feature lists. An unknown feature, missing section, different
shipping binary or validation error exits nonzero. When shipping LLVM already
retains the section, omit the final argument.

## Paired release measurements

Use Node 24 and Python 3 with `wasmtime==45.0.0` for the in-process Wasmtime
runner. Fix the host, CPU affinity, compiler and stdlib revisions, engine
versions, input files, warmup counts, trial counts and seed before a comparison.
Keep the 13 holdout programs in [the kernel split](results/kernel-split.json)
untimed until the final confirmation. The following counts exercise the
protocol. The available VM detected the `-O1` versus `-O2` sanity probe, but
identical binaries exceeded the calibration limits. Confirmation counts remain
open. [VM control results](results/release-preflight.md#single-vm-calibration)

### Guest compute time

Give the runner both modules and one JSON workload. The checksum expression
must capture the expected field exactly once across stdout and stderr. Register
the expected value from shipping LLVM before trying a candidate. For example,
this CRDT workload performs two operations.

```json
{
  "args": ["--iterations", "2", "type", "20000"],
  "checksum": "^type operations 2 checksum ([0-9]+)$",
  "expected": "40002"
}
```

```sh
study=bench/wasm-backend-study/scripts
python "$study/paired-runtime.py" v8-opt workload.json llvm.wasm direct.wasm --pairs 15 --seed 1729
```

The optional `env` and `preopens` objects supply guest environment variables and
map guest directories to host directories. Give each UI command
`"env": {"SILK_UI_SERIAL_ENGINE":"1"}`. Provide fixture directories and the
guest's `PWD` explicitly for font commands. Use immutable fixtures throughout a
trial. The driver rejects a trap, nonzero exit, wrong checksum, restyle or digest
failure, and absent or repeated guest time. It retains paired raw guest
nanoseconds, module hashes and a 10,000-resample paired log-ratio bootstrap.
The two-sided 95% interval and one-sided 95% upper bound are per workload.

Choose `wasmtime`, `v8-opt` or `v8-warmed` to compile both modules once and run
each sample in a fresh instance. Each arm receives three warmups by default.
Set `--warmups` to the count established on the calibration machine.
`v8-tier-up` runs the first guest invocation in a fresh default-tiering V8
process for each observation. It records guest compute during that invocation.
Startup and work before the guest's timing region are excluded. If warmup
inside a particular guest masks tier-up, that workload cannot establish a
tier-up improvement.

### Cold compilation and builds

```sh
node "$study/browser-compile.mjs" browser-llvm.wasm browser-direct.wasm 5 1729
node "$study/paired-build.mjs" build-config.json 5 1729
```

The browser-bundle command uses a new Node/V8 process for each synchronous
`new WebAssembly.Module` observation, reads bytes before starting its clock,
and records raw and gzip-9 sizes. It accepts 5 to 15 paired trials. For the
`ui-bench-web` package task, set `SILK_CACHE_DIR` in the environment for the
metadata rebuild and pass `--debug false` consistently to all three builds.

The build command accepts 5 to 9 pairs. Each pair uses separate temporary git
checkouts of one modules commit and fresh compiler caches. Cold, no-op, live
leaf, live library and comment rebuilds each have a separate arm order.
For browser compilation and each build scenario, the seed selects which arm
runs first in one pair, then reverses the order in the next pair. An odd
final pair gets its own draw.
Specify reachable live replacements that change the emitted Wasm. The command
checks the hash after each live edit and after rebuilding the restored source.
The optional `submodules` array lists paths to initialize before timing.
Each arm may also supply `extraArgs` for its compiler. For example, adjust the
installation paths in this CRDT configuration.

```json
{
  "repo": "/path/to/modules",
  "commit": "HEAD",
  "package": "crdt-bench",
  "baseline": {"compiler": "/opt/shipping/bin/silkc", "stdlib": "/opt/shipping/lib/silk/stdlib", "backend": "llvm"},
  "candidate": {"compiler": "/opt/candidate/bin/silkc", "stdlib": "/opt/candidate/lib/silk/stdlib", "backend": "direct"},
  "leaf": {"file": "lib/crdt/modules/bench/src/main.silk", "before": "let word = 2 + random.below(8)", "after": "let word = 3 + random.below(8)"},
  "library": {"file": "lib/crdt/modules/core/src/clock.silk", "before": "return self.lamport < other.lamport", "after": "return self.lamport > other.lamport"}
}
```

Both commands report a one-sided paired Student t upper bound on log ratios.
The build report also gives absolute mean no-op times and their difference in
milliseconds. The paired runners write JSON to stdout only after a successful
run.

### Equal-weighted project results

Pass a suite JSON with a `workloads` array to the same runtime command.
Each entry supplies a unique `id`, a `project`, a `module` filename and the
single-workload fields above. The two module arguments then point to directories
containing the baseline and candidate modules under the listed filenames.
Within each trial the runner randomizes workload order and pairs the two arms
for each workload. Each project contributes its internal geomean to the suite
with equal weight. The bootstrap resamples whole trials, preserving the
correlation across projects, workloads and arms.

[The correctness matrix](results/workload-checksums.json) records smoke counts
and shipping LLVM checksums for the six projects. Use the pinned fonts from
`lib/fonts/modules/shape/bench/fetch-fonts.sh` and mount the two fixture
directories with `--preopen /fonts=/path/to/fonts` and
`--preopen /corpora=/path/to/modules/lib/fonts/modules/shape/bench/corpora`.
Calibrate the counts and re-register the corresponding LLVM checksums before a
performance run.

Use `--check-only` in place of `--pairs N` for one validation of each arm. It
checks the registered fixture hashes and workload outputs and emits a list of
verified workloads. The correctness report contains no timing samples.
