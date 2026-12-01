# Stage 1 decision

**Stop before Stage 2. Retain LLVM for release Wasm.** The frozen combined compiler produced a browser module of 1,411,706 raw bytes and 460,822 gzip bytes. The feature-matched shipping LLVM module was 1,204,321 and 320,932 bytes respectively. The ratios of **1.1722× raw** and **1.4359× gzip** each exceed the 1.15× hard ceiling. The size comparison uses the exact release binaries and deterministic gzip -9. VM scheduling cannot change this result. [Browser measurements and hashes](../results/stage1/browser-size-stop.json)

The candidate includes copy-free branches, bounded field promotion and internal multivalue returns. It passed five source differential fixtures on both engines. The freeze records the compiler patch and specifies no fallback subset. The 30-pair runtime/build confirmation was conditional on passing the deterministic guards. Consequently this stop supplies no calibrated candidate runtime or build-time bound. Stage 3 remains reserved for quiet bare metal, with all 13 holdouts sealed. [Frozen candidate and comparison order](../results/stage1/candidate-freeze.json) · [Differential checks](../results/stage1/internal-returns.json)

The inline reach experiment helped CFF execution but increased font-parse size and warm library-edit cost. Extended copy groups and the pure-call join proof yielded identical output to their respective controls on all 16 screened artifacts. Local narrowing gave little measured benefit. The source ABI handles dense results with the address convention retained for other shapes. A general cached per-argument read/write/capture summary and a fix for CSS cache-history-dependent emission remain open. [Prototype screens](stage1-prototypes.md) · [Profiles, incremental builds and Binaryen](stage1-vm.md)

## Frozen matrix

The combined compiler passed all 34 headline workloads and 12 diagnostic kernels on both engines. The browser bundle validated under the frozen feature set and compiled with eager optimizing V8. The table compares exact shipping LLVM and combined artifacts. Each size is measured independently. [Sizes, builds, fuel, checksums and hashes](../results/stage1/combined-gate.json)

| Release artifact | Raw / LLVM | Gzip -9 / LLVM |
| --- | ---: | ---: |
| crdt-bench | 1.587× | 1.638× |
| css-layout-first-bench | 1.116× | 1.344× |
| font-parse-bench | 1.704× | 1.598× |
| font-shape-bench | 1.441× | 1.523× |
| silkjs-wasi-bench | 1.021× | 1.111× |
| ui-bench-web | 1.172× | 1.436× |
| ui-bench | 1.188× | 1.303× |
| ui-restyle-bench | 1.200× | 1.293× |

The twelve diagnostic kernels used 0.9944× direct-control fuel and 0.8606× LLVM fuel by geomean in Wasmtime. These counts describe metered guest work. The diagnostic elapsed-time UCB remains unmeasured. [Guest fuel by kernel](../results/stage1/combined-kernel-fuel.json)

After the matrix completed, eight counterbalanced fresh-process samples per arm gave a median paired browser compilation ratio of 1.755×. V8 used one compilation task, Liftoff disabled and lazy compilation disabled. This measurement is report-only on the VM. [Flags, hashes and pairs](../results/stage1/browser-cold-report.json)

To reproduce the decision, apply the frozen patch to the specified Silk base, run the five source differential fixtures and run the screen with every package and diagnostic named in the freeze. Supply the screened artifacts, original LLVM modules, compiler and pinned corpus to the size evaluator. It verifies both artifact identities and every frozen reference size before comparing ratios. [Frozen patch](../patches/stage1-combined.patch) · [Screen runner](../scripts/stage1/screen-prototype.py) · [Size evaluator](../scripts/stage1/size-gate.py)
