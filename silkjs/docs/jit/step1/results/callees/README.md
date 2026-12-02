# The method values of a shape dispatch's arms as constants (`callee`)

2 December 2026, lane B (remote machine), for Julia. Handover 2 after increment 4x, from the gap
note ([`../gap/README.md`](../gap/README.md), "Handovers", at `50baf8c`). Design: the step 1
design, section on exit records (a paragraph and an `ENTRY_OBJECT` row added with this change).

## What was wrong

In Richards' function 9 the scheduler calls `this.currentTcb.run()` through a shape dispatch of
four arms. The method read's value (a `value`, two registers) was read in each arm only by
`inline.frame` and by the exit records of the inlined body. It was live from the read to the
end of the last body: each arm of the dispatch wrote the arm's closure into it, and it held a
pair of registers (or its home slot) through every body.

## What changed

- **`callee k`** (`ssa.Op.Callee`, new): the one closure of exact inline target k, a `value`
  constant (`Own.Imm`). The verifier allows it only in the uncounted form, for an exact target,
  and only as the operand of `inline.frame` or in an exit slot; an instruction or an edge that
  reads it is refused.
- **`ssa_consts.callees`** (new), run by `x64_lower` after the uncounted pipeline, for the
  register backend only. Where an `is.callee v, k` of an exact target branches to a block that
  only that edge reaches, every block that block dominates has v equal to k's closure. There the
  `inline.frame`s and exit slots that name v name a `callee k` made at the arm's start (slot mode
  `Imm`). Edge arguments and drops are left as they are.
- **Register backend.**
  - A `callee` has no units (SHAPE_CONSTANT) and no code. Its place is the Object tag and a new
    word kind, `WORD_SYMBOL`, the closure's relocation symbol, registered once per `callee`.
  - The moves and `load64` load a `WORD_SYMBOL` with `movabs` (`movSymbol`). So `bodyRecords`
    writes the closure into an inlined body's record at a call with no further change.
  - `knownArms` writes the read's value on an arm only when the value is live where the arm's
    block starts (`coversStart`).
  - `armEntry` and the arm label look past the `callee`s at a block's start.
- **Exit records.** A new entry kind `ENTRY_OBJECT` (18). Its operand is the distance in bytes
  from the operand word to an 8-byte word after the exit tables' partial chunks. `x64_exits`
  appends one such word per distinct symbol, filled by an `Absolute64` relocation
  (`Assembler.data64Symbol`), and turns each such entry's symbol into that distance as it
  writes the chunk. A chunk shared by several records sits at one place, so its distance is the
  same for all of them. `jitFrameExit` hands `decode` the operand word's address; the value is
  written with a count like any Object.

## Decisions

- **Constants in the SSA, not a backend rematerialization.** The arms' readers are exits and
  frame names, which already name constants (`imm`, `box.i32`). A value with no units costs the
  allocator nothing, and the verifier can say where it may appear.
- **Only after the pipeline, only for the register backend.** No pass of either pipeline, and
  not the slot backend, sees a `callee`, so none of them has to learn it.
- **The address lives in the exit tables, not in the record's words.** An entry has a 32-bit
  operand, and the code is linked again for another address (`Code.link`), so the address has
  to be a relocated 64-bit word. The 16-bit constant of `ENTRY_TAGGED_PAYLOAD` cannot hold it.
- **A single known target (`check.callee`, `knownOne`) is not changed.** Its body follows the
  test in the same block, the read is narrowed to a ref first (`skipOrJoin`), and the handover
  measured only the dispatch.
- **New baseline scripts.** `t105` (written as t81, renumbered into the Step 1 range): exits from
  inside each arm's body (an Int overflow, a field of another type, a helper that throws) and
  calls from a body, then a fifth class. In the same commit, `t80` became `t104` (Step 4 owns
  `t80` to `t99`, defaults.md item 6).

## Measurements

Every Richards number below comes from the release shell running `x20-richards.js` with
`--jit-opt=20 --jit-threshold=20` under callgrind. Function 9 is read over 3,830,889 iterations
(`opclass.py --region 8`), and Ir is that of the optimized code. Each row names its tree.

| Tree | What it has | Per iteration | Optimized code Ir |
| --- | --- | ---: | ---: |
| `d241361` | 4x | 246.9 | 945,658,222 |
| `655f3dd1` | check.deps (handover 1), before merging | 229.2 | 878,039,854 |
| `15ac98fa` | handover 1 merged with item 3c and R3 | 222.1 | 851,009,308 |
| `15ac98fa` + this change | handover 2 | 219.6 | 841,360,223 |

The gain of this change is the last two rows only: 2.5 instructions an iteration, 9.6M of
optimized code. Most of the drop from `655f3dd1` to `15ac98fa` is item 3c's (slot lists kept in
registers). Lane A's 1,006.9M at `e9cef45` is their reading of their tree; I did not measure it.

By class, between the last two rows: frame moves 25.50 to 24.22, register moves 17.26 to 16.03,
the rest unchanged. By op, `get.field` (the dispatch's arms, which no longer write the value)
80.83 to 78.37. The method value now lives from its read to the dispatch's general call
(`[453, 501]`), where at `655f3dd1` it lived to the end of the last body (`[435, 3212]`).

The gap note expected 7.6 register moves and about 2.5 frame moves an iteration, on `50baf8c`.
On the merged tree the change saves 2.5 an iteration. The value no longer holds its two
registers through the bodies. I have not traced why the rest of the estimate does not show up.

G3 (callgrind, eight benchmarks at x20), this change against the same tree without it
(`15ac98fa`, shell dm1) and against M0:

| benchmark | M0 | `15ac98fa` (dm1) | this change | vs dm1 | vs M0 |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 1,763,211,847 | 1,315,273,353 | 1,306,823,821 | -0.64% | -25.88% |
| deltablue | 6,684,637,029 | 4,983,597,883 | 4,987,204,693 | +0.07% | -25.39% |
| crypto | 25,085,530,475 | 13,033,126,381 | 13,015,131,811 | -0.14% | -48.12% |
| raytrace | 21,060,708,645 | 21,524,952,274 | 21,553,250,848 | +0.13% | +2.34% |
| earley-boyer | 19,330,369,824 | 20,222,529,789 | 20,233,829,204 | +0.06% | +4.67% |
| regexp | 15,906,180,716 | 15,291,672,661 | 15,292,065,817 | +0.00% | -3.86% |
| splay | 1,773,527,491 | 1,808,895,168 | 1,809,115,611 | +0.01% | +2.01% |
| navier-stokes | 14,016,974,411 | 14,017,832,074 | 14,017,840,839 | +0.00% | +0.01% |

No engine file changed, so the interpreter rule does not apply.

## Tests and checks

- `ssa_tests.calleesNameTheArmsClosure` (new): a hand-built function. The arm of an exact
  `is.callee` gets one `callee` that its frame and its exit name (mode `Imm`); the other block
  still returns the argument; a return that reads a `callee` is refused ("a callee read by an
  instruction").
- `tests/baseline/t105.js` (new), as above. Before the merge it was checked with `--jit-dump`:
  all four arms of its dispatch get a `callee`, with 15 frame exits, one of them from an
  inlined body.
- Results on this change (shell rm1, tree `15ac98fa` + this change):
  - `silk test` in jit: 146 passed, 0 failed.
  - baseline scripts: 84 scripts agree at thresholds 1, 5, 60 and in both stress modes.
  - differential, 8 configurations x 1500 (seed 76001): 1500 agree.
  - flavours protos, method, globals, writes x 1500 (seed 77001): 1500 agree.
  - `gen_watches` 1500 programs (seeds 3001 to 4500): 0 failed.
  - `gen_calls` 600 programs: 0 failed.
  - memcheck of t105 and t79 in the dev shell, plain and both stress modes: 0 errors.

After merging the branch (R4, R5a, the check.deps verification; regexp source came in), on the
rebuilt shell (rm2):

- `silk test` in jit: 150 passed, 0 failed.
- baseline scripts: 86 scripts agree (t104, t105, t106 included).
- differential, 8 configurations x 500 (seed 78501): 500 agree; flavours x 500 (seed 79501): 500 agree.
- `gen_watches` 300 programs (seeds 12001 to 12300): 0 failed.
