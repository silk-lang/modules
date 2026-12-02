# Held mode reconciles when its zero stack fills (G3 headroom)

2 December 2026, lane C (remote machine), for Julia. Asked by the coordinator after R5b: find
where EarleyBoyer (+4.67% against M0) and RayTrace (+2.34%) spend the instructions they gained
with increment 5b and F2, and fix what belongs to Step 1's code. The cause is in held mode
(increment 1E's), which is nobody's work in progress.

## What the profiles showed

Whole-process callgrind of the x20 runs (G3's), by function, M0 (`025179d`) against the R5b
head (`7351f97`):

| | EarleyBoyer | RayTrace |
| --- | ---: | ---: |
| total against M0 | +903.5M | +492.5M |
| `jitDisplaced` (new) | +175.7M | +176.0M |
| `overflowZero` | +110.5M | +323.4M |
| `refillZero` | +65.6M | +199.4M |
| `drainZeroFrom` against `drainDeferred` | +30.5M | -321.5M |
| `jit_exit_state.decode` | +30.5M | +49.9M |
| native code | +415.7M | -377.8M |

Both benchmarks drop about 7 million counts to zero in optimized code an x20 run
(`--jit-stats displaced` 7,003,941 and 6,418,360). In held mode every such death waits on the
zero queue for a reconcile, and only a half-full deferred list (`gc.displaced`) asked for one.
The zero stack holds 256 cells, so between reconciles almost every death overflowed it: a
pooled cell is marked in its arena's scratch bits (`overflowZero`) and later moved back one by
one (`refillZero`). RayTrace took 9,496,448 overflows (5.3M from `releaseDeferred` under
`jitRelease` and `jitFrameExit`, 4.2M from `jitDisplaced`), EarleyBoyer 4,387,399, against 238
reconciles.

## What landed

- **`engine/src/js_gc.silk`**: `zeroStackFull(runtime)`, true in held mode when the zero stack
  is full; `displaced` answers true for it as for a half-full deferred list (the caller then
  makes every context poll); `reconcileDeferred` (the poll service's) also reconciles when the
  stack is full or cells have overflowed it.
- **`jit/src/jit_helpers.silk`**: `jitRelease` makes every context poll when the release left
  the zero stack full.
- **`engine/src/js_baseline.silk`**: `linkFromSite()`, BaselineFrame.link's distance past
  BaselineFrame.site over a 64-word probe. Reconciles went from 238 to 17,359 on EarleyBoyer,
  and the held scan (`x64_safepoints.jitHeld`, twice a reconcile) took that distance from
  `layout()`, which clears an 8 KiB probe to measure every structure: +278M of `memset`.
  `jitHeld` now calls `linkFromSite`.
- **Test**: `jit/tests/baseline/t117.js`: optimized loops dropping hundreds to thousands of
  objects an iteration, a cell a suspended frame names across a call that kills many, cells
  stored again after their count reached zero, a weak reference whose holder lives; 664,224
  displaced deaths at `--jit-opt=2 --jit-threshold=1`.

## Checks

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 152 passed, 0 failed |
| `scripts/check.py --skip-bench`, release engine (1E's engine tests among them) | all checks passed |
| `baseline_scripts.py` | 88 scripts (with `t117.js`), all agree |
| `regexp_scripts.py`, `regexp_corpus.py` | all agree in the four configurations |
| `gen_calls.py`, `gen_watches.py`, seeds 50000 to 50299 | 300 and 300 programs, 0 failed |
| memcheck, release shell, `t53` to `t69`, `t100` to `t107` and `t117` at `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3`, `--jit-reconcile-every-safepoint` | 78 runs, 0 errors |
| differential, `plain,baseline,baseline-eager,opt,opt-eager,opt-stress,opt-reconcile`, seeds 91001 to 91300 | 300 agree |
| differential, flavours `aliases,hoists` (deferred counting), `plain,opt,opt-eager,opt-stress,opt-reconcile`, seeds 95001 to 95300 | 300 agree |
| interpreter budget against `de946cf` (quiet machine, both slots) | worst Splay +0.40%, EarleyBoyer +0.32%; against the R5b engine identical on seven, crypto -0.006% |
| G3 against M0 | every benchmark within 5% (below) |

The budget is cumulative over the branch; this change moves no interpreter count: the poll
service and held mode run only with optimized code.

## Numbers

G3 (whole-process callgrind of the x20 runs, `--jit-opt=20 --jit-threshold=20`, from
`modules/jit/prof/bench/fixed` in lane C's worktree):

| benchmark | M0 (`025179d`) | R5b (`7351f97`) | this change | against M0 |
| --- | ---: | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,306,823,041 | 1,313,325,782 | -25.52% |
| deltablue | 6,684,639,549 | 4,985,447,345 | 4,961,587,756 | -25.78% |
| crypto | 25,081,521,822 | 12,790,830,891 | 12,796,710,336 | -48.98% |
| raytrace | 21,060,710,464 | 21,553,255,001 | 21,014,305,172 | -0.22% |
| earley-boyer | 19,330,370,898 | 20,233,829,445 | 19,461,967,343 | +0.68% |
| regexp | 15,583,885,735 | 15,104,261,816 | 15,017,717,097 | -3.63% |
| splay | 1,773,529,495 | 1,809,116,020 | 1,778,479,901 | +0.28% |
| navier-stokes | 14,016,975,112 | 14,017,840,525 | 14,017,858,152 | +0.01% |

All eight print `done`. The reconcile trigger alone (before `linkFromSite`) gave RayTrace
21,098.7M and EarleyBoyer 19,754.8M; `linkFromSite` took 84M and 293M more off them.

What remains of EarleyBoyer's +0.68% is native code (+416M against M0, the register backend's,
lane A's) and `jitDisplaced` itself (201M, about 29 instructions a death), less what the engine
now spends in `constructPlanned` and the queue (-417M and -997M).

## Decisions

- **Reconcile when the stack fills, rather than a larger stack.** A larger `zeroStack` grows
  RuntimeState and only moves the point where deaths overflow; a reconcile at a full stack keeps
  every death on the stack. It costs a frame scan a reconcile, which `linkFromSite` keeps small.
- **The trigger is a forced poll, not a reconcile inside the release.** `jitRelease` and
  `gc.displaced` run inside optimized code with no hooks to drain with, and a drain there could
  finalize cells the code is about to name; the poll is the safepoint held mode already uses.
- **`jitFrameExit`'s releases do not force polls.** After an exit the interpreter runs; the next
  poll of optimized code reconciles a full or overflowed stack (`reconcileDeferred`), and
  `jitRelease` and `gc.displaced` trigger far more often.

## After merging the branch

Merged with the branch at `dc98bda` (counted loops, lane A's compile cost, the R5b
verification; no conflict, no engine file changed): `silk test` in `jit` 153 passed,
`baseline_scripts.py` 91 scripts, `regexp_scripts.py` and the corpus agree, and G3 against M0:
richards -28.13%, deltablue -25.96%, crypto -51.23%, raytrace -0.23%, earley-boyer +0.68%,
regexp -3.63%, splay +0.11%, navier-stokes +0.01%.

## Verification

An independent verification of `debaa57e` (head `b96d5ae`) found no fault. Reentrancy: a
reconcile cannot start inside one (`reconcileDeferred` and `zeroStackFull` require phase Held,
which a reconcile leaves from `holdFrames` to `unholdFrames`, and no JavaScript or optimized
code runs inside it); the change adds no reconcile site, only makes the poll service's fire more
often. The trigger: overflowed cells drain at the next reconcile; with no optimized frame a full
stack still drains at the next interpreter death, a job boundary, the GC threshold or teardown;
`forcePolls` cannot loop (a reconcile never calls it); `zeroPending != 0` in
`reconcileDeferred` is implied by a full stack and harmless; `linkFromSite` equals
`layout().link - layout().site`. Death order stays last in, first out within a drain; WeakRef
and FinalizationRegistry results match the interpreter and node; peak memory unchanged or lower
(RayTrace 26 MB against 28 MB).

Its checks: `silk check` in the four packages, `silk test` 154, engine `check.py`, 92 baseline
scripts, `gen_calls.py` and `gen_watches.py` 300 each on fresh seeds, memcheck 117 runs (t53 to
t69, t100 to t109, t114, t115, t117 and 9 focused programs in the three modes) with 0 errors,
differential 300 and the `aliases,hoists` flavours 300 with 0 mismatches, 12 focused programs
(deep recursion holding cells, WeakRef and FinalizationRegistry across batches, deaths in
getters called from optimized code, exceptions unwinding 40 optimized frames past a large drop,
nested natives with callbacks, a full stack then a deoptimization) agreeing with node in five
configurations. G3: EarleyBoyer 19,446,418,093 (+0.60%), RayTrace 21,011,851,552 (-0.23%);
with the trigger reverted 20,217,189,489 and 21,536,051,197.

**The trade-off it measured.** A reconcile scans every suspended optimized frame, so a program
with deep recursion of optimized frames above a loop that kills many objects pays a scan of
them every 256 deaths: with 600 such frames, 606M instructions against 367M with the trigger
reverted at 30,000 iterations, 1.74G against 1.23G at 100,000. Wall time is equal or better from
a million iterations on, where without the trigger the garbage piles up. Left as is: the
benchmarks and the scripts do not reach that shape, and a cheaper scan (one that skips frames
whose maps name nothing queued) is where to start if a program does.
