# Increment CD: code dependencies and constant globals, F1 (merge MCD)

1 December 2026, lane B, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment
CD. Design: the new section 3.7 of
[`../../../designs-draft/step1-register-backend.md`](../../../designs-draft/step1-register-backend.md),
written first. Guard study: [`../../../step05/guards/README.md`](../../../step05/guards/README.md),
F1.

## What landed

- **The design note** (step 1 design 3.7): what a dependency is (a watched cell and the code's
  validity byte), how it is registered (`LINK_DEPENDENCY`, `LINK_BINDING`; F2 adds its holders the
  same way), what ends it (a write of the binding, through one engine path, with a hook to the
  embedder) and how running code stops relying on it (a test at every entry, a `check.deps` guard
  after anything that can run JavaScript, an exit when it fails).
- **Engine.**
  - `VarRef.isConst` becomes `VarRef.flags`: `VARREF_CONST`, `VARREF_WATCHED`,
    `VARREF_WAS_WATCHED`. The fast write paths of `put_var` (the interpreter's
    `storeInitialized`, `js_baseline.writeVariable`, `js_compiled_objects.writeVariable`) test
    `CONST | WATCHED` with the one byte test they made for a constant (`storesSlowly`), so a
    watched binding goes to the interpreter's slow path and the interpreter's own path is the
    instructions it was.
  - `js_var_refs.store`: `replace` for a global binding, which first ends a watch and calls
    `js_gc.watchEnded`. Every write of a global binding's value goes through it: `put_var` and
    `put_var_init` (`js_vm_globals.step`), the global object's property writes, definitions and
    deletions (`js_property_mutations`, five sites), global declaration instantiation
    (`js_global_bindings`, two), lazy global initializers (`js_auto_init`). The writers that
    still call `replace` write cells that are never watched: frame and closure cells
    (`put_var_ref`, mapped arguments), cells made a line before, module cells.
  - `CompiledTable.watchEnded` (the embedder's `WatchEnded`, set with `js_gc.setWatchEnded`);
    `js_compiled_inline.bindingWatchable` and `watchBinding`; `js_baseline.environment`.
- **JIT.**
  - `ssa_consts.silk` (new pass, before either pipeline, out of `ssa_translate`): folds a
    `get.var` of an owned cell of an exact inline target that the runtime offers
    (`CallTarget.constants`: holds an Int, watchable) into `box.i32` of `const.i32`, records it in
    `Function.dependencies`, and places the `check.deps` guards.
  - `ssa`: `Op.CheckDeps` (`check.deps`), `BindingDependency`, `Function.dependencies`,
    `Function.copyExit`; the verifier, the printer, `quiet` (simplify and shapes) know the op.
  - `ssa_calls.steppable`: what the slot backend may step on its frame, one predicate that
    `x64_backend` and `ssa_consts` share.
  - Both backends lower `check.deps` as `cmp byte [r12 + disp32], 0; jne exit`
    (`asm_x64.cmp8DispSymbol`, its displacement a `Value32` relocation; `encodings.py` and the
    fixtures have six new linked forms) and test the same byte at the call and the construct
    entry before the prologue (`x64_frame.enter` and `tails`, `Frame.validity`), going to the
    baseline code when it is set. The register backend binds `LINK_DEPENDENCY` and one
    `LINK_BINDING` per binding; the slot backend names the byte by a positional symbol after the
    array natives (`x64_backend.validitySymbol`).
  - `jit_runtime`: the offers (`constantsOf`), one validity byte per dependent code
    (`BaselineEnv.invalidated`, 4,096, never reused), the watches set after the code is placed
    and before it is linked, the dependency table, and `jitWatchEnded`, which sets the byte of
    every code that depends on the cell and gives a function whose current code it is back to its
    baseline code (as the exit-burst rule does), to be optimized again without the binding.
  - Shell: `--jit-no-consts` (`ssa_opt.PASS_CONSTS`); `--jit-stats` prints `dependent-codes` and
    `invalidated`.
- **Tests.** Script `tests/baseline/t52.js` (the plan's script: a callee rewrites a constant global
  the optimized caller folded, between two reads of it; then an optimized writer, a property write
  and a redefinition through the global object, a getter that the caller's own stepped field read
  runs, a constructor entered after the change, a deletion, and recursion that rewrites the
  binding under suspended frames). `ssa_tests.constantGlobalsFoldUnderDependencies` (a test after
  a call, none without one, nothing without an offer; both pipelines verify).
  `x64_opt_tests` checks `INVALIDATED_OFFSET`.
- **`engine/scripts/differential.py`**: flavour `constglobals`, in the default mix at weight one:
  per function, globals holding Ints that a hot inlined method reads, rewritten once the function
  has run hot (by a callee between two reads, by the function's own store, through the global
  object, by a redefinition). The existing flavours barely reach F1: the default mix of 1,500
  programs made 8 dependent codes and invalidated none, `globals,writes,closures` none at all;
  500 programs of `constglobals` make thousands (below).

## Checks (full level, engine files changed), on `wt/laneB`

At `0d9d854` (the increment merged with M5a.0), shells and engines built from that commit; then
the branch brought Step 5's R0 (a fix in the engine's regexp compiler and validator, and regexp
scripts), merged as `d471964`, after which the light checks, the x20 runs and the budget ran
again on builds of `d471964` (the last rows).

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 120 passed, 0 failed |
| `scripts/check.py --skip-bench` | all steps pass; the native suite (579 tests) failed once with no output after 922 s while the host was loaded (other lanes' builds, valgrind, the differential), and passed when run again on its own: 579 passed, 0 failed |
| `baseline_scripts.py`, release shell | 53 scripts at thresholds 1, 5, 60, and with `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: all agree |
| differential, all eight configurations, `--count 1500 --timeout 60`, seeds 1 to 1500, the mix before `constglobals` | 1,499 agree; seed 698 timed out at 60 s in `baseline`, `baseline-eager` and `opt` at once while the host was loaded (the program runs in 0.2 s); run again alone it agrees in all eight |
| differential, the same, the mix with `constglobals` (`7616563`) | 1,500 agree; in `opt` 203 codes with a dependency, 84 invalidated; register backend 953 compiles |
| flavours `globals,writes,closures` (the plan's), 500, seeds 70001 to 70500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree |
| flavours `calls,method,fields`, 500, seeds 71001 to 71500, the same five | 500 agree |
| flavour `constglobals`, 500, seeds 72001 to 72500, the same five | 500 agree; in `opt` 3,565 codes with a dependency, 1,523 of them invalidated while they could run |
| `differential.py --self-test` | PASS |
| memcheck, dev shell, `t52.js` at `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint` | 0 errors in 3 runs |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| interpreter budget (`d471964`) | within 0.5% on all eight; worst Splay +0.37% against `de946cf`, as before; against the branch head's engine every benchmark moves by 0.008% or less (below) |
| G3 | every benchmark within 0.3% of its M0 instruction count or below it (below) |
| `embed-smoke` | `silk check` passes (G8) |
| after merging R0, at `d471964`: `silk check` in the four packages, `silk test` in `jit` | pass, no warnings; 120 passed, 0 failed |
| after merging R0: `baseline_scripts.py` on the release shell | 53 scripts, every threshold and both stress modes: all agree |
| after merging R0: the eight x20 runs | all print `done`; the same backends and dependencies as below (Crypto 1 / 156 and 77 dependent codes in that run) |
| after merging R0: differential, all eight configurations, 500, seeds 3001 to 3500 | 500 agree; in `opt` 64 codes with a dependency, 27 invalidated; register backend 298 compiles |

## Richards: what F1 saves (callgrind)

`valgrind --tool=callgrind --dump-instr=yes $S --jit-opt=20 --jit-threshold=20 --jit-dump
--jit-stats x20-richards.js`, then `step05/guards/tools/opclass.py ... --iters 3830889 --region 8`,
`frontend.py` and `2026-11-30-evidence/tools/breakdown.py`. Before: the branch head's shell
(`14e650d`, `~/bin/sjs-laneC-14e650d`); after: this increment's (`0d9d854`). Richards' schedule
loop still runs on the slot backend (0 of 13 functions on the register backend), so that is the
backend measured.

| | before | after | change |
| --- | ---: | ---: | ---: |
| optimized code over the run (`code:opt`) | 1,429,005,815 | 1,385,994,232 | -43.0M (-3.0%) |
| whole run | 1,756,268,760 | 1,712,537,167 | -43.7M |
| JIT compiler (`jit-compiler`) | 199,948,701 | 197,957,880 | -2.0M |
| schedule loop, function 9, per iteration | 333.64 | 323.33 | -10.31 |

Per iteration of the schedule loop, by SSA operation (the folded reads are 3.87 `get.var`s an
iteration, all owned cells of inlined task and scheduler methods: `STATE_*`, `ID_*`, `KIND_*`):

| | before | after | change |
| --- | ---: | ---: | ---: |
| `get.var` (3.87 reads: address, two loads, two stores to the slot) | 19.56 | 0.05 | -19.51 |
| `unbox.i32` (5.37 to 3.44 tests: the 1.93 of a global read fold) | 16.29 | 10.61 | -5.68 |
| `box.i32` (the folded constants, written to their slots for the stores and `equals` that read them) | 6.15 | 15.71 | +9.56 |
| `const.i32` | 0.28 | 5.29 | +5.01 |
| `check.deps` (0.62 tests) | 0 | 1.23 | +1.23 |
| `equals` (0.95, against a folded constant) | 11.38 | 11.38 | 0 |

On the slot backend a constant still costs its slot: a store of a global into an object field or
an `equals` against one reads the value from its slot, so `box.i32` writes the tag and payload
there (five instructions), much as the read did. That is the slot backend's nature, which
increment 7 deletes; the guard study's 15.5 is a register-model figure.

**Against the prediction, on the guard study's register model** (`frontend.py`, the same tools on
the same runs): Step 1's backend on this SSA goes from 187.46 to 175.15 instructions per
iteration, a saving of 12.31 against the predicted 15.51 (79%). The difference: the `equals`
against a folded global keeps its tag test of the constant (6.16 in the model against 4.27 that
F1's prediction assumed, 1.89), and the 0.62 `check.deps` an iteration (1.23). With the remaining
items (F2, F3, F6) the model gives 149.10 per iteration (638M) against 145.93 (624M) at F45.

The memo's trigger (F1 to F5 saving under 35 of their predicted 47 an iteration) is read once F3
has merged too. So far F1, F4 and F5 save 29.68 of their predicted 31.90 (12.31 here, 17.37 at
F45), 93%.

**Where the 0.62 tests come from.** `ssa_consts` puts a test after each call at the first
instruction with an exit in the call's block. The schedule loop's dispatch of `task.run` over its
four task kinds has a fallback arm that makes the call when no known target matches; that arm
ends with the call and a jump, so its untested state reaches the block where the arms join
(`b135` of function 9), and the test goes before that block's first store, which every iteration
passes. A test inside the call's own return path would cost nothing there, but needs an exit
whose state is the one after the call: the register backend's call template (5b) can give it one;
the slot backend has none. Recorded as a handover for 5b: when calls land in `x64_opt`, a call
whose block ends before any exit can carry the test on its return path and the guard after it goes.

## G3, by instruction count

Whole-process callgrind of the x20 runs (the method of `../m0/README.md`), this increment's release
shell against M0's recorded counts:

| benchmark | M0 | MCD (`0d9d854`) | change |
| --- | ---: | ---: | ---: |
| richards | 1,763,213,080 | 1,634,651,232 | -7.29% |
| deltablue | 6,684,639,785 | 5,926,891,518 | -11.34% |
| crypto | 25,248,366,576 | 25,321,383,389 | +0.29% |
| raytrace | 21,060,701,547 | 21,047,846,447 | -0.06% |
| earley-boyer | 19,330,347,104 | 19,334,787,051 | +0.02% |
| regexp | 15,584,079,521 | 15,592,067,886 | +0.05% |
| splay | 1,773,531,279 | 1,772,837,962 | -0.04% |
| navier-stokes | 14,016,951,582 | 14,017,343,111 | +0.003% |

No reading is above 5%. Crypto's +0.29% is compile work, not code: the same shell with
`--jit-no-consts` runs 25,052.0M; under `--jit-dump` the two runs differ by +266.6M in the JIT
compiler (168 compiles against 158; Crypto's compile count varies between 156 and 166 run to run
on any shell, `../5a0/README.md`) and +13.6M (0.07%) in optimized code. Crypto has 79 codes with a
dependency and none invalidated.

## Functions on each backend, and dependencies

`--jit-stats` of the x20 runs at `--jit-opt=20 --jit-threshold=20`:

| benchmark | optimized-register / optimized-slots | dependent codes | invalidated |
| --- | ---: | ---: | ---: |
| richards | 0 / 13 | 5 | 0 |
| deltablue | 5 / 102 | 0 | 0 |
| crypto | 1 / 166 | 79 | 0 |
| raytrace | 1 / 130 | 1 | 1 |
| earley-boyer | 1 / 33 | 0 | 0 |
| regexp | 0 / 8 | 0 | 0 |
| splay | 0 / 44 | 0 | 0 |
| navier-stokes | 0 / 3 | 0 | 0 |

The refusals are those of the branch head (Crypto, RayTrace and Splay 1 each, the same on
`14e650d`; EarleyBoyer 29, RegExp 13, NavierStokes 8 as before).

## Interpreter budget

`SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions` on a quiet host (measure lock
and both build slots held), one-unit release engines from `~/bin`: the reference, the branch
head before this increment (`0b58d6a`, with R0) and this increment merged (`d471964`).

| benchmark | de946cf | branch head 0b58d6a | MCD d471964 | MCD / de946cf | MCD / head |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 515,947,424 | 514,987,223 | 514,988,435 | -0.19% | +0.000% |
| deltablue | 730,285,624 | 707,915,552 | 707,916,748 | -3.06% | +0.000% |
| crypto | 3,160,891,788 | 3,165,049,671 | 3,164,781,751 | +0.12% | -0.008% |
| raytrace | 1,051,012,872 | 1,048,022,890 | 1,048,023,935 | -0.28% | +0.000% |
| earley-boyer | 1,072,571,159 | 1,075,955,995 | 1,075,958,202 | +0.32% | +0.000% |
| regexp | 1,165,541,370 | 1,167,658,829 | 1,167,660,087 | +0.18% | +0.000% |
| splay | 1,080,417,246 | 1,084,402,696 | 1,084,403,534 | +0.37% | +0.000% |
| navier-stokes | 1,138,502,103 | 1,140,544,601 | 1,140,545,782 | +0.18% | +0.000% |

The binding write path costs the interpreter nothing measurable: the fast paths' byte test is the
one they made for a constant, and the slow paths are the slow paths. The margin stays Splay's
0.13%.

## Decisions, and why

1. **The test after a call is an SSA guard, not part of the call templates.** `ssa_consts`
   places `check.deps` after every call and step, at the next instruction with an exit, using a
   copy of that exit. Both backends lower it alike; it needs no exit after the call, which the
   slot backend cannot give (its calls' exits are their throw exits); 5b's templates need nothing
   for it, and `x64_safepoints.silk` did not change. The plan allows "or an equivalent". Its cost
   is above: zero where a call's block has an instruction with an exit after it, a test at the
   join where it does not.
2. **Tests at the entries.** Code is unlinked when it is invalidated, but an entry that still
   reaches it (a pointer to it held somewhere) must not run it: two instructions at the call and
   construct entries send it to the baseline code with every register as it came.
3. **Only owned cells of exact inline targets are offered.** One code serves every closure of a
   function, so only an exact target names one cell; get.var reads only global bindings; and the
   cells belong to closures the runtime keeps, so a watched cell lives as long as the runtime
   (nothing has to happen when one dies).
4. **Only Ints.** A folded object would be a pointer held without a count after the binding
   changed; a string would need pins. Richards' constants are all Ints.
5. **A binding is watched once.** `VARREF_WAS_WATCHED` stays when a write ends the watch, so code
   that keeps writing a binding is not compiled against it again (no invalidation loop). Several
   codes share one watch.
6. **No interpreter instruction for the watch.** `VarRef.isConst` became a flags byte, and the
   fast paths test `CONST | WATCHED` in the byte test they made for `isConst`. The writes that can
   reach a watched cell are enumerated and go through `js_var_refs.store`; `replace` stays for
   frame and closure cells, so `put_var_ref` pays nothing either.
7. **`put.var` does not end a watch.** Its helper declines a watched binding (the code exits and
   the interpreter stores through `store`), so it is not one of the instructions a test follows.
8. **4,096 validity bytes, never reused.** A byte cannot be reused while a frame of its code may
   still run. With 16,384 the BaselineEnv grew enough that `baseline_tests`, which copies the whole
   environment five times in one frame, ran its JavaScript out of native stack (one test failed
   with an uncaught exception); 4,096 passes. A runtime that uses all of them folds no more
   constants.
9. **`--jit-no-consts`** turns the offers off, so F1's effect is measurable on one shell.

## Struct ledger

`CompiledTable.watchEnded` (`?*const u8`, 8 bytes), read only when a watched binding is written.
`VarRef.isConst` (bool) became `VarRef.flags` (u8, same place; VarRef is not a ledger struct but
its fast-path test is the interpreter's). `BaselineEnv` (the jit's) gains `invalidated`.

## Open items and handovers

- **5b (lane A):** a call whose block ends without an instruction with an exit leaves its test to
  the join (Richards' dispatch fallback, 0.62 an iteration). The call template's return path can
  carry the test once it has an exit after the call; `ssa_consts.placements` then skips calls the
  backend tests itself.
- **5a (lane A):** `equals` against a folded global (a `box.i32` operand) needs one tag test, not
  two: 1.89 an iteration in the register model.
- **F2 (lane B):** registers its holders through the same table and hook: `LINK_HOLDER` (a new
  kind), `shapes.noteShapeChange` calls `js_gc.watchEnded` when a holder's watch ends, and the
  holder test leaves `x64_opt`'s known reads.
