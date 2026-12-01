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
then matched shipping LLVM on both Wasmtime and V8. The release restyle build
with the same compiler and a fresh cache exited with `silk: invalid module path`.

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
The freestanding object build remains open.
