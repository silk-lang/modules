# Increment 5b: calls on the register backend, and the first Richards reading (merge M5b)

1 and 2 December 2026, lane A, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment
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
  call's operands are in the outgoing cells by then and need no home. What lives across any
  safepoint is also defined on every way to it (`liveAcross` asks that its block dominate the
  safepoint's): a hull interval covers arms the value was not made on, and there a safepoint
  spilled the register's leftover into the value's home and its stack map named it (decision
  6). The hint fix the differential found here (a `box.f64` feeding a `value` parameter took
  rsp for its tag word) landed the same day from the increment 4 verification; the merge keeps
  that version.
- **A result returned as it came** keeps the call's count (`x64_opt_calls.handedOn`): no
  adoption and no +1 at the return for `return f(x)` (decision 7).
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
pressure and spills around calls, and the two shapes the differential found (it fails under
both stress modes on the build before decisions 6 and 7).


## The Richards readings (plan 5b and 5.3), instructions only

`valgrind --tool=callgrind --dump-instr=yes $S --jit-opt=20 --jit-threshold=20 --jit-dump
--jit-stats x20-richards.js` from `modules/jit/prof/bench/fixed`, then
`2026-11-30-evidence/tools/breakdown.py` for the optimized code's total and
`step05/guards/tools/opclass.py ... --iters 3830889 --region 8` for the split per
schedule-loop iteration of function 9 (`runRichards` with `schedule` and the task bodies
inlined; region 8 and its 3,830,889 iterations as at M0 and MCD). Iterations over the run:
4.277M (the guard study's conversion).

Four builds:

- **First 1b reading**, `17f06fa` (the increment with its fixes, kept as
  `~/bin/sjs-laneA-17f06fa`): F1 and F6 active; F4 and F5 merged but not reaching register code
  (`ssa_repr` put a `to.ref` between a method read and its callee test, which lane B found);
  F2 and F3 not merged. Files `*-1b-first.txt`.
- **Second 1b reading**, the merged tree `c110e4f` (kept as `~/bin/sjs-laneA-c110e4f`): with
  lane B's known-read fix (`72d3359`, `results/kr`: F4 and F5 now reach register code, 114
  known reads on the x20 run) and F3 (`1d7b245`, `results/f3`). F2 had not landed. Files
  `*-1b-second.txt`.
- **Third 1b reading**, the tree merged as M5b (`6e35438`, kept as `~/bin/sjs-laneA-6e35438`):
  F2 (`8e787af`, `results/f2`) landed while the checks ran, so F1 to F6 are all merged and reach
  register code. Files `*-1b.txt`. This is the reading the rule reads.
- **1a**, the measurement branch `m/step1-1a` (local, never merged or pushed; `8ee39c2` on the
  first reading's tree, kept as `~/bin/sjs-step1-1a-8ee39c2`): the counted pipeline's ownership
  and borrow passes, then `ssa_uncount` keeps every count that pipeline keeps as a temporary
  `count` instruction (a retain's +1, a release's -1, an owned read's +1), which `x64_opt`
  lowers as the slot backend's templates count; call, step and helper answers keep their
  counts and a return hands its count over. Its exits write the uncounted kinds and leak what
  the frame held (no Richards run exits; a script that exits trips the engine's teardown
  check, so the branch is a measurement and nothing else). The patch is
  [`patch1a.py`](patch1a.py). It was taken once, on the first reading's tree: the known-read
  fix and F3 change what both builds run alike, so 1a's difference to 1b (the counts, 402M)
  stands; the 1a column is not the merged tree's.

| | first 1b | second 1b | third 1b | 1a | slot backend at MCD (`d471964`) |
| --- | ---: | ---: | ---: | ---: | ---: |
| optimized code over the run (`code:opt`) | 1,218.5M | 1,087.7M | 1,045.4M | 1,620.9M | 1,386.0M |
| whole run | 1,655.7M | 1,524.7M | 1,488.8M | 2,097.2M | 1,712.5M |
| function 9, per schedule-loop iteration | 290.1 | 258.7 | 248.4 | 386.9 | 323.3 |
| frame and spill moves, share of optimized code | 8.5% (103.1M) | 9.4% (102.5M) | 9.8% (102.5M) | 11.2% (181.5M) | |
| register moves, share | 9.5% (115.9M) | 13.0% (141.6M) | 12.0% (125.5M) | 11.2% (181.7M) | |
| count updates (1a's `count`) | | | | 16.6% (268.4M; 13.15 an iteration) | |
| Richards functions on the register backend | 13 of 13 | 13 of 13 | 13 of 13 | 13 of 13 | 0 of 13 |

The guard study's predictions for what has landed and reaches register code: 1b on today's
SSA 876M (841M to 912M) less F1 to F6 (66M, 36M, 29M, 54M, 16M, 37M), 638M (612M to 665M)
for the third reading; 674M for the second (no F2), 773M for the first (F1 and F6 only); 1a
1,010M to 1,111M. The third reading is 1.64 times its prediction, the second 1.61, the first
1.58; 1a is 1.46 to 1.60 times its range.

**The numbers the plan's rule reads** (third reading, every F item merged):

- richards1bM = 1,045.4.
- richards1aM = 1,620.9 (the 1a build on the first reading's tree, decision 9).
- pendingSavingsM = 0: F1 to F6 are merged and reach register code.
- projectedM = 1,045.4 - 0 = 1,045.4.

The earlier readings, each with the F items it lacked: first 1,218.5 - (8.5 + 6.7 + 16.4) x
4.277 = 1,083.3; second 1,087.7 - 8.5 x 4.277 = 1,051.3. Each item, once it reached register
code, took off about what the guard study predicted (F4, F5 and F3 together 130.8M against
99M; F2 42.3M against 36M), so the projections agree with the third reading to 4%.

**projectedM is above 800. By the plan's early-stop rule (plan.md, increment 5b, first
reading) the lane work that builds on the backend, 6N, 6R and 7, pauses, and these numbers go
to Julia before the old path is deleted.** The front-end items delivered what was predicted
(the known-read fix and F3 took 130.8M off, against 99M predicted for F4, F5 and F3; F2
42.3M, against 36M); what
does not hold is the register model's picture of the backend's code: values in registers with
almost no spill code, and the slot backend's register moves and jumps at half.

**Where function 9's 248.4 an iteration go** (third reading, `opclass`, roles): heap loads and
stores 77.2, checks (compare and branch) 47.8 (shape 11.1, tag 8.1, other 2.1), other compares
and branches 48.7, register moves 30.3, frame and spill moves 24.5, jumps 10.6, arithmetic
4.5, count updates 4.4 (stores' old values). By operation: `get.field` 101.2 (18.85 reads at
5.4 each), `put.field` 52.2, `branch` 18.5, `jump` 14.9, `to.optref` 10.4, `equals` 8.5. The
model's whole iteration after F1 to F6 is 149.2.

**Spills** ([`allocation-richards-fn9-1b.txt`](allocation-richards-fn9-1b.txt), second reading, the
`Assignment.print` of function 9 condensed to its value lines and each safepoint's counts):
1,608 bytes of homes, 41 units spilled for want of a register, 17 hard safepoints (the calls:
the setup's `new`s and `add*Task`s, and the task dispatch's fallback call inside the loop) and
57 soft ones. The 24.5 frame moves an iteration are mostly stores at definition: a value whose
interval crosses a call is stored to its home where it is made (design 6.4), and the loop's
values cross the fallback arm's call, which never runs, so the hot path pays a store per
definition (`get.field` 9.4 of them, the edge moves of `jump` 5.5, out-of-line trampolines
3.9, `put.field` 2.0, the poll's realm word 1.1). The register moves (34.1: copies into the
registers the templates read, edge moves into block parameters, 15.3 of them in `get.field`)
and the 49.7 compares and branches that are no checks are the rest of the gap. Design 12's list
(spill placement at the first safepoint instead of at the definition, slots pointers kept in
registers across reads of one object, intervals with holes) is where the gray-zone week would
start.

**Compile cost**, noted for the gate session (plan 5.4): the JIT compiler runs 315.6M
instructions on the Richards x20 run (third reading) against M0's 198.9M (+59%), above the 30% the plan
allows at the gate. The register backend now compiles every Richards function, and per
safepoint it walks every value several times (`liveAcross` from `layHomes`, `spill`, `mapOf`,
`reload`, `liveRegisters`): Richards' function 9 has 74 safepoints and some 1,500 values.

## Checks (full level), on `wt/laneA`

Three trees: `17f06fa` (the increment with its fixes; the engine unchanged, `plain` and
`observed` on `~/bin/engine-e05b2da`), the merged tree `c110e4f` (with Step 5 R1 and R2, the
increment 4 verification, lane B's known-read fix and F3; its own release engine), and the tree
merged as M5b, `6e35438` (with F2 too), on which the light level ran again after a rebuild.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings (both trees) |
| `silk test --timeout 900` in `jit` | 125 passed at `17f06fa` (with `44d5791`'s golden); 130 passed, 0 failed at `c110e4f` |
| `baseline_scripts.py`, release shell | 74 scripts at `17f06fa`, 76 at `c110e4f`, at thresholds 1, 5, 60 and both stress modes: all agree |
| differential, the eight configurations, `--count 1500 --timeout 60`, seeds 1 to 1500, `17f06fa` | 1,500 agree; register backend in `opt` 10,008 compiles, `opt-eager` 15,317, `opt-stress` 20,813, `opt-reconcile` 15,303 (at 5a: 2,111, 3,426, 3,930, 3,426) |
| the same at `c110e4f` | 1,500 agree; register backend in `opt` 10,010 compiles, `opt-eager` 15,317, `opt-stress` 20,809, `opt-reconcile` 15,302 |
| flavours `aliases,hoists` (the plan's test of deferred counting), 500, seeds 50001 to 50500, `plain,opt,opt-eager,opt-stress,opt-reconcile`, `17f06fa` | 500 agree |
| flavours `calls,closures,throws,catches,tries`, 500, seeds 51001 to 51500, the same five, `17f06fa` | 500 agree |
| memcheck, dev shell, `t53` to `t69` at `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint` | 0 errors in 54 runs, output equal to the release shell's: `t53` to `t65` (and `t66` plain and stress) on `17f06fa`'s dev shell, `t66` to `t69` on `c110e4f`'s |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` (both trees) |
| G3 | every benchmark within 5% of M0 by instruction count (below) |
| after merging F2, `6e35438` (light): `silk check` in the four packages, `silk test`, `baseline_scripts.py`, the eight x20 runs, differential 500 on the eight configurations (seeds 9001 to 9500, its own engine) | pass; 130 passed; 77 scripts agree in every mode; all print `done`; 500 agree |
| `embed-smoke` | `silk check` passes (G8) |
| interpreter budget | not run: 5b changes no engine file (the merged engine changes are R1's and F3's, each budgeted by its lane) |
| `scripts/check.py --skip-bench` | not run: no engine file changed |

**Functions on the register backend** (`--jit-stats`, x20 runs), optimized-register /
optimized-slots at `c110e4f`, at `6e35438` (with F2) and at M5a: richards 13 / 0, 13 / 0
(2 / 12); deltablue 68 / 43, 56 / 41 (18 / 93); crypto 67 / 99, 64 / 106 (1 / 166; Crypto's
compile count varies run to run); raytrace 67 / 64, 60 / 64 (8 / 127); earley-boyer 17 / 18,
17 / 18 (4 / 30); regexp 1 / 7, 1 / 7 (0 / 8); splay 23 / 21, 4 / 9 (2 / 42); navier-stokes
0 / 3, 0 / 3 (0 / 3). The counts move with F2 on DeltaBlue, RayTrace and Splay (not traced here;
every run prints `done`).
What keeps the rest on the slot backend is increment 6's: the array natives, concatenation,
`get.length`, `truthy`, `put.var`, `instanceof`, `typeof`, scope reads, `neg`, `mod`, `shr`,
`toint32`, general element accesses.

**G3, by instruction count.** Whole-process callgrind of the x20 runs (`--jit-stats`, the method
of `../m0/README.md`), `c110e4f` against M0's recorded counts:

| benchmark | M0 | M5b (`c110e4f`) | change |
| --- | ---: | ---: | ---: |
| richards | 1,763,213,080 | 1,465,195,130 | -16.90% |
| deltablue | 6,684,639,785 | 5,209,012,375 | -22.07% |
| crypto | 25,248,366,576 | 14,147,139,280 | -43.97% |
| raytrace | 21,060,701,547 | 21,603,156,849 | +2.58% |
| earley-boyer | 19,330,347,104 | 20,274,366,693 | +4.88% |
| regexp | 15,584,079,521 | 15,741,915,439 | +1.01% |
| splay | 1,773,531,279 | 1,839,115,704 | +3.70% |
| navier-stokes | 14,016,951,582 | 14,055,444,591 | +0.27% |

No reading is above 5% (the instruction count stands in for G3's CPU time, as at every merge
since M3; this host's counts also drift up to 2% between sessions, `../cd/README.md`).
Crypto's -44% is its many functions that call now on the register backend. EarleyBoyer, the
closest, pays for adoption: the calls it now makes from register code return
fresh pairs that the caller adopts (their count to zero, `jitDisplaced`, a drain that finds them
revived when they were stored). Decision 7 took 1.6M of its 8.6M `jitDisplaced` calls away;
7.0M remain. `jitDisplaced` inclusive is 1.41% of EarleyBoyer's run, 1.48% of RayTrace's and
2.23% of Richards' (whose 1.75M come from stores that drop a packet's last count), all above
contract 2.2's 1%: by the contract, Step 4 moves native-to-native returns to uncounted Object
returns. Reported here; nothing in Step 1 changes for it.

## Decisions, and why

1. **`new` lands in 5b** (the plan lists `new` with 6R). It is the same `call` op with
   STUB_CONSTRUCT instead of STUB_CALL_KEEP, and Richards' schedule function makes eight of
   them: without it the first reading would have read slot code. 6R keeps the construct entry's
   other work, concatenation and the array natives.
2. **Generic instruction steps land in 5b too** (6R's list names "generic call steps"):
   `call.result`, which 5b owns, only follows a generic call, and the step is one mechanism
   for the generic call, the stepping field read and store, and SITE_EQUAL and SITE_PUT_FIELD.
   Their in-place fast paths (the slot backend's `addInPlace` and `equalsInPlace` before the
   helper) are not ported: these sites are ones that left compiled code before.
3. **Steps are soft safepoints, calls hard ones.** A step runs where a helper declined, on a
   slow path, or for an instruction with no template; keeping registers across it (spill,
   restore) keeps its neighbours' code as it is. STUB_STEP keeps rbx, r14 and r15, the
   callee-saved registers a soft safepoint does not restore.
4. **`put.elem` asks the put_elem helper when the index is not below the count**, in lane B's
   `x64_opt_elements.silk`, out of line at a soft safepoint. Richards' `packet.a2[i] = v` into
   `new Array(4)` left compiled code at each fill; with the scheduler on the register backend
   those exits came from an inlined body, unlinked the scheduler and kept its dispatch
   general: 3.75G instructions for the x20 run and 9.4M calls through the stubs. The slot
   backend sends that case to the same helper.
5. **The reconciling poll of `--jit-reconcile-every-safepoint` runs inside the call's own link**
   (`Around.reconcile`), with the call's map and pins: a poll before the call would hold
   nothing of the outgoing cells, whose values may live nowhere else. When it throws or turns
   observation on, ecx says so as a call stub's answer would, and the call's exit is taken.
6. **What lives across a safepoint is also defined on every way to it.** Hull intervals stay
   (design 6.3); `liveAcross` drops a value whose definition does not dominate the safepoint,
   because there its register holds what an arm not taken left. Found by the differential
   under `--jit-reconcile-every-safepoint` (a reference of 2 held by `jitHeld`).
7. **A call's result that the next instruction returns keeps the call's count**: the common
   `return f(x)` neither drops it to zero (a `jitDisplaced` call and a drain) nor counts it
   again. Only for that adjacent shape, which no exit or safepoint can separate.
8. **The CD handover is left**: the 0.62 `check.deps` an iteration at the dispatch join stay.
   A test on the call's own return path needs an exit whose state is the one after the call
   (the result pushed, the pc past the call); the SSA has none, and a copy of the call's own
   exit would run the call again. It costs 1.2 instructions an iteration.
9. **1a measures on the first reading's tree only.** Rebuilding it on the merged tree changes
   what 1a and 1b run alike (the known reads, F3); the counts it isolates do not move.

## Problems found and left

- At `--jit-threshold=1`, a script whose top level runs `var p = new P(1), q = new P(2);` with
  `P` setting a field to `null` keeps every function it calls afterwards from being reported
  hot (`reported 1`), on this tree and on the branch head before it. `t60` builds its objects
  as literals so that its stress runs meet register code. Not traced.
- Compile cost (above) and `jitDisplaced` (G3 section) for Step 4 and the gate session.
