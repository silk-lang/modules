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

## Verification

1 December 2026, a separate worktree (`wt/verify-r2`) at `45740b1` (the branch with R2 merged).

**Read against the design and the encoder.** Design 4.8 asks for `movdquLoad`, `movdqaLoad`,
`pcmpeqb`, `pcmpeqw`, `pcmpeqd`, `por`, `movdquStore`, `pmovmskb`, `bsf`, `bt`, `btMem`,
`align(n)` and a bytes method. All are there except `movdqaLoad` and `align`, whose omission the
decisions above explain correctly: `finish` moves every byte after a shrunk jump, data included
(the compaction loop copies everything between short references, and `leaLabel` targets go
through `movedAt` like any label), so no alignment survives. Each encoding was checked by hand
against the SDM: the mandatory 0x66 or 0xF3 prefix comes before REX in `head`, then 0x0F and the
opcode; `pmovmskb` puts the general register in the reg field and the XMM register in r/m; `bt`
puts the offset in the reg field and the tested register or memory in r/m (0F A3 /r); `bsf` is
0F BC with the destination in reg; memory forms go through the shared `memForm`, so rsp and r12
bases get their SIB byte, rbp and r13 their displacement, and indexes 8 to 15 set REX.X. The doc
comments hold: `bt` on a register reduces the offset modulo the width, `btMem` does not and takes
it signed, `pmovmskb` clears the rest of the destination, `bsf` leaves the destination undefined
on zero. Nothing overlaps Step 1's forms (no other method emits these opcodes). Every addition
has a user in R3 to R5a: `pcmpeqd` makes the all-ones of the prologue, `movdqa` copies the block
for the multi-unit skip, `psubusw` and `pxor` serve R5a's wide skip, `bt` and `btMem` the
bitmaps of 4.7. `movdqa`, `por` and `pxor` do what `movapd`, `orpd` and `xorpd` do bitwise; they
are kept as one enum value each, not a second code path, so the skip loop stays in the integer
domain and pays no bypass delay between `pcmpeqb` and `pmovmskb`.

**Targeted generator** (in the scratchpad, not kept): every register pair for the seven
`VectorOp` values, `pmovmskb`, and `bsf` and `bt` at both widths; 300 random memory operands
each (any of the 16 bases, any index but rsp, every scale, displacements 0, 8-bit, the 8 and 32
bit edges and random 32-bit) for `movdquLoad`, `movdquStore` and `btMem` at both widths; 4,272
cases a seed, plus 40 random programs of `jmp`, `je`, `leaLabel`, nops and `data` blocks of 1 to
200 bytes, with labels bound among data blocks after the code, so jumps shrink in front of data
that `leaLabel` addresses. The expectations are llvm-mc 22.1.8's bytes (`.byte` for the data),
run as a throwaway Silk test. Seeds 7 to 10: all agree. Seed 8's run also carried one
deliberately corrupted expectation, which failed, so the harness compares.

**Found and fixed here** (`f336e7c`):

- The `vectors` fixtures paired registers as (0,1), (1,9), (7,0), (8,15), (15,8): none set REX.R
  without REX.B. The source list now gives (8,7); the group keeps its 167 cases.
- `jit/README.md`'s encoder section did not list R2's forms, and said label jumps always use a
  32-bit displacement, untrue since `finish` shrinks them. It now names the SSE2 integer forms,
  `bsf`, `bt` and the data methods, says data among the code carries no alignment, and says
  `finish` moves the bytes after a shrunk jump.

**Checks on `f336e7c`:** `encodings.py --check` passes; `asm_x64_tests` 13 passed;
`asm_x64_fixtures` 18 passed; `silk check` in `jit` passes; `silk test --timeout 900` in `jit`
128 passed, 0 failed. Nothing new came in from the branch, and the change touches no engine or
shell file and no compiled code path, so the shell, baseline and differential runs of R2 stand.
