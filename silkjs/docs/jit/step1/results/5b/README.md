# Increment 5b: calls on the register backend, and the first Richards reading (merge M5b)

1 December 2026, lane A, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment
5b, and section 5.3 (the 1a and 1b builds). Design:
[`../../../designs-draft/step1-register-backend.md`](../../../designs-draft/step1-register-backend.md),
sections 3.1 to 3.5, 6.4, 6.7 to 6.9, 7 and 9; contract 1.1, 2.2.2 and 2.2.3; D21 (order inside a
hard safepoint). Guard study: [`../../../step05/guards/README.md`](../../../step05/guards/README.md).

## What landed

- **`jit/src/x64_opt_calls.silk`** (new): `call.arg`, `call` and `call.result`.
  - A plain call, a method call and `new` are hard safepoints. x64_ra cuts every interval that
    crosses one (design 6.4); what lives on past the call is stored to its home slot at its
    definition and loaded back into its register right after the call (`x64_opt.reload`). The
    callee, the receiver (`new`: the function and new.target) and the arguments go to the
    outgoing cells at rsp (contract 1.1: receiver at `[rsp]`, callee at `[rsp + 16]`, argument
    i at `[rsp + 32 + 16 i]`), which the baseline stubs lend to the callee as the interpreter's
    operand cells (STUB_CALL_KEEP, STUB_CALL_METHOD_KEEP, STUB_CONSTRUCT). The order is D21's:
    homes, pins, link (the map names the homes of what lives on and every outgoing cell the
    callee borrows), the stub, unlink, unpins, the answer's test, the adoption of the owned
    result (-1, `jitDisplaced` at zero), the result's place, the reloads.
  - Pins (contract 2.2.2): each value of unknown tag that lives on past the call, in its home,
    and each outgoing cell whose value has an unknown tag and does not live on. They come off
    before the answer is looked at, so a throw or a declined call drops none. `new`'s arguments
    take a count of their own instead (the engine moves an argument into the object it makes),
    which each cell the call left full drops afterwards, as the slot backend's construct does.
  - A call an inlined body makes runs on the bodies' records (`bodyRecords`, the slot backend's
    callInBody ported): a FRAME_BARE_INLINED record per body in the frame's body area, rbp the
    innermost one's during the call (`x64_safepoints.Around`), the engine's chain repaired
    afterwards when it completed them. A poll in an inlined body runs its slow path the same
    way (`x64_opt.pollCall`), so neither keeps a function on the slot backend any more.
  - Steps (design 6.7): the interpreter runs one bytecode instruction on the frame. The
    instruction is a soft safepoint; jitFrameExit HOW_STEP lends its exit state to the cells
    (a count of the cells' own each), then pins, link, STUB_STEP, unlink, unpins, HOW_STEPPED
    gives the counts back, the caller-saved registers come back from their homes, and the
    instruction's first value is adopted. A step that ended the activation or moved the frame
    to a handler goes to the baseline code's step-ended tail (`LINK_TAIL`, `TAIL_STEP_ENDED`).
    What steps: a generic instruction (its further values are `call.result`s, taken from the
    operand cells and adopted), an equality or a field store that left compiled code before
    (SITE_EQUAL, SITE_PUT_FIELD: the helper, then the step for what it declines), a field read
    that left before (FIELD_STEPS: the step after the helper declines a getter or a
    primitive) and a field store whose add needs a larger slot list (WRITE_NEEDS_ROOM).
- **`x64_safepoints`**: `Target.Stub` (a baseline stub by link symbol, with its registers),
  `Around` (the inlined body's record; the reconciling poll of
  `--jit-reconcile-every-safepoint` inside the call's own link, with the same map and pins),
  `callFrameExit` (jitFrameExit around a step, the second leaf H2 allows; the module comment
  says so).
- **`x64_opt`**: `covers` takes calls (`x64_opt_calls.covered`), polls in inlined bodies and
  field reads that step; the frame gets the outgoing cells of its widest call, a result area
  and the body records; `softCall`, `mapOf`, `restore`, `reload`, `callOut` serve both kinds
  of safepoint. `lowerOptimized` takes the bytecode (method calls and step entries).
  `Addresses` names the call and step stubs and the step-ended tail.
- **`x64_ra`**: what lives across a hard safepoint is what lives past it (`acrossAt`): the
  call's operands are in the outgoing cells by then and need no home.
- **`x64_frame`**: `stepFor` and `depthAfter`, moved from the slot backend, which uses them too.
- **`x64_opt_elements`**: `put.elem` asks the put_elem helper (out of line, a soft safepoint)
  when the index is not below the element count, as the slot backend's store does, instead of
  leaving (decision 4).
- **Tests**: scripts `t53` to `t69` (below), `jit_engine_tests.callTemplatesRunOnRegisters`
  (calls, `new`, a call in an inlined body, a getter stepped, for-in, a throw caught in the
  caller; the answer is node's), `x64_opt_tests` reads `x64_opt_calls.silk` for call forms.

Scripts (design 9's list, in `jit/tests/baseline/`): `t53` a field read held across a call that
overwrites the field with its last count, objects; `t54` the same with strings (and a string
argument whose other owner the callee drops: the outgoing cell's pin); `t55` BigInts; `t56` a
held object whose cycle the collector takes during the call; `t57` a held object displaced by
the frame's own store and used after a drain; `t58` strings displaced in a loop with no call
(the deferred list and its poll); `t59` adopted call results dropped, kept, stored, passed on,
returned; `t60` exits at every guard of a loop that calls, with an Int, a bool, a double, an
object, a nullable object and a value live; `t61` deep recursion suspended at many safepoints,
throws through every frame, a stack overflow; `t62` WeakRef and FinalizationRegistry with
targets held across calls; `t63` calls, loops and throws in inlined bodies, stack traces at
them; `t64` `new` of every kind; `t65` steps; `t66` natives, retargeted and bound calls, calls
of what is no function, arguments of every representation; `t67` constant globals rewritten by
callees, from a dispatch's fallback arm too; `t68` exceptions through calls; `t69` register
pressure and spills around calls.

## The first Richards reading (plan 5b and 5.3), instructions only

`valgrind --tool=callgrind --dump-instr=yes $S --jit-opt=20 --jit-threshold=20 --jit-dump
--jit-stats x20-richards.js` from `modules/jit/prof/bench/fixed`, then
`2026-11-30-evidence/tools/breakdown.py` for the optimized code's total and
`step05/guards/tools/opclass.py ... --iters 3830889 --region 8` for the split per
schedule-loop iteration of function 9 (`runRichards` with `schedule` and the task bodies
inlined, region 8 as at M0 and MCD). Outputs: [`breakdown-richards-1b.txt`](breakdown-richards-1b.txt),
[`opclass-richards-1b-r8.txt`](opclass-richards-1b-r8.txt) and the same for 1a.

- **1b** is the tree as merged (`17f06fa`, kept as `~/bin/sjs-laneA-17f06fa`): every one of
  Richards' 13 optimized functions takes the register backend (0 on the slot backend), with no
  exit in the whole run.
- **1a** is the measurement branch `m/step1-1a` (local, never merged or pushed; `8ee39c2`,
  kept as `~/bin/sjs-step1-1a-8ee39c2`): the counted pipeline's ownership and borrow passes,
  then `ssa_uncount` keeps every count that pipeline keeps as a temporary `count`
  instruction (a retain's +1, a release's -1, an owned read's +1), which `x64_opt` lowers as
  the slot backend's templates count; call, step and helper answers keep their counts and a
  return hands its count over. Its exits write the uncounted kinds and leak what the frame
  held (no Richards run exits; a script that exits trips the engine's teardown check, which
  is why the branch is a measurement and nothing else). The patch is
  [`patch1a.py`](patch1a.py) (the branch's commits are its result).

| | 1b | 1a | slot backend at MCD (`d471964`) | guard study prediction |
| --- | ---: | ---: | ---: | ---: |
| optimized code over the run (`code:opt`) | 1,218.5M | 1,620.9M | 1,386.0M | 1b on today's SSA 876M (841 to 912); 1a 1,010M to 1,111M |
| whole run | 1,655.7M | 2,097.2M | 1,712.5M | |
| function 9, per schedule-loop iteration | 290.1 | 386.9 | 323.3 | 204.8 (1b), 175.2 with F1, F4, F5 |
| frame and spill moves, share of optimized code | 8.5% (103.1M) | 11.2% (181.5M) | | design 10: under 5% |
| register moves, share | 9.5% (115.9M) | 11.2% (181.7M) | | |
| count updates (`count`, 1a only) | | 16.6% (268.4M; 13.15 per iteration) | | |

**The numbers the plan's rule reads.**

- richards1bM = 1,218.5.
- richards1aM = 1,620.9.
- pendingSavingsM = 135.2: the guard study's savings of the F items not active in register
  code at the time of the reading, at 4.277M iterations: F2 8.5 and F3 6.7 per iteration (not
  merged), and F4 with F5 16.4 per iteration, which are merged but do not reach register code
  (lane B found that `ssa_repr` puts a `to.ref` between a method read and its `check.callee`,
  so neither the known-read path nor the folded callee test matches; lane B's fix had not
  landed when this reading was taken). (8.5 + 6.7 + 16.4) x 4.277 = 135.2.
- projectedM = 1,218.5 - 135.2 = 1,083.3.

**projectedM is above 800: by the plan's early-stop rule (plan.md, increment 5b, first
reading) the lane work that builds on the backend, 6N, 6R and 7, pauses, and these numbers go
to Julia before the old path is deleted.** Against what has landed and reaches register code
the guard study predicts 876M less F1's 66M and F6's 37M, 773M; the reading is 1.58 times
that, and 1a is 1.46 to 1.60 times the study's 1a range. The register model's assumptions
(values in registers with almost no spill code, kept moves and jumps at half the slot
backend's) do not hold for this backend's code as it stands: frame and register moves,
jumps and branch shapes make most of the difference, and the method reads that miss the known
path in register code (lane B's fix) add shape tests (14.35 per iteration against the slot
code's 6.52 in the guard study).

**Where function 9's 290.1 per iteration go**, against the model's 204.8 (`opclass`, roles):
heap loads and stores 94.9, checks (compare and branch) 66.5 (shape 14.35, tag 10.23, callee
3.17), other compares and branches 56.2, register moves 31.2, frame and spill moves 24.7,
jumps 7.4, arithmetic 4.5, count updates 4.4 (stores' old values). By operation: `get.field`
133.8 (18.85 reads at 7.1 each; the method reads with a holder test cost 16.0, the tag and
shape tested ones 11.2), `put.field` 52.2, `branch` 18.5, `jump` 15.5, `to.optref` 10.4,
`check.callee` 9.5 (3.17 tests that F5 would fold), `equals` 8.5.

**Spills** ([`allocation-richards-fn9-1b.txt`](allocation-richards-fn9-1b.txt), the
`Assignment.print` of function 9 condensed: value lines and each safepoint's counts): 1,608
bytes of homes, 41 units spilled for want of a register, 17 hard safepoints (the calls; the
`new`s and `add*Task`s of the setup, and the task dispatch's fallback call inside the loop) and
57 soft ones. The 24.7 frame moves per iteration are mostly stores at definition: a value whose
interval crosses a call is stored to its home where it is made (design 6.4), and the loop's
values cross the fallback arm's call, which never runs, so the hot path pays a store per
definition (`get.field` 9.6 of them, the edge moves of `jump` 5.5, out-of-line trampolines 3.9,
`put.field` 2.0, the poll's realm word 1.1). The design's own list of fixes for this (section
12: spill placement at the first safepoint instead of at the definition, slots pointers kept
in registers across reads of one object, intervals with holes) is where the gray-zone week
would start; the register moves (31.2: copies into the pairs the templates read, edge moves
into block parameters) and the branch shapes (56.2 compares and branches that are no checks)
are the other half of the gap to the model.

## Checks (full level), on `wt/laneA`

At `17f06fa` (the increment with its fixes; `44d5791` changes a test's golden only), release
and dev shells built from it; the engine is unchanged by 5b (`~/bin/engine-e05b2da`, the
branch head's, for `plain` and `observed`).

| Check | Result |
| --- | --- |
