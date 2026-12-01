# Wasm backend study: direct vs LLVM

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
