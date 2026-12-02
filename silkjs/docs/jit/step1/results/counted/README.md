# Counted loops: steps and indexes proved once in front of the loop (`counted`)

2 December 2026, lane B (remote machine), for Julia. Item 1 of the coordinator's am3 list:
induction variables tied to the trip count, then bounds-check hoisting and elements-pointer
hoisting over counted loops. Design: the step 1 register backend design, section 5.8 (new).
Commit `4a2b271e`.

## What was wrong

am3's inner loop (`while (--n >= 0)`, reading `this_array[i++]` and `w_array[j]`, writing
`w_array[j++]`) tested on every turn what the loop's shape already decides. Each step of `i`,
`j` and `n` had an overflow test, and each element access tested its index against the
array's count and loaded the array's storage. At 92.9 instructions an iteration (shell rm2),
those were 10.0 overflow checks and 3.0 bounds checks, plus the storage loads.

## What changed

- **`ssa_counted.counted`** (new pass, `jit/src/ssa_counted.silk`). It runs on the uncounted
  form after `thread` and before `slots`; `PASS_COUNTED` turns it on, and the shell switch
  `--jit-no-counted` turns it off. It takes a loop with:
  - one entry edge and one back edge (the back edge from a block the header dominates);
  - `i32` parameters whose back-edge argument is the parameter plus or minus the constant 1,
    computed in a block that dominates the latch (the step variables);
  - a branch on a comparison of one step's result against a bound defined outside the loop,
    one edge leaving the loop (the counter).
- **In front of the loop.** The guards use the exits of the front block (see Decisions).
  1. The number of turns follows from the counter's start, its bound and the comparison: a
     `guard` that there is a turn.
  2. For each step variable, its last value (start plus or minus the turns), as an `add.i32` or
     `sub.i32` with its exit. That checks once that no step overflows; the steps in the loop
     become `I32_PROVEN` and lose their exits.
  3. For each array read or written by a step variable at a plain `get.elem` or `put.elem`
     (the array a `check.array` defined outside the loop), a `check.index` of the first and
     the last index.
- **Element storage.** When no instruction of the loop can change an array's length or
  storage, the pass loads each array's storage once in front (`elements`). The loop's
  accesses take that value as their slots operand, and read and write through it.
- **New operations** (`ssa.Op`), with verifier rules (`ssa_verify`), lowering
  (`x64_opt_elements`) and a verifier test (`ssa_tests.verifierElementStorage`):
  - `guard a`: exits unless the bool a is true;
  - `check.index a, b`: exits unless the i32 b is an index below the count of the array a;
  - `elements a`: the storage of the array a, a slots value.

  An element access through storage addresses the element from that pointer: a constant
  index as a displacement, an index in a register with two `lea`s.
- **Allocator** (`x64_ra.readsArray`). An access through storage no longer reads its array
  for liveness, weights or the uses count (`x64_opt`). Without this, each array stayed live
  through the loop next to its storage pointer, and am3 measured 88.0 instead of 81.1.

## Decisions

- **Guards in front take the exit of the front block's last pure instruction.** The front
  block must end in a jump to the header. Its last instruction with an exit whose operation
  can run again (unboxes, tag and shape tests, the checks above, i32 arithmetic) gives the
  exit. My first version looked for an exit at the header's first pc. That compared pc 5 with
  the loop's pc 4 in most functions, so most loops were skipped without any error.
- **i, j and n are not tied into one variable.** Exits inside the loop name all three, so
  dropping two would need exits that compute a value from the third. The overflow tests are
  gone either way, and what is left of each step is one `add`.
- **Only loops whose test is on a step's result.** A while-form loop that tests a variable
  before stepping it is left alone, as is a loop with more than one back edge.
- **An unprovable store keeps every check.** If a loop has a `put.elem` the pass cannot prove,
  or anything that can change an array (a call, a `push`), no access gets storage. The steps
  are still proved.
- **Poll exits keep their dead locals.** The loop's poll still names `l`, `h` and `m`, which
  the bytecode does not read again from the header. This is the step 1 design (exits that can
  hand the frame to the interpreter keep every local, for the debugger), and this change
  leaves it as it is.

## Measurements

am3 is `am3.js` (crypto's `am3` with its own shapes and sizes) under callgrind with
`--jit-opt=20 --jit-threshold=20`, read over 1,642,800 inner iterations (`opclass.py
--region 0`). Richards as in the callee note: function 9 over 3,830,889 iterations.

| Shell | Tree | am3 per iteration | Richards function 9 |
| --- | --- | ---: | ---: |
| rm2 | `82aeb385` (callee change merged) | 92.9 | 219.6 |
| cnt6 | that tree merged to `f25c6e0b`, with this change | 81.0 | 219.9 |
| cnt7 | `fd3aa909` (the branch merged in: R5b, the allocator's coverings) | 81.0 | 219.9 |
| cnt7n | the same shell with `--jit-no-counted` | 92.9 | 219.6 |

On Richards, function 9 costs 0.3 more an iteration with the pass (842,452,301 against
841,360,223 instructions in function 9). The code:opt total (`breakdown.py`, all optimized
code) is 924,167,311 with the pass and 922,950,563 without it. Three loops at pc 137 of an inlined callee are counted, so each
entry pays for the trip count, its guard and the last values in front, and their bodies have
no element access for that work to pay off. The fix is a rule for when a loop is worth taking
(an access to prove, or steps that exits read), and I left it for the next item rather than
change the pass after its checks.

The am3 split by class, before (rm2) and after (cnt6):

| Class | Before | After |
| --- | ---: | ---: |
| frame moves | 13.93 | 12.99 |
| heap moves | 5.65 | 4.81 |
| register moves | 13.72 | 13.96 |
| check compares | 5.35 | 2.49 |
| check jumps | 15.69 | 9.99 |
| arithmetic | 24.44 | 22.60 |
| total | 92.85 | 80.97 |

By op: `get.elem` 16.99 to 10.99 (no bounds test, no storage load), `put.elem` 7.00 to 4.00,
`add.i32` 16.99 to 15.40, `sub.i32` 2.05 to 1.22. The overflow checks still in the loop
(7.19) are the adds of the arithmetic (4.11) and three of the four muls (3.00). The three
muls' -0 tests (a compare and a jump each, 6.00) are item 2.

G3 (callgrind, eight benchmarks at x20), the merged tree with this change (cnt7) against the
same shell with `--jit-no-counted`:

| Benchmark | `--jit-no-counted` | counted | Change |
| --- | ---: | ---: | ---: |
| richards | 1,256,344,432 | 1,260,698,419 | +0.35% |
| deltablue | 4,973,385,900 | 4,973,198,087 | -0.00% |
| crypto | 12,749,158,530 | 12,235,795,475 | -4.03% |
| raytrace | 21,551,015,419 | 21,550,862,579 | -0.00% |
| earley-boyer | 20,233,786,782 | 20,233,620,751 | -0.00% |
| regexp | 15,104,248,909 | 15,104,101,645 | -0.00% |
| splay | 1,805,940,484 | 1,806,066,650 | +0.01% |
| navier-stokes | 14,017,803,288 | 14,017,831,734 | +0.00% |

crypto gains 513 million instructions. Richards loses 4.4 million over the whole run, the
loops above and others like them.

No engine file changed, so the interpreter rule does not apply.

## Tests and checks

- `ssa_tests.verifierElementStorage` (new): storage taken from the right array passes; a
  slots operand that is some other array's `elements` is refused.
- The am3 golden (`U_AM3`) and the allocation golden (`AM3_ALLOCATION`) were updated after I
  read their diffs.
- `tests/baseline/t108.js` (new). It covers am3's shape, the do-while forms with `>`, `<` and
  `<=`, a loop that may leave early, a `push` in the loop, a store it cannot prove, object
  stores, and a step near 2^31 - 1. Then the same functions with guards that fail in front:
  an index past either end, no turn, a step past 2^31 - 1. Also one array used as both, holes
  and a non-Int element in range, and length changes between calls. With `--jit-dump`, every
  function meant to get guards and storage gets them; `grow` and `scatter` get the step
  guards only.
- Results on this change (shell cnt6, the merge with `f25c6e0b` plus this change):
  - `silk test` in jit: 152 passed, 0 failed.
  - baseline scripts: 88 scripts agree at thresholds 1, 5, 60 and in both stress modes.
  - differential, 8 configurations x 1500 (seed 81001): 1500 agree.
  - flavours intloop, numloop, elements, intops, conversions x 1500 (seed 82001): 1500 agree.
  - flavours protos, method, globals, writes x 1000 (seed 83001): 1000 agree.
  - `gen_ranges`, `gen_watches`, `gen_calls`, `gen_arms`, 600 programs each (seed 40001):
    0 failed.
  - memcheck of t108 in the dev shell, plain and both stress modes: 0 errors.
- After merging the branch (`fd3aa909`, shell cnt7): `silk test` 153 passed; 88 baseline
  scripts agree in all five modes; differential 8 configurations x 500 (seed 84001) and the
  int and element flavours x 500 (seed 85001): 500 agree each; `gen_ranges` 300 programs
  (seed 41001): 0 failed.

## Verification

A separate session checked `4a2b271e` and found no bug. It added `tests/baseline/t114.js`
(every comparison form a counted loop can take, each warmed where the proofs hold and then
run where a guard in front fails: the last index at or past the end, a start below zero, no
turn, a second variable that passes the end, steps past the 32-bit edges, one array read and
written), `tests/baseline/t115.js` (the Array changed during a loop that reads it through its
storage: getters, valueOf, Proxy traps, nested loops over one Array, holes and prototype
elements, the last reference dropped) and `scripts/gen_counted.py`, which generates such
kernels with random forms, arrays and hooks and compares five configurations with the
interpreter. Commit `150c6f3b`.
