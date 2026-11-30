# Silk limitations

Current workspace toolchain: Silk `0.1.0-dev.104+84d13749844f`. No compiler or stdlib patches.

## Managed task subprocesses on Windows

- Status: [silk-lang/silk#3034](https://github.com/silk-lang/silk/issues/3034), still open on `0.1.0-dev.104+84d13749844f`.
- Native automation targets macOS and GNU/Linux, as the existing layout gate did. Browser CDP needs independent bidirectional descriptors 3 and 4; smoke, incremental and benchmark tasks need stdin, captured output, deadlines and child cleanup.
- `silk.system.subprocess` exports `Subprocess`, `SpawnOptions` and `Stdio` only on supported Darwin/GNU targets. Importing these names with `silk check --target x86_64-pc-windows-msvc` produces `SEM0014`. The blocking `ChildProcess` service closes stdin and cannot replace this protocol.
- Reproduction candidate: a package whose main imports those three names and calls `SpawnOptions.make()`, checked for `x86_64-pc-windows-msvc`. The task migration does not modify the compiler or substitute a shell/interpreter process bridge.
- Clean cutover: standalone Python/Node/shell automation has been removed. Managed-process tasks explicitly reject Windows until this capability exists; no interpreter runner or compatibility path remains. Specification/encoding maintenance and fixture-font generation do not require the managed-process API.
