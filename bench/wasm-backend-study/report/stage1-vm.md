# Stage 1 VM experiments

The Stage 0B controls cleared the entry criteria for prototyping on this VM. The original suite A/A half-widths were 0.59% on Wasmtime and 0.99% on optimizing V8. Leaf and library edits reached 1.49% and 1.20%. The separate median-estimator replay used only archived observations. At the original 15 pairs it gave 1.10% and 1.40% on the two engines. The 30-pair confirmation remains reserved for the combined candidate. [Archived replay](../results/stage1/archived-median.json)

## Confirmation contract

| Stage 1 VM measurement | Precision or limit |
| --- | --- |
| Equal-project runtime suite, on each engine | A/A half-width ≤ 1.0% |
| Each workload and project | A/A half-width ≤ 6%. Candidate one-sided 95% upper bound ≤ 1.10× per workload and ≤ 1.08× per project |
| Live leaf and library edits | A/A half-width ≤ 2% |
| Cold and comment builds | A/A half-width ≤ 8% |
| Browser cold V8 compile | Report only |
| Raw and gzip -9 Wasm size | Both ≤ 1.15× feature-matched LLVM for every project and the browser bundle |

Use 30 counterbalanced pairs, fixing seed and candidate before execution. Within each runtime pair compute log(candidate/baseline). Within each trial average workload logs for each project, then average projects equally for the suite. Take the median across trial blocks and bootstrap whole trials with 10,000 draws. Report two-sided 95% intervals for precision and the one-sided 95% upper bound for the guardrails. Use `--stage1-confirmation --pairs 30` with `paired-runtime.py` and `CONFIG.json 30 SEED --stage1-confirmation` with `paired-build.mjs`. Keep fuel observations separate from elapsed-time runs. Each measured build records wall, user and system time. The strict bare-metal Stage 3 criteria still apply there. The 13 holdouts remain blind.

## Dynamic profiles and compiler traces

The matrix contains 34 workload settings across the six headline projects and the 12 diagnostic kernels. Each backend ran separately under eager optimizing V8, Wasmtime guest sampling, and Wasmtime fuel accounting. The runner checks every registered output digest, every diagnostic exit status, and the input font/corpus hashes. The profiles measure guest execution including setup, checksums and output. Compare attribution within a workload. Wasmtime samples at epoch checks and V8 samples at inspector interrupts. Their sample counts have different denominators.

The named rebuild is eligible for source attribution only when all non-custom sections match the original release artifact byte for byte. Columns with few samples have correspondingly little attribution value. A supplemental set of eight Wasmtime profiles per backend covers the particularly short streaming-inflate kernel. Its original LLVM run landed zero guest samples.

The direct compiler trace at the reach guard recorded `ps/cff/dict.nextImpl ... reach-cap reached=256 directive=2` in font-parse and `silk/core/effect.Effect.map ... reach-cap reached=256 directive=2` in CRDT. Other map instances returned quiet after one entry. This confirms the specific premise for a scoped P4 experiment. [Trace patch](../patches/stage1-attribution.patch)

The CRDT save+load probe used the frozen 40 × 20,000 operation input and observed checksum 800040. With one warm-up and eight counterbalanced exploratory pairs, the median direct/LLVM guest-time ratio was **0.946×** on eager optimizing V8 and **0.962×** with lazy compilation allowed. The historical 4.385× slowdown did not recur in either steady-state configuration. The old result's cause remains unresolved. [Pairs and warm-ups](../results/stage1/save-load-v8.json)

## Incremental builds

These one-pass observations used separate trees and caches per backend. Other diagnostic jobs shared the VM. Wall durations describe the reproducer and do not establish a stable performance ratio.

| Project | Direct comment (s) | LLVM comment (s) | Direct cold (s) | Direct live library (s) |
| --- | ---: | ---: | ---: | ---: |
| CRDT | 1.14 | 0.30 | 5.26 | 1.14 |
| Font parse | 1.55 | 1.39 | 18.57 | 4.03 |
| Font shape | 8.40 | 4.46 | 59.60 | 14.13 |
| CSS layout | 3.57 | 1.55 | 86.74 | 20.95 |

On CSS the historical unused-local library edit rebuilt 463 direct functions in 40.87 seconds. A live geometry change rebuilt 98 in 20.95 seconds. Both took less time than cold here. A comment still generated code for four direct functions with 4,121 checks reused and eight marked stale. The separate inclusive trace recorded 1.38 seconds in direct summary settlement and 3.34 seconds in replay. LLVM spent under 0.01 seconds in settlement and 0.78 seconds in replay. Those timings motivate testing summary reuse on edit paths. [Build samples, CPU observations and compiler spans](../results/stage1/warm-builds.json)

Reverting the live CSS edit restored identical source and changed only the Wasm code section, by 88 bytes. Four of 2,333 bodies differed, two each for `layoutBlockPassWith` and `placeFlexLines`. The WAT changes include local numbers and frame offsets. Cold and restored artifacts both passed all three CSS workloads on both engines. The direct CRDT and font-shape live-edit reversions also missed their cold hashes. Direct font-parse and all four LLVM reversions restored the cold bytes. The direct build self-budget remains open until this cache-history dependence is understood. The CSS direct undo-live row uses the compiler's elapsed time. That row lacks external CPU accounting.

## Binaryen and function folding

Binaryen 123 measured each pass against its own no-pass rewrite, then the complete -Oz pipeline. Each transformed module validated against the feature-matched target. The seven primary WASI variants each passed every registered CRDT, font-parse and CSS case on both engines. The browser transforms received structural validation only.

| Artifact | Original raw / LLVM | Original gzip / LLVM | -Oz raw / LLVM | -Oz gzip / LLVM |
| --- | ---: | ---: | ---: | ---: |
| CRDT | 1.602× | 1.669× | 1.199× | 1.356× |
| Font parse | 1.731× | 1.638× | 1.401× | 1.409× |
| CSS layout | 1.142× | 1.381× | 0.877× | 1.102× |
| Browser | 1.183× | 1.461× | 0.920× | 1.222× |

CSS clears both exploratory size bounds with -Oz. The browser still exceeds 1.15× gzip. Omitting duplicate-function-elimination from the full browser pipeline adds 75,436 raw bytes and 22,501 gzip bytes. Omitting optimizing inlining adds 14,803 raw and 8,234 gzip bytes. These are interacting passes. The effect of disabling a pass after earlier rewrites does not predict what a linker could fold on the original bytes. [Binaryen measurements](../results/stage1/binaryen.json)

The typed-body census on original direct Wasm excluded exports, the start function, table entries and explicit function references. The remaining exact duplicates account for 13,551 bytes (0.95%) of the browser and 54,777 bytes (2.71%) of font-shape, the largest share among these artifacts. Index re-encoding and relocations would affect actual linker savings. This bounds the immediate opportunity for byte-identical folding. It leaves a substantial browser gzip gap even before accounting for compression. [Function census](../results/stage1/duplicate-bodies.json)

## Reproduction

Use the hashes and feature manifests from [Stage 0](../results/paired-workload-artifacts.json). Use Node 24.19 and wasmtime-py 45 for the collectors, wasm-tools 1.240 and Binaryen 123 for transformation and validation. The named direct rebuild applies the study patch to compiler commit `1eb47cf83d66b14f2c9b7cffdfe5328bd9593897`. For LLVM, retain the name section at final link and keep the emitted `.wasm.symbols` file. Symbolication rejects a differing release core.

Run `scripts/stage1/collect-profiles.py --help` for the input paths and fixed-partition runner. The diagnostic binaries are built from the compiler corpus loader's expanded program and imports, with speed optimization, debug disabled and wasm32-wasip1. `summarize-profiles.py` joins the profiles, sizes, fuel and compiler evidence. `binaryen-probe.py --ablate` omits one pass at a time from -Oz. `offline-estimator.py results` replays the archived VM data.
