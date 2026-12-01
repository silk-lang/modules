# Increment 4: the `am3` op set (merge M4)

1 December 2026, lane B, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment 4.
Design: [`../../../designs-draft/step1-register-backend.md`](../../../designs-draft/step1-register-backend.md),
sections 3.1, 3.3, 5.4, 6.2, 6.9 and 9. Guard study:
[`../../../step05/guards/README.md`](../../../step05/guards/README.md), section 4 (`am3`).

## What landed

- **f64 arithmetic in `jit/src/x64_opt_numbers.silk`**, ported from `x64_backend_float.silk`:
  `const.f64`, `unbox.f64` (a Float64's bits, an Int converted, a known tag untested),
  `box.f64` (no code), `f64` (an i32 as a double), `add`/`sub`/`mul`/`div.f64` (in the
  result's register, commuted where that saves a copy, else in xmm15), `cmp.f64` (an order
  fused into its branch; `eq` and `ne` read the parity flag), and `int.f64`, which the uncounted
  pipeline makes from an `unbox.i32` of a double (`ssa_simplify`) and which a covered function
  therefore needs. The rest of the number family (`neg`, `abs`, `sqrt`, `floor.f64`, `toint32`,
  `imul`, `mod`, `shr`) stays with increment 6N.
- **`jit/src/x64_opt_elements.silk`** (new): `check.array` (the flags and class word in one
  compare, as the slot backend tests them), `get.elem` and `put.elem` of a fast Array
  (`ELEM_ARRAY`: their object is a `check.array` result). An access tests its index against
  the element count unsigned and leaves at its exit when it is out of range. A read's tag test
  fuses into it (`x64_opt_objects.readSlot`, F6, now shared). A store is `put.field`'s counted
  store (`x64_opt_objects.counted`: +1 on a heap value stored, -1 on the one displaced, the
  `DISPLACED` leaf call when that was its last count); a heap value stored also clears the
  array's `plain` byte and lowers its `clearHead` to the index, as `FastArrayData.store` does.
  `covers` takes an element access when `ssa_repr.arrays` will check it (a plain access whose
  pc earlier code did not leave at); a for-of step's read and a general access keep their
  function on the slot backend until 6N and 6R.
- **`--jit-stats displaced`**: the calls of `jitDisplaced` (`CompiledEnv.displaced`, counted
  in the helper).
- **Engine**: `FieldLayout.arrayPlain` and `arrayClearHead`, from
  `FastArrayData.plainOffset`/`clearHeadOffset` (new functions; no field, no interpreter path).
- **Tests**: `jit_engine_tests.am3TemplatesRunOnRegisters` (am3, a dot product of doubles,
  stores that move objects and strings between arrays; answers are node's; `jitDisplaced`
  runs), `x64_ra_tests.goldenAm3Allocation`, the golden SSA of `am3` and five more goldens
  updated for decision 2, `x64_opt_tests` reads `x64_opt_elements.silk` too, and script
  `tests/baseline/t75.js` (am3, sums, constant indices, stores of heap values into arrays of
  numbers, then `indexOf`, which relies on the `plain` flag; doubles with NaN, infinities and
  -0 in every comparison; then indices out of range, holes, slow and frozen arrays, values of
  other kinds).

## Decisions, and why

1. **A `const.f64` has an XMM unit of its own** (`x64_ra.shapeOf`), where the design gives
   constants none. No SSE instruction takes a 64-bit immediate, so each use would be two
   instructions through r11, and no exit record kind holds a 64-bit constant (an exit naming
   a double constant trapped before). With a unit the template materializes it once
   (`xorpd` for +0), `ssa_simplify.hoistConstants` puts it in front of the code, and a loop
   keeps it in its register; exits name it as any f64.
2. **Exit slots of a value that an `unbox.i32` or `unbox.bool` dominates name the number or
   bool** (`ssa_repr.finish`, next to the same rule for `to.ref`). It is the same value in
   fewer words, so the boxed value dies at its unbox, and a read's tag test fuses into the
   read (F6) where a later exit used to keep the boxed element alive (am3's `w_array[j]`).
   This is the handover 5a left to lane B.
3. **An `add`, `sub` or `mul` computes in its result's register when that register holds
   neither operand** (both stay for the exit), and `mul` needs no temporary: the other factor
   is a register, an immediate or loaded into the result. Before, both went through r11 and a
   move (the handover of increment 3, 18% register moves on the integer kernels). A branch's
   compare fuses past instructions that have no code (a box, a constant), which separated
   am3's loop test from its branch.
4. **x64_ra: a victim live through the whole loop it is evicted in goes to its home from the
   loop's start.** Evicted half way, it was reloaded into its register on every back edge (am3
   reloaded `xl`, `xh` and two exit-only refs each turn). Its register stays unused up to the
   eviction point, so no other assignment changes; the home is valid from the definition.
5. **With both operands in home slots, a template that needs a second register borrows one
   through the frame's status word** (`cmp.f64` lends xmm14, `mul` rax, `get.elem` keeps the
   elements' address there). The status word is used only by a soft safepoint's slow path
   between its call and its test, and these are cold placements.
6. **`int.f64` joins increment 4** although the plan lists it under 6N: the uncounted pipeline
   creates it from ops increment 4 covers (an `unbox.i32` of a double loop parameter), and
   without it such a function was refused outright after `covers` had chosen the register
   backend.
7. **"No spill in the loop" does not hold for `am3`, and cannot.** At its peak the loop reads
   twelve values it keeps at once (both arrays, `xl`, `xh`, `i + 1`, `j`, `c`, `n`, `h`, `m`,
   the running sum and the element just read) and there are eleven allocatable registers.
   The golden allocation (`goldenAm3Allocation`) keeps `xl` and `xh` in memory for the loop
   (they are only multiply operands, read from memory at no extra instruction), `n` in memory
   from the middle of the turn (it is read once, by the loop test, and the back edge stores the
   next one), and stores `i + 1` and `j + 1` where they are made and loads them on the back
   edge: five instructions per turn. The design's expectation (section 9, "no spill inside the
   loop") counted the values the loop carries, not those live together inside its body. What
   the check can still ask holds: no value defined before the loop is loaded on its back edge
   (decision 4), and what only exits read stays out of the loop's registers.

## Checks (full level, engine files changed)

On `wt/laneB` at `a73ceff` (release shell `~/bin/sjs-laneB-a73ceff`, engine `~/bin/engine-a73ceff`).

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 124 passed, 0 failed (2 new: `am3TemplatesRunOnRegisters`, `goldenAm3Allocation`) |
| golden SSA of `am3` (`ssa_tests.uncountedAm3`) | `i`, `j`, `c` and `n` are `i32` loop parameters, one `check.array` per array in front of the loop, no `l`/`h`/`m` parameters, no counts; after its `unbox.i32` the exits name `x`'s number, not the boxed `x` |
| golden allocation of `am3` (`x64_ra_tests.goldenAm3Allocation`) | see decision 7: no reload of an invariant on the back edge; `i + 1`, `j + 1` and `n` go through memory |
| `scripts/check.py --skip-bench` in `engine` (engine files changed) | all checks passed |
| `baseline_scripts.py`, release shell | 57 scripts at thresholds 1, 5, 60, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: all agree |
| `regexp_scripts.py` | 7 scripts, both configurations: all agree |
| differential, all eight configurations, `--count 1500 --timeout 60`, seeds 1 to 1500 | 1500 agree, 0 mismatch; register backend in `opt` 3,312 compiles (5a: 2,111) |
| flavours `elements,intloop,numloop`, 500, seeds 80001 to 80500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree, 0 mismatch; register backend in `opt` 2,747 compiles |
| memcheck, dev shell, `t75.js` at `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3`, `--jit-reconcile-every-safepoint` | 0 errors in 3 runs, output equal to the release shell's |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` (Crypto and NavierStokes included) |
| G3 (callgrind, below) | every benchmark within 5% of M0; EarleyBoyer +0.37% the largest |
| interpreter budget (`a73ceff`) | within 0.5% on all eight; worst Splay +0.37% against `de946cf`, as before (below) |
| `embed-smoke` | type-checks (`silk check`), as every light check |

## Numbers

**`am3` instructions per inner iteration** (callgrind of `am3.js` from
`step05/guards/tools/make_am3.py`, 1,642,800 inner iterations, `opclass.py` of the guard tools;
[`am3-opclass-head.txt`](am3-opclass-head.txt), [`am3-opclass-m4.txt`](am3-opclass-m4.txt), the
loop's machine code in [`am3-loop-m4.txt`](am3-loop-m4.txt)):

| | per iteration | whole run |
| --- | ---: | ---: |
| branch head `4ed072b` (slot backend) | 290.4 | 556.8M |
| M4 with the templates alone | 133.9 | 281.2M |
| M4 (decisions 2 to 4) | **113.7** | 254.5M |
| guard study, Step 1 with its own passes | about 86 | |
| the gate's line (needs 4x) | 48.0 | |

Per SSA operation at M4: `get.elem` x3 24.0 (8 each: bounds, address, fused tag test,
payload), `mul.i32` x4 22.3, `add.i32` x8 20.0, `put.elem` 11.0, the loop test, poll and back
edge 20.0, the bitwise operators 11.2. Five instructions a turn are decision 7's memory traffic
(the stores where `i + 1` and `j + 1` are made, their loads and `n`'s store on the back edge).
Against the study's 86: each element access costs about 3 more than its model (the address is
a shift and an add after the bounds test), the store's old-value loads and old-tag test 3, and
the twelfth value 5. The rest of the way to 48.0 is increment 4x's (load CSE of
`this_array[i]`, bounds and elements-pointer hoisting, the store's old-tag fold, range and
truncation for the multiplies).

**Functions on the register backend** (`--jit-stats`, x20 runs at `--jit-opt=20
--jit-threshold=20`):

| benchmark | optimized-register / optimized-slots, M5a | M4 | displaced (M4) |
| --- | ---: | ---: | ---: |
| richards | 2 / 12 | 2 / 12 | 0 |
| deltablue | 18 / 93 | 21 / 90 | 0 |
| crypto | 1 / 166 | 12 / 145 | 0 |
| raytrace | 8 / 127 | 17 / 118 | 0 |
| earley-boyer | 4 / 30 | 4 / 30 | 26,390 |
| regexp | 0 / 8 | 0 / 8 | 0 |
| splay | 2 / 42 | 2 / 42 | 0 |
| navier-stokes | 0 / 3 | 0 / 3 | 0 |

`optimize-refused` is unchanged on all eight. NavierStokes' hot functions keep "a scope of
their own" (not optimized at all) and its three optimized ones read scope slots (`get.scope`,
6R); its `lin_solve` is the kernels' model, not the benchmark's code.

**G3, by instruction count.** Whole-process callgrind of the x20 runs (the method of
`../m0/README.md`), `~/bin/sjs-laneB-a73ceff` against M0's recorded counts:

| benchmark | M0 | M4 | change |
| --- | ---: | ---: | ---: |
| richards | 1,763,213,080 | 1,635,872,658 | -7.22% |
| deltablue | 6,684,639,785 | 5,451,536,134 | -18.45% |
| crypto | 25,248,366,576 | 13,938,014,462 | -44.80% |
| raytrace | 21,060,701,547 | 20,882,384,162 | -0.85% |
| earley-boyer | 19,330,347,104 | 19,401,147,292 | +0.37% |
| regexp | 15,584,079,521 | 15,591,386,308 | +0.05% |
| splay | 1,773,531,279 | 1,773,754,151 | +0.01% |
| navier-stokes | 14,016,951,582 | 14,017,485,765 | +0.00% |

**The integer kernels** (`../m3/kernels.js`, `breakdown.py` of the evidence tools;
[`breakdown-head-kernels.txt`](breakdown-head-kernels.txt),
[`breakdown-m4-kernels.txt`](breakdown-m4-kernels.txt)): optimized code 297.7M instructions at
the branch head, 278.6M at M4 (-6.4%); register moves 54.2M (18.2%) to 35.1M (12.6%), decision
3. Richards' optimized code is unchanged (its loop is slot code until 5b).

## Interpreter budget

`SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions`, measure lock and both
build slots held, nothing else of this lane running; one-unit release engines from `~/bin`: the
reference, the branch head's (`d471964`, unchanged up to `4ed072b`) and this increment's
(`a73ceff`).

| benchmark | de946cf | branch head d471964 | M4 a73ceff | M4 / de946cf | M4 / head |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 515,947,420 | 514,988,407 | 514,988,407 | -0.19% | +0.000% |
| deltablue | 730,285,611 | 707,916,746 | 707,916,746 | -3.06% | +0.000% |
| crypto | 3,161,203,535 | 3,165,063,777 | 3,165,052,819 | +0.12% | -0.000% |
| raytrace | 1,051,615,017 | 1,047,700,279 | 1,047,700,279 | -0.37% | +0.000% |
| earley-boyer | 1,072,571,177 | 1,075,958,196 | 1,075,958,196 | +0.32% | +0.000% |
| regexp | 1,165,550,016 | 1,167,663,330 | 1,167,663,330 | +0.18% | +0.000% |
| splay | 1,080,417,234 | 1,084,403,502 | 1,084,403,502 | +0.37% | +0.000% |
| navier-stokes | 1,138,502,175 | 1,140,545,902 | 1,140,545,902 | +0.18% | +0.000% |

The engine change is the compiler's view of a fast Array's `plain` byte and `clearHead` word
(`FieldLayout`, two functions on `FastArrayData` only `fieldLayout` calls); the interpreter runs
the same instructions, Crypto's 0.0003% being its run-to-run variation. No field joins
`CompiledTable`, `RuntimeState`, `BaselineFrame` or `FunctionBytecode` ([`../ledger.md`](../ledger.md)).

## For lane A

- `x64_opt_objects.readSlot`, `counted`, `refIn` and `heapTag` are public: the element
  templates use the same fused read and counted store.
- `x64_ra`: decision 4 changes where an evicted value's home starts; `mul.i32` asks for no
  temporary; `add`, `sub` and `mul` write their result's register directly when it holds
  neither operand (decision 3). The status word doubles as a scratch word outside soft
  safepoints (decision 5): a template that keeps something there across a call must not.
- `x64_opt.prepare` fuses a branch's condition past boxes and constants between them.

## Verification

1 December 2026, a separate worktree (`wt/verify4`) at `e05b2da`, a fresh one-unit release shell
(identical to the lane's `~/bin/sjs-head-e05b2da`) and the dev test build.

**Read against the contract, the design and the plan.** Increment 4 owns the f64 templates, the
element templates with the counted store and the `DISPLACED` leaf call, and the `displaced`
counter; they are there, and `int.f64` joining early (decision 6) is needed, as the note says.
`check.array` tests the class and the fast flag in one compare where the layout allows, two
otherwise. Both element accesses test the index unsigned against the element count (a negative
index fails too); the index-in-a-register form relies on an `i32` register being zero-extended,
which every template that writes one keeps (32-bit operations, 64-bit stores of homes). The
store updates `plain` and `clearHead` exactly as `FastArrayData.store` does (only for a heap
value, `clearHead` lowered only when the index is below it), and the old value's count follows
`put.field`'s order (retain, then load, store, release). `cmp.f64` gets NaN right: the orders
compare with the unordered pair false (`lt` and `le` swap their operands so `Above` and
`AboveOrEqual` hold), only orders fuse into branches, and `eq` and `ne` fix their bool from the
parity flag. `const.f64` materializes `+0` with `xorpd` and other bits through r11. Decision 2
(`ssa_repr.finish`) never names a value by the unbox whose own exit it is, and `unbox.i32` takes
Int tags only, so an exit writes the same number. Decision 4 moves a victim's home start only
back to a loop start after the victim's definition, and a spilled value is stored at its
definition, so the home is valid there. Decision 5 holds: the status word is written by a soft
call's return and read right after the unpins and restores, with no template code between, and
every borrow (`mul`'s rax, `cmp.f64`'s xmm14, `get.elem`'s elements address) is returned before
its template ends, with no exit in between.

**Two bugs found by generated programs, and fixed (`f4cb1f3`).**

1. *Exit values clobbered by a result written early.* Decision 3 made `add`, `sub` and `mul.i32`
   compute in the result's register when it holds neither operand, and the new `int.f64` always
   did, all before their exits. x64_ra may give the result the register of a value the
   instruction's exit still names: a victim evicted for the result, which moves to its home slot
   only after the instruction. The exit then read the result's bits as that value. Seen as a
   segmentation fault in `jitFrameExit` (a double's payload under a stale tag retained as a heap
   cell) and as wrong numbers. `x64_opt_numbers.beforeExit` gives the result's register only when
   the exit names no value there (else r11, as before decision 3); `int.f64` uses it too. `am3`
   has one such multiply: 114.7 instructions per inner iteration after the fix (113.7 before), one
   register move more.
2. *A hint across register classes.* A `box.f64` feeding a block parameter of type `value`
   hinted the parameter's tag word with its root's register, the double's XMM register; x64_ra's
   hints carry no class, so xmm4 became general register 4, rsp, and the loop's entry moves wrote
   a tag into the stack pointer. Hints now name only a register of the segment's own class.

No baseline script number was free in Step 1's ranges, so the regression is the jit test
`jit_engine_tests.exitsReadNoResultRegister` (both loops at the test engine's thresholds): it
stops the test process before the fix and passes after.

**Targeted generators** (`gen4.py`, scratchpad, not kept): each program has three to five
call-free kernels of four kinds (f64 loops and straight code with every comparison, `!`, `&&`
and `||` over NaN, -0, infinities, denormals and values past the int32 range; element loops that
store numbers, objects, strings and `null` into arrays of other kinds, swap, compact, shift up
past the end and change `length` mid-loop, then `indexOf`, `lastIndexOf` and `includes`; loops
with 12 to 21 int or double values live at once), warmed with stable arrays, then given holes,
too-short and too-long counts, negative counts, frozen, sealed and non-extensible arrays, arrays
with an accessor or a read-only element, a subclass, a changed prototype, typed arrays, strings,
array-likes, mixed elements, and late an `Array.prototype` getter and setter at an index past
the elements. Compared with the interpreter at `--jit-opt=20 --jit-threshold=20`,
`--jit-opt=2 --jit-threshold=1` (plain, `--jit-opt-stress=1`, `--jit-opt-stress=3`,
`--jit-reconcile-every-safepoint`) and `--jit-opt=5 --jit-threshold=3`.

| programs | shell | failed programs | notes |
| --- | --- | ---: | --- |
| 500 (seeds 1 to 500) | `e05b2da` | 47 | 156 configuration runs: segmentation faults and wrong numbers |
| 500 (seeds 1 to 500) | first fix only | 4 | all the rsp hint |
| 2,000 (seeds 1 to 2000) | `f4cb1f3` | 0 | seeds 1501 to 2000, `opt20`: 3,968 register compiles, 16,627 `jitDisplaced` calls |

**Checks on the fixed tree.**

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 125 passed, 0 failed (124 and the new test) |
| `baseline_scripts.py`, release shell | 57 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| differential, eight configurations, `--count 1500 --timeout 60`, seeds 90001 to 91500 (`plain` and `observed` on the jit shell's interpreter) | 1,500 agree; register backend in `opt` 3,319 compiles, `opt-eager` 4,824, `opt-stress` 6,048, `opt-reconcile` 4,824 |
| flavours `elements,intloop,numloop`, 1,500, seeds 95001 to 96500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 1,500 agree; register backend in `opt` 8,388 compiles |
| memcheck, release shell, `t75.js` and both regression loops at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 9 runs |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done`; register compiles and `displaced` as the note's table, Crypto 13 (12 in the note) |

The repository's differential agreed on all 1,500 programs before the fixes too: its programs
rarely put a loop with more live values than registers, or a double loop parameter, on the
register backend.

**The headline, measured again.** Callgrind of `am3.js` (`make_am3.py`, sha256 as recorded) at
`--jit-opt=20 --jit-threshold=20`, `opclass.py --iters 1642800`: the head shell `e05b2da` runs
113.7 instructions per inner iteration (186,797,677 in optimized code, 254,486,669 the whole
run), the note's number to the instruction; the fixed shell 114.7 (188,439,700; 252,818,468).

**Interpreter budget.** Not measured again: the fixes change no engine file, and the other lane's
builds held the machine. The note's measurement of `a73ceff` stands.

**After merging the branch** (Step 5's R2 came in): `silk check` in the four packages passes,
`silk test` in `jit` 129 passed, differential of the eight configurations, 500 programs, seeds
97001 to 97500, all agree, and 300 more generated programs (seeds 2001 to 2300) agree.
