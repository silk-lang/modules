# Wasm backend study: direct vs LLVM

Material behind the plan to make Silk's direct backend beat LLVM on release
WebAssembly, measured on this repository's benchmarks (crdt-bench,
font-parse-bench, font-shape-bench, css-layout-first-bench). Compiler work is on
the `claude/magical-gates-4s5duz` branch of `silk-lang/silk`.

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
