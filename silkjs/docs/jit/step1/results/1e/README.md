# Increment 1E: engine held mode (merge M1E)

1 December 2026, lane B, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment 1E.
Design: [`../../../designs-draft/step1-register-backend.md`](../../../designs-draft/step1-register-backend.md),
sections 3.3 and 3.6, tests in 9; contract section 2.2 with errata 6 to 8.

## What landed

- **Held mode** (`engine/src/js_gc.silk`). `enterHeldMode(runtime, scan, deferred, capacity)` sets
  `CompiledTable.heldScan`, the lent deferred list and the rest phase `GcPhase.Held`. At rest in
  Held every Object, FunctionBytecode and Module death waits on the zero queue (`enqueueHeld`);
  the queue drains only in `reconcile`: hold (+1) what the suspended frames' stack maps name,
  release the deferred list in phase Decrement, `drainZero`, give the holds back (a cell left at
  0 goes back on the queue, marked). With frames suspended, deaths batch until the zero stack is
  full; with none suspended a death reconciles at once, so behaviour changes only in when deaths
  drain. `drainPending` reconciles when anything waits. `collectCells` holds for the whole
  collection and gives the holds back after it. `drainZeroFrom` and `drainDeferred` keep the
  double-queue trap outside held mode (`revive` requires `heldScan`); in held mode a queued cell
  that got a count back leaves the queue (a linked one goes back into `gcObjects`).
  `holdCell`, `unholdCell`, `displaced`, `reconcileDeferred` (the poll service's reconcile, in
  `js_vm` `SERVICE_POLL`), `framesSuspended`, `leaveHeldMode` at `destroyRuntime`. `reconcile`
  checks the rest phase and a `reconciling` flag, so it never nests.
- **State.** `CompiledTable.safepoints`, `heldScan`, `deferred`, `deferredCapacity`,
  `deferredCount`, `reconciling`; `BaselineFrame.site` and `link` before `state`, which stays the
  last word (baseline code never writes them); `BaselineLayout.site`, `link`, `safepoints`.
  The struct ledger starts in [`../ledger.md`](../ledger.md).
- **The contract 2.2 audit**: the seven uniqueness guards, the four immediate Object frees, the
  Shape exemption and the count-zero lines, below.
- **jit.** `Jit.attach` puts the runtime in held mode when the optimizer is on and lends
  `DEFERRED_ENTRIES` (8,192) entries. `jit_helpers.DISPLACED` (`jitDisplaced`) for the code
  increment 3 emits; `jitHeld`, the scan, has nothing to walk until increment 3 links frames and
  traps if a frame is ever linked without a map.
- **Engine tests** (`js_gc_tests.silk`, design 9), with a test scan that holds one cell: a held
  cell at count 0 survives a drain and dies at the next reconcile; a queued cell that gets a
  count back leaves the queue and, killed again, is freed once; a held member of a garbage cycle
  survives `collectCells` with exact counts and dies once the hold goes; displaced strings wait
  in the deferred list, a displaced object is queued, both go at the next drain; an immediate
  free (`releaseLeafCandidate`) in held mode queues; out of held mode a last release frees at
  once. The existing suite is the "held mode off behaves as before" check. The verification
  added two (below): a queued cell that gets a count back and loses it inside the drain, and
  revival from the zero queue's overflow.

## The audit (contract 2.2)

Immediate Object frees, each queued in held mode:

| Path | How |
| --- | --- |
| `releaseLastObject` -> `destroyObject` | existing `phase != None` test sends it to `enqueueZero`, which queues in Held |
| `releaseLeafCandidate` -> `destroyLeaf` | existing `phase == None` test |
| `releaseOwnClosure` -> `parkClosure` | existing `phase == None` test |
| `dropFrameClosures` | runs in Held only with no frame suspended; its releases then reconcile at once, the immediate destroy it relies on |

Every other `destroyObject`, `destroyGc`, `parkClosure`, `destroyLeaf` and `HeapCell.destroy*` of an
Object, FunctionBytecode or Module is in a drain (`drainZeroFrom`, `drainDeferred`, `parkObject`,
`releaseDraining` when the zero stack is full, `destroyBytecode`, `destroyModule`), in the collector
(`removeCycles`, `destroyZombie`, `destroyUnlinked`, `recycleObjectCell`) or on a cell that is
dead already (`releaseWeak`'s emptied shell, `flushSpareSlots`, `discardUnpublished`). The rest
name Auxiliary payloads, strings, BigInts, Shapes, VarRefs, Scopes or Contexts.

Uniqueness guards (`framesSuspended`: `CompiledTable.safepoints != 0`), each tested only after
the count of 1 is seen:

| Site | Guard |
| --- | --- |
| `js_for_in.takeParked` | new, `js_for_in.silk:352` |
| `js_for_in.dropDirtyParked` | new, :370 |
| `js_for_in.quickStart` | new, :598 |
| `js_scopes.ownClosure` (via `releaseScope`) | new, once, after the scan found every owner and before `releaseOwnClosures` (`js_scopes.silk:281`) |
| `js_gc.soleClosureOf` (via `dropFrameClosures`) | new, on the Held branch only (`js_gc.silk:4481`); phase None returns as before |
| `js_gc.releaseLeafCandidate` | the existing `phase == None` test: in held mode phase None only occurs inside a reconcile or a collection, after the hold |
| `js_regexp_intrinsics_exec.refillResult` | new, `js_regexp_intrinsics_exec.silk:1581` |

`releaseDraining` and `releaseDrainingCold` are sound: every drain in held mode runs inside a
reconcile or a collection, after the hold.

Shape exemption (nine reads). No optimized frame holds a Shape cell without a count: `ValueBits`
has no Shape tag, `Ref` and `OptRef` are Objects only (H5), compiled shape tests compare the
object's shape version with a linked constant (`LINK_SHAPE_VERSION`) and keep no Shape pointer,
and the old backend's raw shape references sit in `CompiledTable.kept` with a count, which keeps
such a shape above 1. A Shape's count of 1 therefore means one object uses it and nothing else
does. `trade` (`js_shapes.silk:99`) swaps list places only; `prototypeCopyable` (:605, two reads,
the second of the prototype Object) only declines a copy; `ownShape` (:926) renews the version;
`addKeyedProperty` (:1669) and `addUntransitionedAs` (:1683, two reads) grow the shape through
`appendMetadata`, which renews the version on every add (:1802). The contract's worry, a keyed
shape growing in place under an unchanged version, does not occur in the ported code: no guard,
interpreter cache or compiled test can prove a property absent under a version a later in-place
add keeps. `js_constructor_ops.silk:201` and `js_construct_eval.silk:867` decline a fast path on a
count of 1 and mutate nothing.

Count-zero assumptions (a comment at each site):

| Site | Held mode |
| --- | --- |
| `js_async_functions.awaitHandler` | count 0 means not reused; no frame holds a handler, no script sees one |
| `js_heap_snapshot.visit` (:265) | a held queued cell is reported without children; reporting only |
| `js_heap_snapshot.queryObjects` (:530) | a held queued cell is left out; reporting only |
| `js_gc.releaseWeak` | count 0 with mark 0 is an emptied shell: every Object at count 0 in held mode is queued with mark 1. Step 3's fresh cells (count 0, mark 0) must get a count before a weak reference can name one |

## Checks (full level), on `wt/laneB` at `c0dbcef`

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 106 passed, 0 failed |
| `scripts/check.py --skip-bench`, release engine `c0dbcef` | all checks passed (native regression suite with the six new tests, upstream and SilkJS scripts, bytecode images, differential plain against observed) |
| `baseline_scripts.py`, release shell | 49 scripts at thresholds 1, 5, 60: all agree (the `--jit-opt` runs are in held mode now) |
| differential, every configuration that exists (`plain,observed,baseline,baseline-eager,opt,opt-eager`), `--count 1500 --timeout 60` (covers the light 500) | 1500 agree, 0 mismatch; 1500 programs optimized and exited in `opt` and in `opt-eager` (67,853 and 82,462 functions optimized), both in held mode |
| flavour runs: `aliases,hoists` (design 9's test of deferred counting), 500 programs, same configurations | seeds 5001 to 5500: 500 agree, 0 mismatch; 500 programs optimized in `opt` and `opt-eager` |
| memcheck | the increment adds no script; the 49 `tests/baseline` scripts ran under memcheck (`--error-exitcode=99`) on a dev shell of `c0dbcef` at `--jit-opt=2 --jit-threshold=1`, where held mode reconciles every death: 48 scripts with 0 errors. `t43.js` reports 1,794 "conditional jump depends on uninitialised value" errors from 3 contexts inside optimized code (called from `baselineLoop`); the dev shell of the increment 0 verification (`verify-0/sjs-v0-dev`, before this increment) reports the same 1,794 from 3 contexts, and both release shells (M0 and `c0dbcef`) report 0 on it. Pre-existing, not from this increment (open items) |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| interpreter budget | below: within 0.5% on all eight |

## Interpreter budget

`SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions`, one-unit release engines run
from `~/bin`: the reference `de946cf`, the M0 engine (`025179d`) and this increment's
(`c0dbcef`).

| benchmark | de946cf | M0 | 1E | 1E / de946cf | 1E / M0 |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 515,948,102 | 514,988,322 | 514,988,096 | -0.19% | -0.000% |
| deltablue | 730,286,363 | 706,451,292 | 707,948,663 | -3.06% | +0.212% |
| crypto | 3,161,102,946 | 3,164,796,041 | 3,164,616,682 | +0.11% | -0.006% |
| raytrace | 1,051,615,718 | 1,048,103,189 | 1,048,929,218 | -0.26% | +0.079% |
| earley-boyer | 1,072,571,820 | 1,076,018,264 | 1,076,140,094 | +0.33% | +0.011% |
| regexp | 1,165,550,663 | 1,167,804,552 | 1,168,103,426 | +0.22% | +0.026% |
| splay | 1,080,417,939 | 1,084,410,907 | 1,084,457,285 | +0.37% | +0.004% |
| navier-stokes | 1,138,502,816 | 1,140,545,397 | 1,140,545,612 | +0.18% | +0.000% |

Worst against `de946cf`: Splay +0.37%, as at M0; the increment adds 0.004% there. The largest step
against M0 is DeltaBlue, +0.21%, still 3.06% under the reference. A callgrind profile of DeltaBlue
on both engines puts the whole difference in `executeLoop`'s own instructions (+1.40M of +1.50M;
`releaseLastObject` +21K, nothing else above 300): the interpreter loop's code changed shape
around something inlined into it, not a guard executing (the guards sit behind counts of 1 on
paths DeltaBlue runs rarely). The guards together are bounded by the per-benchmark steps above:
at most 0.08% on any benchmark but DeltaBlue, 0.004% on Splay. The plan's cost for `enqueueZero`
(a field compare in its room test) does not exist: the rest phase makes the None path of
`enqueueZero` unchanged. (The verification added one mark test to `enqueueZero`, outside cycle
removal; it costs nothing measurable, see the verification below.)

## Decisions, and why

- **The rest phase `Held` instead of `RuntimeState.zeroStackRoom`.** The port added immediate
  Object frees outside the zero queue (`releaseLastObject`, `releaseLeafCandidate`,
  `releaseOwnClosure`, `dropFrameClosures`), and all of them already test phase None. A rest
  phase other than None routes each through the queue with no instruction on the interpreter's
  path; the room field would have routed `enqueueZero` alone and every other path would have
  needed a test of its own. Held mode is still defined by `heldScan` (contract 2.2): the phase
  and the field are set and cleared together by `enterHeldMode` and `leaveHeldMode`, and nothing
  else writes Held. `reconcile` therefore asserts the rest phase Held where the contract says
  None.
- **Two scans instead of `RuntimeState.heldCells`.** `reconcile` runs from `enqueueZero`, which
  has no allocator, and the number of held cells has no bound (deep recursion), so a list of them
  could neither grow nor be sized. `HeldScan` takes an operation, `HELD_HOLD` then
  `HELD_RELEASE`; the frames cannot change between the two, since nothing in between runs
  JavaScript or writes a frame.
- **The deferred list is lent storage (`CompiledTable.deferred`), not a `RuntimeState` List.**
  `displaced` runs from compiled code without an allocator; the jit lends the storage as it lends
  the kept list and the site shapes. A poll is forced at half full (4,096 of 8,192, the design's
  number); a full list traps. **Increment 3 must keep the displacements between two polls under
  4,096** (every loop back edge and every optimized entry polls), or make the full path a
  safepoint.
- **`dropFrameClosures` keeps its fast path in held mode when no frame is suspended.** Its
  releases then reconcile at once, which is the immediate destroy it relies on; returning early
  in all of held mode would have cost every JIT run the fast free of local closures.
- **The `js_scopes` guard sits after the scan**, before `releaseOwnClosures`, so `releaseScope`
  reads `safepoints` only when it is about to free, not at every scope exit with few owners.
- **`reconciling` is an ordinary field**: the language has no debug-only fields.

## Open items found

- **`t43.js` under memcheck on dev shells.** Optimized code that answers equality (`t43` is
  "equality answered in compiled code") branches on uninitialised bytes on a dev build, already
  before this increment; release builds are clean. Probably a compare of a payload word that a
  dev build leaves unwritten for a primitive (`null`, `undefined`, a boolean). It belongs to the
  old backend's `equals` template, which increment 7 deletes; the new backend's `equals` should
  compare tags before payloads. Not fixed here: no file of this increment is involved.

## For the next increments

- Increment 3: `jitHeld` walks `CompiledTable.safepoints` through `BaselineFrame.link`, calls
  `holdCell` or `unholdCell` per entry by the operation it is given, and must name the same cells
  for both; the full deferred list (above).
- Step 3: fresh cells at count 0 and mark 0 meet `releaseWeak`'s emptied-shell test (count-zero
  table).

## Verification (worktree `wt/verify-1e`, from `b934e29`)

An adversarial pass over the diff against the contract (2.2, errata 6 to 8), design 3.3 and 3.6
and the plan's entry, then the full check rerun on fresh builds with the fix below.

Found and fixed:

- **A queued cell that got a count back was queued twice when it lost the count inside a
  drain, and destroyed twice.** Held mode lets a dead cell an optimized frame holds wait on the
  zero queue (mark 1) and then get a count back when the frame stores it. `enqueueHeld`
  skipped a marked cell at rest, but a drain runs in phase Decrement, and there `enqueueZero`
  queued without looking at the mark; so did its None branch, which runs inside `collectCells`
  in held mode (`releasePins` and the like, after the hold, with the queue not yet drained).
  Case: the frame holds `a`, the heap drops `a` to 0 (queued), the frame stores `a` into `b`
  (count 1, still queued), `b` dies (queued after `a`). The next reconcile destroys `b` first,
  `releaseDraining` sees mark 1 and takes the slow path, `a` reaches 0 and goes on the stack a
  second time; the drain destroys it, then pops the stale entry. A new engine test does exactly
  this and stopped the test process with "QuickJS invariant violated" in `destroyObject` under
  `drainZeroFrom`. Nothing in this increment reaches it (no frame is linked before increment
  3), increment 3's code does: an optimized function that reads a field, clears it, and stores
  the value into a new object. Fix: `enqueueZero` returns for a marked cell before its None,
  Held and Decrement branches (the cycle-removal branch already tested the mark), and
  `enqueueHeld` lost its own copy of the test. Outside held mode no marked cell reaches those
  branches (`queueIfDead` relies on the same rule: a marked cell is queued already or the
  collector's), so the test changes nothing there; it costs one byte compare on the paths that
  queue, none on the immediate free at rest. Design 3.6 had the test in the no-room branch only.
- **A second test** queues 296 displaced objects (past the 256-entry zero stack, into the
  arenas' overflow bits), stores the first and the last again, and checks that the drain frees
  the other 294 and revives both, wherever they waited.

Checked and found sound: the uniqueness guards at the seven sites and their placement after the
count of 1; every phase test in the engine now that Held is a rest phase (`drainPending`,
`releaseLastObject`, `releaseLeafCandidate`, `releaseOwnClosure`, `dropFrameClosures`,
`js_shapes.trade`, `unclaimEmptyArenas`, `tenureMembers`, the heap snapshot's busy test; no jit
code reads `gcPhase` or its numbering); `collectCells` in held mode (the hold covers trial
deletion and the weak sweep, `require(zeroQueueEmpty)` holds because the drain revives every
held queued cell); `revive` and `reviveLinked` keep the double-queue trap outside held mode;
the Shape exemption (`appendMetadata` renews the version on every add); parked cells (closures,
await handlers, promises) leave the queue with mark 0, so the new mark test never skips one.

| Check | `b934e29` + fix (release engine and shell built in `wt/verify-1e`) |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 106 passed, 0 failed |
| `silk test --file src/js_gc_tests.silk` in `engine` | 40 passed (the 8 held-mode tests among them); the new drain test fails without the fix |
| `scripts/check.py --skip-bench` | all checks passed |
| `baseline_scripts.py`, release shell | 49 scripts at thresholds 1, 5, 60: all agree |
| differential, `plain,observed,baseline,baseline-eager,opt,opt-eager`, `--count 1500 --timeout 60`, seeds 7001 to 8500 | 1500 agree, 0 mismatch; 1500 programs optimized and exited in `opt` and `opt-eager` |
| flavour run `closure,closures,frames,writes,iteration,aliases,hoists` (closure deaths, `dropFrameClosures`, `releaseScope`, for-in parking, plus the implementer's two), 500 programs, seeds 9001 to 9500, same configurations | 500 agree, 0 mismatch |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| memcheck | no new script; the fix is one compare, covered by the engine tests above |

Interpreter budget, `v8bench.py --instructions` on a quiet host (measure lock and both build
slots held), engines from `~/bin`: the reference, M0, the increment as merged, and with the fix.

| benchmark | de946cf | M0 (025179d) | c0dbcef | with the fix | fix / de946cf | fix / M0 | fix / c0dbcef |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| richards | 515,948,652 | 514,988,969 | 514,988,852 | 514,988,633 | -0.19% | -0.000% | -0.000% |
| deltablue | 730,287,014 | 706,451,981 | 707,949,332 | 707,916,971 | -3.06% | +0.207% | -0.005% |
| crypto | 3,160,090,048 | 3,164,391,516 | 3,165,075,524 | 3,164,704,975 | +0.15% | +0.010% | -0.012% |
| raytrace | 1,051,718,860 | 1,047,470,053 | 1,048,930,754 | 1,047,701,471 | -0.38% | +0.022% | -0.117% |
| earley-boyer | 1,072,572,184 | 1,076,018,686 | 1,076,140,856 | 1,075,957,394 | +0.32% | -0.006% | -0.017% |
| regexp | 1,165,543,994 | 1,167,773,360 | 1,168,100,676 | 1,167,659,862 | +0.18% | -0.010% | -0.038% |
| splay | 1,080,418,496 | 1,084,411,530 | 1,084,458,046 | 1,084,404,130 | +0.37% | -0.001% | -0.005% |
| navier-stokes | 1,138,503,328 | 1,140,545,979 | 1,140,546,314 | 1,140,546,002 | +0.18% | +0.000% | -0.000% |

Worst against `de946cf` is still Splay at +0.37%. A first run of the same engines while a build
and the differential loaded the host read RegExp at +0.415% (`c0dbcef`) and +0.375% (the fix),
about 2.5M instructions more than the quiet run, with `de946cf` within 10K of it. The likely
cause is that `drainZeroFrom` reads the clock to decide when a long drain defers its releases
(`RELEASE_COLD_NANOSECONDS`), so the count can follow host load. Budget runs belong on a quiet
host, under the measure lock.

Left open: held mode's cost in the JIT configurations (every death reconciles while no frame is
suspended) was not measured here; G3 measures it from M3 on.
