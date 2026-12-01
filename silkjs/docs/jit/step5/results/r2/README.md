# Increment R2: the regexp compiler's assembler additions

1 December 2026, lane C (remote machine), for Julia. Step 5, increment R2 of
[`../../../designs-draft/step5-regexp.md`](../../../designs-draft/step5-regexp.md) (sections 4.8
and 10), as [`../../../step1/plan.md`](../../../step1/plan.md) section 6.1 places it (after M1L;
asm_x64 is shared with Step 1, in separate sections). Built on the branch at `e05b2da` (M4).

## What landed

A section of its own in `jit/src/asm_x64.silk`, "SSE2 integer vectors, bit scans and data (the
regexp compiler)":

| Method | Instruction |
| --- | --- |
| `movdquLoad(Xmm, Mem)`, `movdquStore(Mem, Xmm)` | `movdqu` |
| `vector(VectorOp, Xmm, Xmm)` | `movdqa` (copy), `pcmpeqb`, `pcmpeqw`, `pcmpeqd`, `psubusw`, `por`, `pxor` |
| `pmovmskb(Reg, Xmm)` | `pmovmskb r32, xmm` |
| `bsf(Width, Reg, Reg)` | `bsf` |
| `bt(Width, Reg, Reg)`, `btMem(Width, Mem, Reg)` | `bt` on a register and on a bit string in memory |
| `data(&[u8])` | table bytes after the code, addressed with `leaLabel` |

`VectorOp` follows `PackedOp`: one enum whose value is the opcode byte, one method.

## Checks

| Check | Result |
| --- | --- |
| `encodings.py` | a `vectors` group of 167 cases (1,969 cases in all), each beside the bytes llvm-mc 22.1.8 assembles; `--check` passes |
| `asm_x64_tests` | 13 passed, 3 of them new and running code: `vectorCompareFindsAByte` (a 16-byte compare against a splat kept in data after a jump that shrinks, so the data moves), `bitTestsReadTables` (`bt` on memory and on a register agree with a 256-bit table for every bit), `vectorWordsRun` (`pcmpeqd`, `psubusw`, `pcmpeqw`, `pxor`, `por`, the stores) |
| `asm_x64_fixtures` | 18 passed |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 128 passed, 0 failed |
| `baseline_scripts.py`, release shell `3ea3bad` | 57 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| differential, `plain,observed,baseline,baseline-eager,opt,opt-eager,opt-stress,opt-reconcile`, `--count 500 --timeout 60`, seeds 1 to 500 | 500 agree; register backend in `opt` 1,041 functions. `plain` and `observed` ran on the release shell without JIT flags (the interpreter of the same build), since no engine file changed |

No engine file changed, so there is no budget or G3 reading: the engine and the code every
tier makes are byte for byte those of `e05b2da` (nothing calls the new methods yet).

## Decisions

- **No `align(n)` and no `movdqaLoad`.** `finish` shrinks jumps and moves every byte after them,
  so data after the code cannot keep an alignment. Every 16-byte read the compiler makes is a
  `movdqu`, which costs the same as `movdqa` on aligned data on current cores; `data`'s doc
  comment says the data carries no alignment. The register form of `movdqa` (a copy) is in,
  because the multi-unit skip compares one block against up to three splats.
- **`psubusw` and `pxor` now.** R5a's wide skip must stop at a unit above 255 (the
  interpreter's `Wide.findAny`), which SSE2 can only test unsigned through a saturating
  subtract; adding them here keeps the track's edits to this shared file in one increment.
- **`data`, not `bytes`.** `Assembler.bytes` already names the bytes emitted so far.
- **Machine setup.** This lane runs on its own container: Silk 0.1.0-dev.107 installed by hand
  from the release archive (the installer's GitHub API call is not available here), LLVM
  22.1.8, reference binaries built here: `~/bin/engine-de946cf` (budget reference),
  `~/bin/engine-025179d` and `~/bin/sjs-m0-025179d` (M0, for G3).
