# Release Wasm correctness and size preflight

The shipping direct backend traps in the same text-layout loop in two programs
on both Wasmtime and V8. The shipping LLVM backend completes both programs.
Use these results to reproduce the correctness failures before collecting paired
performance trials.

## Inputs

- Modules base `d455431f1727` with the fixed-iteration UI driver in `19c8f44` and the SilkJS WASI harness in `2609ab2`.
- Shipping compiler and stdlib `0.1.0-dev.109+17bfab96ada9` from the Linux x86-64 release. Both backends used `--release --target wasm32-wasip1`.
- Wasmtime 45.0.0 with `-W max-wasm-stack=8388608`. Node 24.19.0 (V8 13.6.233.17) with `--no-liftoff --no-wasm-lazy-compilation --stack-size=3000`. The UI guests received `SILK_UI_SERIAL_ENGINE=1`.
- Linux x86-64, AMD EPYC 9V74, four CPUs of quota. These are correctness and artifact-size observations. Runtime and build-time distributions still require calibration.

## Shipping results

Each row ran on both engines. The two font smoke cases use the tracked
`lib/fonts/test-support/fonts/NotoSans-Regular.subset.ttf`.

| Program and input | LLVM | Direct |
| --- | --- | --- |
| CRDT, size 20000 | Returned 20001, 20001, 509667, 509667, 66300, 20001 | All six matched |
| Font parse, `cmap` | 124967 | Matched |
| Font shape, `words`, `latin-prose.txt`, one iteration | 13958393872991619882 | Matched |
| CSS first-layout, `--runs 1` | Chat, grids and nested returned `9e80a6e3a66f8188`, `902b1b6dbc0e14ea`, `b35672e083c81fe7` | Trapped before the first digest |
| UI, `--iterations 2 'trees::Lifetime.build[Tiles=2000]'` | Completed two operations | Completed two operations. This scenario reports completion and count only |
| UI restyle, default page | Seven full-restyle comparisons, each with zero differences | Trapped before the first comparison |
| SilkJS WASI, embedded fib and closures macros | 75025 and 27300000 | Both checksums matched |

Both traps report `List.get: the index is not less than the length` at
`css-layout.inline_layout.layoutText`, line 3063 in this modules revision.
The first failing access is `points.get(guess)`.

| Module | LLVM bytes | Direct bytes | Raw direct/LLVM | gzip -9 direct/LLVM |
| --- | ---: | ---: | ---: | ---: |
| CRDT | 278102 | 449443 | 1.616 | 1.723 |
| Font parse | 206949 | 346760 | 1.676 | 1.599 |
| Font shape | 1368995 | 2007135 | 1.466 | 1.573 |
| CSS first-layout | 4143433 | 4729400 | 1.141 | 1.382 |
| UI | 17466032 | 21087270 | 1.207 | 1.328 |
| UI restyle | 16821997 | 20495754 | 1.218 | 1.319 |
| SilkJS WASI | 12762668 | 13139247 | 1.030 | 1.123 |

The feature check passed for all seven pairs of artifacts. Each LLVM metadata
link listed `bulk-memory`, `bulk-memory-opt`, `call-indirect-overlong`,
`multivalue`, `mutable-globals`, `nontrapping-fptoint`, `reference-types`,
and `sign-ext`. Removing that single section reproduced the original shipping
binary byte for byte in each case. The per-module hashes and validator flags
are in [the feature-check results](release-preflight-features.json).

## Reproduce the shared layout failure

From the modules repository root, build and run each backend separately. The
second build writes to the same artifact path as the first.

```sh
pkg=ui-restyle-bench
for backend in llvm direct; do
  silk build -p "$pkg" --target wasm32-wasip1 --release --backend "$backend" || exit
  module="build/wasm32-wasip1/release/$pkg.wasm"
  wasmtime run -W max-wasm-stack=8388608 --env SILK_UI_SERIAL_ENGINE=1 "$module"
  SILK_UI_SERIAL_ENGINE=1 node --no-warnings --no-liftoff --no-wasm-lazy-compilation \
    --stack-size=3000 bench/wasm-backend-study/scripts/v8run.mjs "$module"
done
```

For the standalone layout reproduction, build `css-layout-first-bench` and pass
`--runs 1` after the module path to each engine.

## Isolated counted-loop fix

Built the native compiler at `silk-lang/silk@b0340b3e0` using the shipping
dev.109 compiler with `--backend direct --optimization speed --debug false`.
This commit is a direct child of the shipping revision. All three CSS digests
then matched shipping LLVM on both Wasmtime and V8. Building restyle next with the same compiler and the cache populated by CSS
exited with `silk: invalid module path`.

To repeat, check out the compiler commit, run the build above from its
`compiler` directory with `--stdlib ../stdlib --ignore-silk-version`, and
use its `build/x86_64-unknown-linux-gnu/release/silk-compiler` to build the
modules packages with `--stdlib` pointing at that checkout's `stdlib`.
Use a fresh modules checkout and cache for the comparison.

With an empty cache, `--release --debug true --backend direct` and
`SILK_VERIFY_MIR=1`, the same fix-only compiler stopped in the MIR verifier for
`ui-tree.style_identity.NodeIdentity.containerNames`. It reported use of storage
after the drop of local 11 in block 4, statement 0. This particular control
stopped before SSA code generation.

## Freestanding SilkJS control

The existing `silkjs/modules/engine/bench/wasm/build.sh` also ran against the
pinned release on clean modules `d455431f1727` and on this branch. Both
stopped in single-file compilation at line 10 of the driver with
`MOD0001 Unknown module silkjs.main`, before producing an object or linking
`host.c`. The new WASI package builds through the workspace package resolver. Both
artifacts import only `wasi_snapshot_preview1`. The freestanding driver also
passed a package-mode type check on `wasm32-unknown-unknown`.
The follow-up below records the repaired object build.

## Follow-up correctness checks

The compiler branch includes the counted-loop fix, a fix for repeated exit edges
in SSA unrolling (`f787dff69`), and a MIR verifier fix for shared borrows of
zero-length arrays (`ac2e553f3`). A small corpus case returning an empty
slice of owned elements failed with the original verifier and returned its
expected exit code of 42 with the fix.

| Restyle build at `ac2e553f3` | Wasmtime | Optimizing V8 |
| --- | --- | --- |
| Cold release direct, debug information off | Seven comparisons, zero differences | Seven comparisons, zero differences |
| Cold release direct, debug information on, `SILK_VERIFY_MIR=1` | Seven comparisons, zero differences | Seven comparisons, zero differences |

### Reproducing the module-path failure

Start in a clean modules checkout with an empty cache. Use the same cache
for both packages and build CSS first. A cold restyle build by itself can pass.

```sh
for package in css-layout-first-bench ui-restyle-bench; do
  "$SILKC" build -p "$package" --target wasm32-wasip1 --release --backend direct \
    --cache-dir "$CACHE" --stdlib "$STDLIB" --ignore-silk-version || exit 1
done
```

This sequence reproduced the failure at both `b0340b3e0` and `ea15756c9`.
While replaying an inline summary for shared `css-layout` code, the resolver
tried to load `css-layout-first-bench@0.1.0:provider.silk`. That provider is
an argument of the recorded specialization and lies outside restyle’s source
graph. The compiler now checks declarations throughout a borrowed specialization
before admitting its summary. A regression test exercises the same nested type
with and without the provider module in the source graph.

At `1eb47cf83`, the exact CSS-then-restyle sequence succeeded. Wasmtime and
optimizing V8 each reported zero differences across all seven full-restyle
comparisons. The restyle binary was byte-identical to the earlier independent
cold build (SHA-256 `92ab12391d7256431d9b9cd8ca33cf1656050a885f1c50a2fd54b48d66fae56e`).
The fixed-iteration CSS and restyle drivers also rebuilt byte-identically
on the current modules branch.

The local compiler checks passed 70 SSA pass cases, 15 cache-stamp cases,
244 semantic-lowering cases, 9 x86 emitter cases and 18 AArch64 emitter
cases. All 15 cases in the recorded-key test run passed.

The freestanding SilkJS script now resolves the engine dependency with the
package's object task and links its existing WASI C host. The pinned LLVM build
produced a command that read the existing macro files and printed 75025 for
`fib.js` and 27300000 for `closures.js` on both engines. Direct WebAssembly
object emission for this C link remains a separate Stage 3 requirement.

The CRDT driver accepts `--iterations COUNT WORKLOAD [SIZE]` for `type`,
`remote`, `checkout`, `textAt`, `spans` and `save+load`. With two iterations
at size 20000 the checksums were 40002, 40002, 1019334, 1019334, 132600 and
40002 on both engines and backends. The font-parse driver accepts a trailing
positive iteration count. The tracked font produced a `cmap` checksum of
124967 for one iteration and 15995776 for 128 on optimizing V8 with both
backends. Both drivers separate the checksum on stdout from `compute_ns` on
stderr. These runs check workload scaling and correctness. The single-VM calibration below uses separate, fixed iteration counts.


The normal → `SILK_SSA_SKIP=rotate` → normal cache control returned 42 in
all three runs. Skipping rotation changed the module hash from
`4fb7416e79d3` to `57248302c15f`. Restoring the normal pipeline reused its
cached code, reproducing the first module byte for byte. An unknown pass name
was rejected.

The shipping browser package passed the same feature check on
`wasm32-unknown-unknown`. LLVM produced 1,204,321 raw bytes and 320,932
gzip-9 bytes. Direct produced 1,425,178 and 468,974, respectively.
The ratios of 1.183 raw and 1.461 compressed both exceed the Stage 1
size limit of 1.15 for these shipping artifacts.

The 25-kernel track has a committed, seeded split of 12 diagnostic and 13
blind holdout programs. The holdout is reserved for the final gate.

The retained-tree build at two operations produced checksum
`4132472435036608045` in all four backend/engine combinations. The seven
restyle scenarios each passed an isolated two-operation check against a full
restyle. For example, typing produced `6233030215964173460` and mounting
produced `7288263839004640366`. Font parsing matched across five table
workloads and shaping across ten script/mode combinations using all five
pinned fonts. All three CSS document digests matched with the corrected direct
compiler. [The correctness matrix](workload-checksums.json) includes guest
arguments, fixture hashes and expected values.


## Corrected release corpus and artifact matrix

The final compiler at `silk-lang/silk@1eb47cf83` and the preceding
`ea15756c9` compiler both produced 785 passes, 45 runtime failures,
21 build failures and 49 skips on the 900-program optimizing-V8 corpus.
Every per-program status matched the archived direct rotation-fix run.
Relative to the 899-program direct baseline, the added
`rotated-loop-exit-value` passed. Relative to the 900-program LLVM baseline,
`foreign-libc-abs` remained a direct link failure. The archived
`suspension-native-depth-and-unit-retry` failure was a runner SIGSEGV.
The current runs timed out. The archived rotation-fix compiler also timed
out on that case when run under the same harness on this VM. All other
failure reasons matched after normalizing temporary checkout paths.
Corpus runs used correctness-only mode.
[Per-program outcomes](corpus-gate/release-correctness-direct.json)

The frozen workload checksums matched for all 34 cases across six projects on
both Wasmtime and optimizing V8. Seven WASI pairs and the browser pair passed
the feature check. The CSS and restyle direct builds use the corrected compiler.
The other artifacts use the shipping dev.109 compiler.
[Artifact sizes, features and hashes](paired-workload-artifacts.json)

## Single-VM calibration

Timing controls used the available KVM guest with the runner and its children
pinned to logical CPU 2. Guest builds and corpus compilation had finished.
The VM exposes five vCPUs, a quota of four CPUs and no frequency governor.
Host load and frequency outside the guest were unobservable. All pairs used
seed 1729. The browser and runtime controls used 15 pairs each. The browser
used fresh Node processes. Wasmtime and warmed V8 used three warmup pairs.
V8 tier-up used a fresh process per observation.

| Identical-input control | Time ratio | Two-sided 95% interval | Relative half-width | Limit |
| --- | ---: | ---: | ---: | ---: |
| Browser cold compile | 1.011 | 0.959–1.067 | 5.35% | 2.0% |
| CRDT typing, Wasmtime | 1.011 | 0.955–1.066 | 5.48% | 2.5% |
| CRDT typing, optimizing V8 | 1.035 | 0.974–1.110 | 6.59% | 2.5% |
| CRDT typing, warmed tiering V8 | 0.990 | 0.947–1.027 | 4.04% | 2.5% |
| CRDT typing, tier-up V8 | 0.961 | 0.915–1.007 | 4.79% | 2.5% |

Each typing sample ran 23 iterations at size 20,000 and returned 460023.
With distinct LLVM binaries on optimizing V8, the `-O1`/`-O2` time ratio was
1.039 (95% interval 1.025–1.054). Both binaries passed the same checksum.
To reproduce these inputs, compile `crdt-bench` with shipping LLVM normally
and then in a fresh cache with the shipping Clang on `PATH` and
`SILK_CLANG` pointing at [the optimization-level wrapper](../scripts/clang-O1).
The full artifact SHA-256 values appear in the raw report.

The pilot scaled all six CRDT workloads and three short font-parse workloads
on shipping LLVM. Each fixed count produced at least 320 ms of guest compute
in two samples on each of Wasmtime, optimizing V8 and warmed tiering V8.
[Fixed counts and expected checksums](vm-short-workloads.json)

For build controls, both arms compiled the same CRDT revision with shipping
LLVM. Each of the nine pairs started with separate clean checkouts and caches.
The cold, live leaf edit, live library edit and comment-only edit half-widths
were 7.57%, 2.32%, 4.43% and 15.07%, respectively. All exceeded 2%.
No-op builds averaged 48.31 ms and 47.97 ms in the two arms.

Relative half-width is half the two-sided confidence interval width divided by
the point estimate. The identical-input browser, runtime and build controls exceeded
their precision bounds. These measurements leave Stage 0B open. No candidate
performance trials or holdout timings were collected in this calibration.
[Raw paired samples, engine flags, build edits and intervals](vm-calibration.json)

### Counterbalanced browser and build controls

The original random order put one arm first in 11 of 15 browser pairs and in
seven of nine cold-build pairs. A separate control balanced adjacent pairs for
each scenario, keeping the artifacts, CPU, estimators, seed and sample counts
fixed. Both sets of observations are retained in the raw report.

| Scenario | Pairs | Time ratio | Relative 95% half-width | Precision limit |
| --- | ---: | ---: | ---: | ---: |
| Browser cold compile | 15 | 1.034 | 7.41% | 2.0% |
| CRDT cold build | 9 | 0.993 | 5.79% | 2.0% |
| CRDT live leaf edit | 9 | 0.998 | 1.49% | 2.0% |
| CRDT live library edit | 9 | 0.998 | 1.20% | 2.0% |
| CRDT comment-only edit | 9 | 0.995 | 6.79% | 2.0% |

The leaf and library controls met their precision limits in this run. No-op
builds averaged 50.56 ms and 47.42 ms. The browser and build runs recorded
zero cgroup CPU-throttle events. Linux reported 0 seconds of CPU 2 steal
during the browser run and 3.31 seconds during the build run. These guest
counters cover each entire run and cannot identify what delayed a given pair.
[Both control runs and counter deltas](vm-calibration.json)


### Six-project runtime control

Each arm ran the same seven shipping LLVM modules. Each engine used 15 pairs
per workload, seed 1729 and CPU 2. The nine short workloads used their
pilot counts. All other workloads used the registered correctness-matrix
arguments. All 4,080 measured invocations passed their registered checksum.
Wasmtime and both
warmed V8 modes ran three warmup pairs. Tier-up ran a fresh V8 process per
observation. These are independent suite runs with all projects interleaved.

| Engine | Suite ratio | Two-sided 95% interval | Suite half-width | Projects within ±2.5% | Workloads within ±2.5% |
| --- | ---: | ---: | ---: | ---: | ---: |
| Wasmtime | 0.9940 | 0.9881–0.9999 | 0.59% | 5/6 | 15/34 |
| Optimizing V8 | 0.9985 | 0.9882–1.0079 | 0.99% | 2/6 | 6/34 |
| Warmed tiering V8 | 1.0078 | 0.9970–1.0184 | 1.06% | 2/6 | 3/34 |
| Tier-up V8 | 1.0115 | 0.9928–1.0279 | 1.73% | 3/6 | 5/34 |

The suite limit requires both a relative half-width of at most 1% and
a point estimate within 1% of unity. Fresh-process tier-up met its separate
2.5% half-width limit in aggregate, with five of 34 workloads inside that limit.
The release campaign also requires
precision within individual projects and workloads. Those limits and the
browser and cold-build limits still prevent a Stage 1 candidate comparison.
[Arguments, module hashes, raw pairs and estimates](vm-suite-calibration.json)
