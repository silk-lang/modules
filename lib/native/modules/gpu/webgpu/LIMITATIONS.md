# Silk limitations

Current workspace toolchain: Silk `0.1.0-dev.104+84d13749844f`. No compiler or standard-library patches are used.

Earlier dev.27-dev.32 limitations (nullable native callbacks [#2540](https://github.com/silk-lang/silk/issues/2540), phantom lifetimes on `extern "C"` records [#2541](https://github.com/silk-lang/silk/issues/2541), mixed callback invocation modes [#2546](https://github.com/silk-lang/silk/issues/2546), Apple compact-unwind personalities [#2547](https://github.com/silk-lang/silk/issues/2547), float-to-integer software trunc [#2561](https://github.com/silk-lang/silk/issues/2561), portable `f64.atan2` [#2539](https://github.com/silk-lang/silk/issues/2539), and published Windows compiler targets [#2542](https://github.com/silk-lang/silk/issues/2542)) have been resolved and their workarounds removed.

## LIMITATION-1: `f32.min`/`f32.max` compile to branch chains

- Report: [silk-lang/silk#2566](https://github.com/silk-lang/silk/issues/2566).
- Observed: the stdlib's NaN- and signed-zero-ordering `min`/`max` cost 16 Ir per clamp against 3 for plain selects (`minss`/`maxss`). `silk#2567` (dev.29) brings that to 7.9 Ir; swapping the helpers for `f32.min`/`f32.max` still adds 0.5% Ir to the vector bench, so they stay.
- Workaround: `lib/graphics/modules/vector/src/strips.silk`, `layer.silk`, and `paint.silk` use select-based `minF32`/`maxF32` (and `minF`/`maxF`); inputs there are always finite, so the values are the same. Measured with the faster float-to-u32 conversions in the same change: on the icons benchmark `Rasterizer.fill` went from 1.42 G to 1.25 G Ir and `pushClipped` from 131 M to 68 M, with byte-identical output.
- Sites: `lib/graphics/modules/vector/src/strips.silk`, `lib/graphics/modules/vector/src/layer.silk`, `lib/graphics/modules/vector/src/paint.silk`.

## LIMITATION-2: Windows managed subprocesses unavailable

- Report: [silk-lang/silk#3034](https://github.com/silk-lang/silk/issues/3034).
- Reproduction: import `silk.system.subprocess { Subprocess, SpawnOptions, Stdio }` in a native task and compile for `x86_64-pc-windows-msvc`. The Windows target does not export these declarations (`SEM0014`).
- Impact: the POSIX Silk Chromium/CDP and timeout-managed executable harnesses cannot be compiled for Windows using that API. Native `gpu-webgpu` itself cross-checks cleanly for `x86_64-pc-windows-msvc`, and build/provisioning plus CPU pixel validation remain Silk tasks.
- Unsupported operations: Windows timeout-managed ABI/native/pixel execution and the browser task. The legacy Python/Node launchers have been removed rather than maintained as compatibility paths; the required prerequisite is a published toolchain with Windows managed subprocess support.

## Browser callback ABI

The browser backend uses explicit callback tokens and exported completion functions rather than assuming access to an exported wasm function table. This is an ABI design choice, not a compiler limitation.
