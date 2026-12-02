# Register pressure in Richards' function 9: a measurement spike

2 December 2026, for the planning decision on the register backend. The question was whether the
remaining Richards gap (function 9, `runRichards` with `schedule` and the task bodies inlined) can
be closed by changing how values cross calls (lever 1) or by a one-word value representation
(lever 2). Every code change here is a spike on a local branch (`spike-pressure`), never pushed;
the commit hashes below name those local commits. Only this note is pushed.

## How it was measured

The gap note's recipe ([`../gap/README.md`](../gap/README.md)), release shells built with
`silk task release`, all on this machine in one session:
`valgrind --tool=callgrind --dump-instr=yes $S --jit-opt=20 --jit-threshold=20 --jit-dump
--jit-stats x20-richards.js` from `modules/jit/prof/bench/fixed`, then
`2026-11-30-evidence/tools/breakdown.py` and `step05/guards/tools/opclass.py ERR CG --iters
3830889 --region 8`, then the gap note's `frames.py` and `regmoves.py`. Crypto the same way from
`x20-crypto.js`, `am3` being optimized region 7 (function 2), per turn of its inner loop
(59,513,275 turns over the run: the count of its `put.elem`; 5,309,961 calls).

**Which number is "836.9M".** The gap note's last reading, 836.9M at 218.5 an iteration, is
function 9's region total from `opclass.py` (218.5 x 3,830,889 = 837.0M), not `breakdown.py`'s
`code:opt`, which counts all optimized code (918.9M on the head here). This note reads the
targets, 800M and 650M, against function 9's region total, and gives `code:opt` beside it.

Columns of the tables: function 9's region total over the run; per schedule-loop iteration its
instructions, frame moves, register moves and jumps (opclass's role columns, as the gap note
reads them); `frames.py`'s split of the frame moves into stores and loads; units spilled in
function 9's allocation.

## Baseline: the branch head `f5a55bf`

| | Richards |
| --- | ---: |
| function 9 over the run | 838.0M |
| `code:opt` (all optimized code) / whole run | 918.9M / 1,361.6M |
| function 9 per iteration | 218.7 |
| of which frame moves / register moves / jumps | 24.13 / 15.06 / 8.91 |
| frame moves by `frames.py` | 23.64 (7.12 stores, 16.52 loads) |
| spilled units in function 9's allocation | 38 |

1.1M (0.3 an iteration) above the gap note's 836.9M: the held-mode merge landed since.

`am3`: 5,320.4M over the run, 89.4 instructions a loop turn, of which frame moves 14.93, register
moves 14.89, jumps 2.18; its allocation spills 14 units in 184 bytes of homes.

The dispatch's fallback call is `v123 = call v116, v122` in block b14 (the general arm after four
`is.callee` tests of `v116`, the task's `fn`), position 500 of the allocation, a hard safepoint.
Live across it: v4 ref, v51 value, v65 ref, v92 ref, v94 ref, v112 optref, v115 ref, v116 value,
8 values in 10 general registers (the SSA has been renumbered since the gap note; these are its
v4, v51, v65, v88, v90, v105, v107, v108). After the call every one of them starts a new segment
at 501, and the scan then evicts most of them in the task bodies (v4 at 587, v92 at 587, v112 at
625, v115 at 644, v94 at 928, v65 at 1304; v51 is in its home from 501).

## Lever 1: values across calls

### 1a: the fallback call as a soft safepoint (local `b166e75`)

**What was built.** `x64_opt_calls.needOf` gives a call `SAFEPOINT_SOFT` when it is a dispatch's
fallback (its block is the false target of a `branch` on `is.callee` of its own callee); every
other call stays hard. A soft safepoint cuts no segment, so the hot arms keep the values in the
registers they had and no value is stored at its definition because of the call. The `call`
template, for a soft call, stores every live register to its home first (`Opt.spill`, before
anything is clobbered), pins and maps what lives across the call position (the call's operands
and what its exit names included, not only what lives past it), calls as before, and after the
answer and the adoption loads every live value back from its home (`Opt.reload`, all registers,
callee-saved ones too). All of that is in block b14, which never runs.

| | base | 1a |
| --- | ---: | ---: |
| function 9 over the run | 838.0M | 828.2M |
| `code:opt` | 918.9M | 909.7M |
| function 9 per iteration | 218.7 | 216.2 |
| frame / register moves / jumps | 24.13 / 15.06 / 8.91 | 22.37 / 14.26 / 8.91 |
| `frames.py` | 23.64 (7.12 st, 16.52 ld) | 21.88 (6.81 st, 15.06 ld) |
| spilled units | 38 | 37 |
| `am3` per loop turn | 89.4 | 89.4 (no call in its loop) |

It buys 2.6 an iteration, 9.8M. The back edge no longer loads v51 and v65 (the `jump` loads fell
from 4.63 to 0.63), but without the cut nothing splits the long values either: v4, v51 and v65
are now evicted at the loop's start (277) for the whole loop, and v4 is loaded 5.85 times an
iteration instead of 4.00. The stores at definition the call forced were not the cost, as the gap
note's (a) found: each crossing value is spilled for want of a register anyway.

**Sound as built.** At the call every live value is in its home, the map and the pins name the
homes, the exit (`LEAVE_WITH`, the call declined or threw) names the homes, and every value is
reloaded after; the homes are not written during the call. Baseline script `t79` is written to
reach a dispatch's general arm (four shapes, then a fifth). A real implementation would lay the arm out of the loop's
body (it costs no instruction here but takes code bytes inside the loop), and would want a split
of its own at that point, since the cut was doing useful work (below, 1a with X).

### 1b: values that cross the call in callee-saved registers (local `9dce36b`, on 1a)

**What was built.** 1a, and the fallback call's Need blocks the eight caller-saved registers (rax
rcx rdx rsi rdi r8 r9 r10), so a segment that crosses it can take only rbx, r14 or r15, or its
home. The spike still stores those three to their homes at the call and reloads them after, so it
is sound for the same reasons as 1a; the design proper would keep them in their registers across
the call with no reload, which needs the call stubs to preserve rbx, r14 and r15 and nothing to
write a home during the call; the stack maps and exit records then still name the homes, which
were stored at the call. For the dispatch, whose call never runs, the two versions run the same
instructions.

| | base | 1b |
| --- | ---: | ---: |
| function 9 over the run | 838.0M | 839.3M |
| `code:opt` | 918.9M | 921.4M |
| function 9 per iteration | 218.7 | 219.1 |
| frame / register moves / jumps | 24.13 / 15.06 / 8.91 | 23.97 / 15.57 / 8.91 |
| `frames.py` | 23.64 (7.12 st, 16.52 ld) | 23.47 (6.28 st, 17.19 ld) |
| spilled units | 38 | 36 |
| `am3` per loop turn | 89.4 | 89.4 |

Worse than 1a and slightly worse than the base: with the call cold, 1a already gives the crossing
values all eleven registers, and 1b gives them three. 1b only pays where a call runs and values
cross it hot; Richards' function 9 has no such call in its loop, and `am3` has none at all.

### A third lever found on the way: exit-only tails in their homes (X)

Reading who uses the eight values in the loop: v51 (the `queue` local, a `value`), v65 (the
`schedule` closure) and v94 (a task body's closure) have no reader in the loop that emits code.
v51's one code read is a `call.arg` before the loop, v65's and v94's a `check.callee` before
their bodies; after that only exit records and `inline.frame` (no code) name them (86, 572 and
539 exit records). They hold four of the ten registers through the dispatch for the exits alone.

**What was built** (`x64_ra`). Liveness also computes, per root, the last position where code
reads it (operands, slots operands and edge arguments; not exit records, not `inline.frame`),
extended to the end of a loop it is read in and defined before. From one past that position the
unit is in its home from the start (a pre-spilled segment the scan skips), the value is stored at
its definition, and every exit record and stack map names the home, as they already do for a
spilled segment. Two versions:

- **X, every such tail** (local `f2457d2`): also values made inside the loop, whose tail is short
  and which then pay a store at their definition on every iteration.
- **X outer** (local `667a4c7`): only a value defined before a loop that its tail reaches, so
  that its store runs outside the loop.

| | base | X | X outer | 1a with X outer (`48706de`) |
| --- | ---: | ---: | ---: | ---: |
| function 9 over the run | 838.0M | 829.3M | **811.8M** | 818.8M |
| `code:opt` | 918.9M | 911.5M | 892.4M | 900.1M |
| whole run | 1,361.6M | 1,355.8M | 1,339.9M | 1,347.8M |
| function 9 per iteration | 218.7 | 216.5 | 211.9 | 213.7 |
| frame / register moves / jumps | 24.13 / 15.06 / 8.91 | 22.76 / 14.16 / 8.91 | 17.97 / 14.37 / 8.91 | 19.81 / 14.37 / 8.91 |
| `frames.py` | 23.64 (7.12 st, 16.52 ld) | 22.40 (11.11 st, 11.29 ld) | 17.67 (6.47 st, 11.20 ld) | 19.52 (6.47 st, 13.04 ld) |
| spilled units | 38 | 10 | 15 | 15 |
| `am3` per loop turn | 89.4 | 91.1 | 89.0 | 89.0 |
| `am3` frame / register moves | 14.93 / 14.89 | 12.85 / 18.70 | 14.75 / 14.72 | 14.75 / 14.72 |

X outer takes 26.2M off function 9 (6.8 an iteration, 6.2 of them frame moves). Through the
dispatch v51, v65, v92 and v94 now have no register: 5 units of the 10 are left (v4, v112, v115,
v116 as a pair). What remains of the frame moves is mostly v4 (the scheduler, 31 code reads in
the loop), still evicted in the task bodies at 625 and loaded 4.0 times an iteration, and v115
1.87. In `am3` the array references `this.array` and `w.array` (read through their element
lists) and `this`, `w`, `x` become tails: spills 14 to 8, 0.4 a turn, 21M over the run.

1a on top of X outer is worse than X outer alone (213.7 against 211.9): without the cut at the
fallback call, v4 is evicted for the whole loop instead of from 625 on. The cut was working as a
split point. That is the allocator's missing splitting showing again, not a cost of the soft
call.

**Sound as built.** A tail covers positions where only exit records read the value; an exit
record names the home there (`placeAt` gives the home of a segment without a register), stack
maps at safepoints already name homes, the value is stored at its definition (a block parameter
on its edges, as for any value stored at definition) and nothing writes the home afterwards. The
golden allocation text of `am3` in `x64_ra_tests` changes, so `silk test` reports that one test
as failed; that is the expected text change, not a wrong allocation. A real implementation would
update that golden text, decide the "outer" rule by the loop depth of the definition against the
tail's rather than by any loop reached, and take the same tails for `f64` units.

## Lever 2: two-word values

**How counted.** From the `--jit-dump` Assignment of the base: each value line gives its type and
segments; the hull from its first to its last position is what the scan sees. Per position,
general register demand is the units whose hull covers it (a `value` 2, everything else but `f64`
1), and the same with every value as one unit. The safepoint lines (`sp @N ... live [...]`) give
the types live across each safepoint. Register moves were split by destination and immediate
(a small immediate, 0 to 16, written into a register is a tag word); frame moves by home slot
(`frames.py`, whose by-slot lines mark a pair's payload word).

**Function 9.**

- Through the dispatch (position 500): 8 values, 2 of them `value` (v51, v116: 4 units) and 6
  single-word (5 `ref`, 1 `optref`: 6 units). One word each: 8 units instead of 10.
- At its safepoints: over all 74, 151 `value` against 218 single-word (155 `ref`, 44 `optref`, 10
  `i32`, 9 `slots`); over the 27 inside the loop, 43 `value` against 173 single-word.
- Over the loop's positions (277 to 3588), hull demand 13.38 units on average with two-word values
  and 11.89 with one word; positions above eleven units 1,943 and 1,552. The long values are
  mostly references already; the `value`s are mostly short (a field read's result unboxed or
  tested at once): of the 214 `value`s defined in the loop, 2 have a spilled piece.
- Moves an iteration a one-word value would free: tag words written into registers, 4.85 (3.17 in
  known method reads that write a closure as tag and pointer, 1.12 in `box.optref`, 0.42 in edge
  moves); `box.optref`'s copy of the pointer into the payload register, 0.88, since one word makes
  the optref and its box one register; half the frame moves of `value` homes, 1.4 of 2.81 (2.0 of
  those are v51's back-edge loads, which X already removes). About 6.7 an iteration in all
  before X, 26M over the run; about 5.7 after X (22M). Freed registers: 2 units through the
  dispatch (1 after X, which leaves only v116 there as a pair).

**`am3`.** Across the loop's safepoint (its poll) 16 values live, every one single-word (10 `i32`,
4 `ref`, 2 `slots`); inside the loop the only `value`s are the two `get.elem` results, each live
for two positions before its `unbox.i32`. Hull demand 16.03 units with two words and 15.97 with
one. Its pressure is sixteen single-word values for eleven registers; a one-word representation
frees no register there and at most the tag handling of its two element reads, under 2 of 89.4
a turn.

**Estimate.** In function 9 a one-word representation is worth about 22M to 26M in moves, plus
what one or two freed units through the dispatch save in evictions, which X measures from the
other side: freeing 5 units through the dispatch took 6.2 frame moves off. Proportionally, 1 to
2 units would be worth 1 to 2.5 an iteration more (4M to 10M). In `am3` it is worth nothing in
registers. It is a layout change for the whole engine (object slots, the exit records' kinds, the
baseline templates), which this spike did not build.

## Checks

| check | 1a | 1b | X | X outer | 1a with X outer |
| --- | --- | --- | --- | --- | --- |
| `silk test --timeout 900` in `jit` | 154 passed | 154 passed | 153 passed, 1 failed (`am3` golden allocation text) | 153 passed, 1 failed (same) | 153 passed, 1 failed (same) |
| `baseline_scripts.py`, the spike's release shell | 92 scripts agree at thresholds 1, 5, 60 and both stress modes | same | same | same | same |
| the eight `x20-<bench>.js` | all print `done` | all | all | all | all |
| differential, `plain,baseline,baseline-eager,opt,opt-eager,opt-stress,opt-reconcile`, seed 96001, 300 | 300 agree | 300 agree | 300 agree | 300 agree | 300 agree |
| the same with `--flavors elements,loop,fields,tests,equality`, 300 | 300 agree | 300 agree | 300 agree | 300 agree | 300 agree |

No mismatch, so the numbers above are real for what each spike builds. The differential's own
programs reach the register backend's inlining (214 inlined bodies in `opt` on the first 300)
but are not known to take a dispatch's general arm; `t79` in the baseline scripts is written
to.

## Conclusion

- **800M is reachable, by X, not by lever 1.** X outer alone brings function 9 to 811.8M. Lever 1
  is worth 9.8M at most (1a) and, combined with X, costs 7M, because the hard call's cut was
  splitting v4's interval. With X, the remaining 11.8M to 800M are about what one-word values
  would free in moves (22M to 26M) or what lane B's handover of a dispatch's method values as
  constants already promises (the 3.17 tag and 3.17 pointer immediates of known method reads,
  24M). So X with either of those, about 785M to 790M, reaches 800M on these numbers; X alone
  does not quite.
- **Of the two levers asked about, lever 2 is the larger in Richards and worth nothing in
  `am3`; lever 1 is small in both.** 1b should not be built for Richards: its call is cold, and
  in the hot calls elsewhere it would be weighed on its own.
- **650M does not look reachable by register allocation.** After X outer, function 9 runs 211.9
  an iteration, of which 18.0 frame moves, 14.4 register moves and 8.9 jumps: 41.3. 650M is
  169.7 an iteration, 42.2 less. Even taking every frame move, register move and jump out leaves
  170.7 an iteration, about 654M. The rest of the iteration is heap loads and stores (69.2), checks (45.5) and other
  compares and branches (46.6): 650M needs fewer field reads and checks (the front end's work,
  such as the repeated `check.deps` of the gap note's handover), on top of allocation work. Of
  the allocation work, the next lever after X is splitting: v4 alone is loaded 4.0 times an
  iteration after its eviction in the task bodies.

Local spike commits on `spike-pressure` (not pushed): `b166e75` 1a, `9dce36b` 1b, `f2457d2` X,
`667a4c7` X outer, `48706de` 1a with X outer, all on `f5a55bf`.
