# Increment 4x: the `am3` analyses (merge M4x)

2 December 2026, lane B (remote machine), for Julia. Plan: [`../../plan.md`](../../plan.md),
section 3, increment 4x; `defaults.md` item 2 keeps the line at 48.0 instructions per inner
iteration. Design: the step 1 design, section 5.7 (written first, with this increment).

## What landed

- **Ranges (`jit/src/ssa_range.silk`, new).** An interval for every `i32` value: constants,
  `and.i32` with a non-negative operand, `or.i32` and `xor.i32` of non-negative operands, `sar.i32`
  and `shl.i32` by a constant, the exact `add.i32`, `sub.i32` and `mul.i32`; the whole range for
  everything else, block parameters included, so one walk in instruction order suffices. An
  `add`, `sub` or `mul` whose exact interval fits in 32 bits, and for `mul` that cannot make -0
  (neither operand can be negative, or neither can be zero), is marked `I32_PROVEN` and loses its
  exit; the function is then compacted, which drops the exits no instruction names. The verifier
  accepts an exit-less `add`, `sub` or `mul` only when marked; the templates
  (`x64_opt_numbers.addSub`, `mul`) make no test for it. It runs at the end of the uncounted
  pipeline.
- **Element read reuse** (`ssa_simplify.commonValues`): a fast element read of the uncounted form
  is merged with an earlier read of the same array and index in its block when no element was
  written since. A second epoch, advanced by every element store into any array (two arrays may
  be one) and by what `changesArrays` names, says so. The later read and its exit go.
- **The store's old Int** (`x64_opt_elements.overInt`, `x64_opt_objects.overInt`): a `put.elem` over
  an element its block read as an Int (a `get.elem` of the same array and index, an `unbox.i32` of
  it before the store, no element written between) loads nothing from the element and tests
  nothing: the value it replaces held no count.
- **Also in this push** (`5f94c14`): the known-read fix's unreachable `to.ref` branch in
  `shapeArms` and `knownArms` goes, as its verification found.
- **Tests**: `jit_engine_tests.am3AnalysesKeepWhatNodeComputes` (an element read again after a
  store into the same array or another; a store over an element read as an Int, with the same
  array or another written between; products and sums at their ranges' ends, from
  `-2147483648 + r`; a product that is -0 seen through `1 / x`; the answer is node's), and the
  `am3` goldens (`ssa_tests.uncountedAm3`: one element read fewer, five arithmetic exits gone;
  `x64_ra_tests.goldenAm3Allocation`: `n` stays in its register).

## Not taken, and why

- **Truncation for -0.** The products of `am3` that can be -0 (`xh * l`, `h * xl`, `xh * h`) reach
  only truncating uses in the SSA, but exits name them, and the baseline code an exit resumes in
  may use the value on a path the optimized code pruned: an exit would hand it +0 for a -0. Proving
  that safe needs the bytecode's own uses after each exit, which no pass reads; the -0 tests stay.
- **Bounds-check and elements-pointer hoisting.** Both need the loop's induction variables tied
  to its trip count (`i` and `j` step by one while `n` counts down) and a proof that the loop
  keeps the arrays' length and storage. Neither analysis exists, and each is a pass of its own;
  their share of what remains is below.

## Checks (full level; no engine file changed)

On `ecc51b0` (release shell `~/bin/sjs-laneB-ecc51b0`; engine `~/bin/engine-b26e13b`, unchanged).

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass |
| `silk test --timeout 900` in `jit` | 130 passed (1 new) |
| `baseline_scripts.py`, release shell | 60 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| flavours `intloop,numloop,elements,intops,conversions`, 500, seeds 61001 to 61500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree |
| differential, the eight configurations, `--count 1500 --timeout 60`, seeds 60001 to 61500 | 1500 agree |
| memcheck, dev shell, the new test's program and `am3.js` at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 6 runs, outputs as the release shell's (and node's) |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| G3 (below) | every benchmark within 5% of M0 |
| interpreter budget | not run: no engine file changed (F2's measurement of `b26e13b` stands) |
| light check after merging F2's verification fix (`fafa985`) | `silk check` in the four packages pass; `silk test` in `jit`: 133 passed; `baseline_scripts.py`: 78 scripts agree; differential, the eight configurations, 500, seeds 64001 to 64500: 500 agree; flavours `intloop,numloop,elements`, 500, seeds 65001 to 65500: 500 agree; `am3` 92.8 per iteration |
| light check after merging increment 5b and its R1 verification (`50c162f`) | `silk test` in `jit`: 131 passed; `baseline_scripts.py`, release shell: 77 scripts at thresholds 1, 5, 60 and both stress modes agree; differential, the eight configurations, 500, seeds 62001 to 62500: 500 agree; flavours `intloop,numloop,elements`, 500, seeds 63001 to 63500: 500 agree; `am3` 92.8 per iteration (152,492,549 in optimized code), as on `ecc51b0` |

## Numbers

**`am3`, instructions per inner iteration** (callgrind of `am3.js` from
`step05/guards/tools/make_am3.py`, sha256 `d290b42d...`, at `--jit-opt=20 --jit-threshold=20`;
`opclass.py --iters 1642800`; before: the branch at `b26e13b`, after: `ecc51b0`; outputs
`am3-opclass-{before,after}.txt`):

| | per iteration | optimized code |
| --- | ---: | ---: |
| before (`b26e13b`, increment 4 with its verification's fix) | 114.7 | 188,439,700 |
| after (`ecc51b0`) | **92.8** | 152,492,549 |
| the gate's line | 48.0 | |
| clang, `kernels.c` `KINDCHK=1` | 38.4 | |

By SSA operation, per iteration:

| | before | after | change |
| --- | ---: | ---: | ---: |
| `get.elem` (3 reads, then 2) | 23.99 | 16.99 | -7.00 |
| `mul.i32` x4 | 23.26 | 19.26 | -4.00 |
| `add.i32` x8 | 19.99 | 16.99 | -3.00 |
| `put.elem` | 10.99 | 7.00 | -3.99 |
| `branch` | 10.89 | 8.94 | -1.95 |
| `jump` (back edge moves) | 6.19 | 4.22 | -1.97 |
| `sub.i32`, `and.i32`, `sar.i32`, `shl.i32`, `poll`, the rest | 19.40 | 19.42 | |
| total | 114.71 | 92.82 | -21.89 |

Checks per iteration: overflow 13.02 to 10.02, bounds 4.00 to 3.00, tag 3.16 to 2.16.

**What remains to 48.0** (after, by role, per iteration): arithmetic 24.4 (mostly the program's
own operations), checks 21.0 (compares 5.4 and their jumps
15.7: overflow 10.0, bounds 3.0, tag 2.2, the -0 tests of three products and the loop test),
moves 33.3 (frame-slot moves 13.9, register moves 13.7, heap moves 5.7), branches and jumps
8.1. By analysis, what each would remove (estimates from the loop's code, not measured): bounds hoisting the 3 bounds tests and their 3 compares
(6); elements-pointer hoisting the element address arithmetic (2 per access, 6); truncation the
-0 tests (about 2 per product that can be -0, 6); the rest is the twelve values the loop keeps for
eleven registers (increment 4, decision 7) and the overflow tests no range proves (`+ w_array[j]`,
`+ c`, `xh * h`, the loop counters).

**G3, by instruction count.** Whole-process callgrind of the x20 runs, `ecc51b0` against the M0
shell, both measured on this machine in this session:

| benchmark | M0 | 4x | change |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,914 | 1,600,776,871 | -9.21% |
| deltablue | 6,684,639,583 | 4,926,622,309 | -26.30% |
| crypto | 25,085,236,327 | 12,828,218,051 | -48.86% |
| raytrace | 21,060,712,836 | 20,890,237,314 | -0.81% |
| earley-boyer | 19,330,370,988 | 19,401,968,851 | +0.37% |
| regexp | 15,583,859,057 | 15,702,816,239 | +0.76% |
| splay | 1,773,530,631 | 1,775,152,548 | +0.09% |
| navier-stokes | 14,016,975,146 | 14,017,713,883 | +0.01% |

Crypto (am3 is its kernel) moves most; RegExp's +0.76% matches R1's own reading (+0.72%).

**G3 after merging F2's verification fix (`fafa985`, the branch at `6ac7902` with 4x).** M0 and
the merged shell measured one after the other on this machine, on the same file paths:

| benchmark | M0 | `fafa985` | change |
| --- | ---: | ---: | ---: |
| richards | 1,763,211,847 | 1,474,739,796 | -16.36% |
| deltablue | 6,684,637,029 | 5,053,929,640 | -24.39% |
| crypto | 25,085,530,475 | 12,985,783,296 | -48.23% |
| raytrace | 21,060,708,645 | 21,553,850,633 | +2.34% |
| earley-boyer | 19,330,369,824 | 20,213,147,458 | +4.57% |
| regexp | 15,906,180,716 | 15,703,319,669 | -1.28% |
| splay | 1,773,527,491 | 1,803,907,024 | +1.71% |
| navier-stokes | 14,016,974,411 | 14,017,713,805 | +0.01% |

Splay is back within 5% (+13.11% at `b1fb173d`, where the SSA verifier refused register code
whose only dependency was a watch; F2's verification fixed that in `501424b`). No compile of
RayTrace, EarleyBoyer or Splay is refused by the verifier now: `--jit-dump` shows only the front
end's refusals (RayTrace 1, EarleyBoyer 3, Splay 1). RayTrace (+2.34%) and EarleyBoyer (+4.57%,
+0.37% at `ecc51b0`) moved with 5b and F2, not with 4x, and refused compiles do not explain
them. M0's own RegExp count moved by 2% between this reading and the one above.
