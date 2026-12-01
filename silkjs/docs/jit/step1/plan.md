# Step 1 execution plan, and the tracks that run beside it

30 November 2026, 16:55 (America/Sao_Paulo), for Julia. Repository `silk-lang/modules` at `ccb9416`.
Reads the plan (`silkjs/docs/jit/plan-2026-11-30.md`, sections 6 and 7), the frozen contract
(`designs-draft/00-runtime-abi-contract.md`, with the errata of `585751d` and `ccb9416`), the step
designs, the Step 0.5 memo (`step05/memo.md`) with its verification, and the pre-review stream plan
(`scratchpad/designs/00-integration.md`, here "the integration notes"). The plan's gates win over the
step designs; the contract wins over the designs and over the integration notes. Paths are relative to
`silkjs/modules/` unless they start with `silkjs/` or `/`.

The open items of section 1 have working answers in [`defaults.md`](defaults.md). Julia can overturn any of them; each one names what would have to change.

## 0. The order of work

Step 1 runs as two lanes, each one agent in its own git worktree. Lane A carries the critical path:
retire the compiled-entry tier (increment 0), the link table (1L), the backend core (3), the Richards
op set (5a, 5b), the object and call families of increment 6, the deletion of the old path (7) and the
gate. Lane B carries uncounted SSA (2), engine held mode (1E), the front-end items the guard study
says the Richards gate needs (F4 and F5, then code dependencies with F1, F3 and F2), the `am3` op set
(4), the number families of increment 6, and the four `am3` analyses if Julia keeps the `am3` line
(4x). The two lanes meet at fixed merge points; increment 0 and increment 7 each run with no other
Step 1 increment open. Step 5's matcher compiler (R0 to R5b) and the Step 0.5 follow-ups fill lane
gaps or run as a third, lower-priority lane that never holds a build slot during a measurement
session; Step 5's R6 to R9 wait for Step 1 (and later steps). Step 6 Part A can start its measurement
increment now and its file increment after increment 0, but its profile increment waits for Step 1's
front-end items and is best done after the gate. Steps 2 to 4 start only if Julia funds them after the
Step 1 gate.

Rough size, two lanes: 7 to 10 weeks to the gate, against the plan's 4 to 6. The difference is the
F items and the `am3` analyses the memo added (memo, "For Julia" 2). These are estimates from the
designs' scope, not measurements.

## 1. Given, and what waits on Julia

Taken as given: the memo's decisions (16-byte values through Steps 1 to 3; free-list runs for Step 3;
the reference numbers), the absolute Richards line of 650M optimized instructions (1,511M on the port
today), and the guard study's verdict that Step 1's backend alone predicts 876M (stop zone) and needs
F1 to F6 to reach 638M (`step05/guards/README.md`, section 6).

Open decisions from the memo, and the first Step 1 increment each one blocks:

| Memo item | Decision | First thing it blocks | Until answered |
| --- | --- | --- | --- |
| 1 | Interpreter budget reference: `ece792f` or `de946cf` | M1E (held mode is the first engine change that can add instructions) | Build both reference engines now (follow-up U2); report both numbers at M0. M0 itself removes interpreter work and does not wait |
| 2 | Step 1 scope: take F1 to F6 and the four `am3` analyses and re-size, or restate the `am3` line (about 86, 2.2x the reference) | Increment 4x only | F1 to F6 are scheduled under either answer: without them the Richards gate predicts the stop zone. Only 4x waits |
| 3 | OSR rules and the scope-cell audit move with OSR to Step 2 | Nothing in Step 1 | `ssa_loops.silk` is kept in increment 0 either way |
| 4 | Exit order: a slot for a native frame's identity fill; (d) widened for OSR frames | Nothing in Step 1 | Increment 3 writes `jitFrameExit` in the contract's order (2.2.3), with steps (a) and (b) empty, so a later phase is one insertion |
| 5 | `FRAME_UNLINK_ON_LEAVE` encoding; stack-map offsets rbp-relative or relative to the safepoint block | Increment 3 (map record format and `jitHeld`) | The encoding is Step 2/4 business. The offset base is needed before increment 3 starts (week 2 to 3) |
| 6 | Test script ranges | Nothing in Step 1 | Step 1 uses `t50` to `t59` (contract 7) either way |
| 7 | Which V8 binds where node 22 and node 24 disagree | The gate report | For Richards the two give 64.9 and 65.9 ms; the memo's proposal (the lower V8 time) binds node 24 |
| 8 | Owners for G2 (`polyFields` miss path), G3 (other benchmarks slower), G8 (`embed-smoke`), the cell layout | 5a (G2), the gate (G3, G8) | Proposed placements below take effect only with Julia's yes |
| 9 | Executing the downloaded d8 | The gate's binding column | node 24 stands in, as in the memo |

## 2. Worktrees, builds, locks, checks

Kept from the integration notes (section 5), with two changes: the stream list is new, and the
measurement session also stops the independent lane.

- **Worktrees.** One per stream: `git -C /home/user/modules worktree add /home/user/wt/<stream> -b
  wt/<stream> claude/brave-ritchie-m3fw3h`. `wt/*` branches stay local; only
  `claude/brave-ritchie-m3fw3h` is pushed. Each worktree builds into its own `build/`.
  `/home/user/modules` never builds (it fast-forwards and pushes; its existing release shell from
  `ece792f` stays the "before" binary).
- **Builds.** Two slots, `flock` on `/home/user/.silk-build-slot-0` and `-1`. Every `silk build`,
  `silk task release`, `silk test`, `silk check` and every valgrind run takes a slot. Never two builds
  in one worktree. At setup, run two dev shell builds at once in two worktrees and compare with a
  single build's output, to prove `~/.silk` holds no shared writable cache; if it does, one global
  slot until a per-build cache is found.
- **Measurement.** Timing takes `flock -x /home/user/.jit-measure.lock`, waits until both build
  slots are free and no valgrind runs, then holds both slots. The measured shell is copied to
  `~/bin/sjs-<stream>-<sha>` first. Pinned with `taskset -c 1`.
- **Merging.** In the stream worktree: `git merge --no-edit claude/brave-ritchie-m3fw3h`, build, run
  the merge point's check; then under `flock /home/user/.jit-merge.lock`, fast-forward
  `/home/user/modules` to `wt/<stream>` and push. The other lane merges the branch at its next
  increment boundary, never during a build. Commits end with the two trailer lines and name no model
  elsewhere.
- **Check levels.**
  - *Light:* `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke`; `silk test --timeout
    900` in `jit`; `baseline_scripts.py` on the worktree's release shell; differential, 500 programs,
    every configuration that exists at that point.
  - *Full:* light, plus differential `--count 1500 --timeout 60` over every configuration that exists,
    500 programs of each flavour the increment names (`--flavors`, added in increment 0),
    `scripts/check.py --skip-bench` when engine files changed, memcheck of the increment's new scripts
    on a dev shell at `--jit-opt=2 --jit-threshold=1`, the eight `x20-<bench>.js` printing `done` at
    `--jit-opt=20 --jit-threshold=20`, and the interpreter budget when an engine path changed.
  - *Budget:* `cd silkjs/modules/engine && SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py
    --instructions ~/bin/engine-<ref> ~/bin/engine-<sha7>`, the worktree's one-unit release engine
    copied first to `~/bin/engine-<sha7>` so it runs from the references' directory with a name
    of their length; cumulative, every benchmark within 0.5%. The path matters: from M0 on,
    RegExp's count moves by up to 0.7% with the path the engine runs from (verification of M0,
    `results/0/README.md`), while the reference engines do not move. Every engine merge also
    appends a row to a struct ledger (new fields in `CompiledTable`, `RuntimeState`,
    `BaselineFrame`, `FunctionBytecode`; contract 7) in the Step 1 results folder.
- **Differential configurations Step 1 adds** (in `engine/scripts/differential.py`, increment 3):
  - `opt-stress`: `{jit} --jit-opt=2 --jit-threshold=1 --jit-opt-stress=3 --jit-stats={stats} {file}`
    (step 1 design 9).
  - `opt-reconcile` (name proposed here): `{jit} --jit-opt=2 --jit-threshold=1
    --jit-reconcile-every-safepoint --jit-stats={stats} {file}` (contract 7). Before increment 5b the
    only safepoint is the poll's slow path, so this configuration starts to mean something at 5b.

## 3. Step 1 increments

The numbers follow the step 1 design (section 11) so its text stays the reference; letters mark the
pieces this plan adds or splits. The order of the table is the order of landing.

| # | What | Lane | Needs merged | Merge | Runs alongside |
| --- | --- | --- | --- | --- | --- |
| 0 | Retire the compiled-entry tier; G1; `--flavors` | A | nothing | M0 | 2 |
| 2 | Uncounted SSA with `Ref` and `OptRef`, `ssa_repr` | B | nothing (M0 and M2 in either order) | M2 | 0 |
| 3a | `x64_frame.silk` extracted (pure move) | A | M0 | M3a | 1E |
| 1E | Engine held mode, destroy-path and uniqueness audit, `BaselineFrame.site`/`link` | B | M0 | M1E | 3a, 1L |
| 1L | `link.silk`, `LinkTable`, `RelocationKind.Value32` | A | M0 | M1L | 1E |
| 3 | Backend core on the integer subset, safepoints, exits, stress modes | A | M1E, M1L, M2, M3a; memo item 5 | M3 | F45 |
| F45 | F4 site shapes for inlined method reads, F5 callee tests folded (G2 if assigned to the front end) | B | M0 | MF45 | 3 |
| 4 | The `am3` op set | B | M3, M5a.0 | M4 | 5a, 5b |
| 5a | The Richards op set without calls, F6 (G2 if assigned) | A | M3 | M5a.0, M5a | 4 |
| CD | Code dependencies (design note, then the mechanism) and F1 constant globals | B | M3 | MCD | 5a, 5b |
| 5b | Calls as hard safepoints, maps, pins, adoption, steps; first Richards reading | A | M5a | M5b | CD, F3 |
| F3 | Exotic flag implied by the shape | B | M5a | MF3 | 5b |
| F2 | Prototype watches as code dependencies | B | M5a, MCD | MF2 | 6R |
| 6N | Number, typed-array and conversion families | B | M4, M5b | M6N | 6R |
| 6R | Object, call, scope, `new`, string families; push and pop ported as they are | A | M5b | M6R | 6N, F2 |
| 4x | Range and truncation, load CSE, bounds and elements-pointer hoisting, store old-tag fold (only if memo item 2 keeps the `am3` line) | B | M4, a design note | M4x | 6R |
| 7 | Delete the old path; translator emits the uncounted form; gate | A | M6N, M6R, MF2, MF3, M4x if taken | M7 | nothing in Step 1 |

Serial points: increment 0 runs first and alone on engine-wide deletions (only 2, which touches no
file 0 touches, runs beside it); 3 waits for 1E, 1L and 2; 5a then 5b are one stream in order;
7 runs with no other Step 1 increment open. Everything else pairs as the last column says. At most
two worktrees build at once; a third worktree (Step 5, follow-ups) waits for a free slot.

### Increment 0: retire the compiled-entry tier (lane A, merge M0)

- **Owns.** jit: `x64_lower.silk` (`lowerFunction`, `lowerWithSites`, `lowerInlining`, `lowerOsr`
  deleted), `x64_backend.silk` (`lower` and `lowerIn(on = false)` deleted; its reads of
  `DIRECT_OBJECT_CLASS` and `DIRECT_CLOSURE_*` moved onto the `BaselineLayout` fields they duplicate),
  `jit_runtime.silk` (`compileHeader` :1322 and the compiled-entry OSR paths), `ssa_translate.silk`
  (`translateOsr` :2982 out; `loopHeaders` :3378, `loopRegion` :3324, `osrMarkers` :572 moved to new
  `jit/src/ssa_loops.silk`), `ssa_liveness.savedAcross`, `jitExitState`, `jit_engine_tests.silk`
  (`AotCase` and `compiledCodeLoadsIntoAnotherRuntime`, :598 to :677, deleted; behaviour tests move to
  `--jit-opt`), `jit_exception_tests.silk`, `jit_helpers` (`CompiledEnv` kept, doc comment rewritten:
  every helper optimized code calls stays a `CompiledEnv` index, D4), shell flags (`--jit` means
  `--jit-baseline`; `--jit-calls`, `--jit-stress` and the tier's flags go). Engine:
  `js_compiled_osr.silk`, `CompiledTable.entries` to `handedOff` (`js_core_types.silk:2701-2715`),
  `CompiledEntry` call blocks, the activation stack, `fastCall`, `runActivations`, the OSR tables,
  `js_compiled.silk` `DIRECT_*` (:93-143) and `js_vm.directLayoutHolds` (:7680), so no hand-written
  offset into `RuntimeState` survives (G1, contract 7). Scripts: `engine/scripts/differential.py`
  loses `jit`, `jit-stress`, `jit-calls`, `jit-eager`, `jit-calls-eager`, `jit-calls-stress`,
  `jit-inline-stress`, `jit-no-hoist`, `jit-no-borrow`, `jit-no-unboxed` and gains `--flavors
  NAME[,NAME]` (G9, first half; the phase-list form belongs to Step 6 Part A). Docs:
  `docs/jit/compiled-entry.md` opens with where the tier went and where its loop analysis lives.
- **Builds.** Nothing new. The `--jit-no-borrow`/`--jit-no-unboxed` flags stay until increment 7
  (they still select optimizer passes).
- **Check.** Full. `silk test` in `jit` reports fewer than 94 tests; the new count is recorded.
  Differential `plain,baseline,opt,opt-eager`. Budget: reported against both reference engines,
  expected equal or lower. Start-of-step record, saved under the Step 1 results folder as `m0/`:
  Richards optimized instructions by callgrind (expected 1,511M within 0.1%), `am3` instructions per
  inner iteration (290.4), the eight `x20` optimizer CPU times over 15 interleaved rounds (G3's
  reference), `jit: cost` totals on Richards and DeltaBlue (the compile-cost reference).
- **Merge.** M0. No change that adds a field to `RuntimeState` or `CompiledTable` merges before it
  (G1): this holds for 1E, Step 5's R1 and Step 6 Part A.

### Increment 2: uncounted SSA (lane B, merge M2)

- **Owns.** `ssa.silk` (`Type.Ref`, `Type.OptRef`, `Own.Held`, `SlotMode.Ref`/`OptRef`/`Value`, ops
  `to.ref`, `to.optref`, `nonnull.ref`, `is.null`, `box.ref`, `box.optref`, `check.array`,
  `Function.uncounted`, the printer), new `ssa_uncount.silk` (transition only), new
  `ssa_simplify.silk` (the half of `ssa_ownership.silk` that is not about counts), `ssa_opt_hoist.silk`
  (`to.ref` and `check.array` candidates), new `ssa_repr.silk` (design 5.4: narrowing to `ref` and
  `optref`, edge unboxing, dead locals from `silkjs/docs/jit/patches/dead-locals.patch`, array checks,
  box placement), `ssa_verify.silk` (uncounted rules), `ssa_opt.silk` (`pipelineUncounted`),
  `ssa_tests.silk` (uncounted goldens). Not `ssa_translate.silk` (that waits for increment 7).
- **Builds.** The form the backend will take. The step 1 design names `OptRef`'s ops (section 4) but
  not the rule that narrows a value to `optref`; the increment writes that rule into the design first
  (a value whose uses are null tests, object uses dominated by `nonnull.ref`, stores and exits:
  Richards' `link`, `queue`, `v1`, `v2`, `currentTcb`).
- **Check.** Light. Goldens: the sum loop; `am3` (`i`, `j`, `c` as `i32` parameters, one
  `check.array` per array in the preheader, no `l`/`h`/`m` parameters, no count instruction); an
  object pass-through; field reads after a shape test; a field read live across a call (stays
  `value`); an inlined call; a Richards-style queue walk (`optref`). Verifier rejections: a
  `release` in the uncounted form, a `value` where a `ref` is due, a `Move` slot. The `jit: repr`
  dump line.
- **Merge.** M2, before or after M0 (no file in common; the second to land merges by hand).

### Increment 3a: frame extraction (lane A, merge M3a)

`x64_frame.silk` out of `x64_backend.silk` (`FramePlan`, symbols, prologue and construct entry,
`frameTails`, return and leave tails, the poll's engine call, `ownFrame`/`frameInto`, inline frames),
no behaviour change, its own commit. Check: light. Merged at once so the old backend's file stops
moving under the other streams.

### Increment 1E: engine held mode (lane B, merge M1E)

- **Owns.** `engine/src/js_gc.silk` (`enterHeldMode`, the `enqueueZero` room test against the new
  field, `reconcile` with its `phase == None` assert and debug `reconciling` flag, `holdCell`,
  `displaced`, `drainPending`, the hold in `collectCells`; `drainZeroFrom` and `drainDeferred` keep
  `require(count == 0)` outside held mode), `js_gc_tests.silk`, `js_core_types.silk`
  (`CompiledTable.safepoints`, `heldScan`; `RuntimeState.zeroStackRoom`, `heldCells`,
  `deferredReleases`), `js_baseline.silk` (`BaselineFrame.site` and `link` as new fields before
  `state`, which stays last, at :179; `BaselineLayout.safepoints`, `site`, `link`; baseline frames
  never write the two words), the poll service's reconcile in `js_vm.silk`. The contract 2.2 audit:
  the immediate Object frees (`releaseLastObject` :823, `releaseLeafCandidate` to `destroyLeaf`
  :3573/:3512, `releaseOwnClosure` to `parkClosure` :1886/:1976, `dropFrameClosures` :4243) queue in
  held mode; the seven uniqueness guards (`table.safepoints == 0`) in `js_for_in.silk:343, 361, 584`,
  `js_scopes.silk:302`, `js_gc.silk:4284` and :3573, `js_regexp_intrinsics_exec.refillResult`;
  `releaseDraining`/`releaseDrainingCold` sound because held drains start with `reconcile`; the
  written proof of the Shape exemption (nine reads, `addKeyedProperty` included); one line per
  count-zero assumption (`js_async_functions.silk:71`, `js_heap_snapshot.silk:265, 530`,
  `js_gc.silk:5018`). jit: `enterHeldMode` at runtime setup when the optimizer is on; `jit_helpers`
  `DISPLACED`.
- **Check.** Full with engine flavour runs. The engine tests of design 9 (a held cell at count 0
  survives a drain and dies at the next reconcile; a revived cell leaves the queue; a held cycle
  member survives `collectCells`; deferred strings released at `drainPending`; held mode off behaves
  as before). Differential `opt,opt-eager` unchanged in behaviour. Budget within 0.5% on every
  benchmark (the costs are the field compare in `enqueueZero`, read in the generated code, and the
  seven guards). The audit tables go in the commit message and the results folder. The struct ledger
  starts here.
- **Merge.** M1E, after M0.

### Increment 1L: the link table (lane A, merge M1L)

`jit/src/link.silk` (`LinkSymbol`, the `LINK_*` kinds, `LinkTable`, `link.place`),
`asm_x64.RelocationKind.Value32` with fixtures. A symbol's binding is the value the compile saw (no
entities until Step 6). The old backend keeps `jit_runtime.publish` until increment 7. It lands in
the increment-1 window, before any `x64_opt` byte exists, which is what the contract's "from
Increment 1" requires: `x64_opt` never has an emit form that takes a raw version, atom or address.
Check: light; `encodings.py --check`; link tests (placing a table writes what the raw immediates
were). Merge M1L, after M0.

### Increment 3: backend core on the integer subset (lane A, merge M3)

- **Owns.** New `x64_ra.silk` and tests, `x64_moves.silk` and tests (simulated machine),
  `x64_safepoints.silk` (exactly two call forms, `callOut` that links and names the map and
  `callLeaf` for the `Leaf` enum, D5; pins; map records with `MAP_REF`, `MAP_VALUE`, `MAP_OPTREF`;
  `jitHeld`), `x64_callsites.silk` (the call-site record in step 4's layout, D1: `site` holds the
  record's address, the record's `map` names the stack map; Step 1 fills `ret`, `pc`, `exit`, `map`,
  `flags`), `x64_opt.silk` (`lowerOptimized`, dispatch, `covers`, the `needs` table),
  `x64_opt_numbers.silk` (integer templates), `jit_exit_state.silk` (new kinds after 0 to 10, never
  reused; proposed: `ENTRY_REF_REGISTER` 11, `ENTRY_REF_FRAME` 12, `ENTRY_OPTREF_REGISTER` 13,
  `ENTRY_OPTREF_FRAME` 14, `ENTRY_VALUE_REGISTERS` 15, `ENTRY_TAGGED_PAYLOAD` 16; increment 3 added
  `ENTRY_ARGUMENT` 17, results/3; Step 3's kinds then start at 18), `x64_exits.silk` (16 GPR and 16 XMM words), `x64_frame_exit.silk` (new kinds; every
  cell written with its +1 before any `releaseDeferred`, contract 2.2.3), `x64_lower.silk`
  (per-function selection), `asm_x64.silk` (Step 1 instructions), shell flags `--jit-opt-stress=N`
  and `--jit-reconcile-every-safepoint`, `--jit-stats` `optimized-register`/`optimized-slots`,
  `Assignment.print` in `--jit-dump`, the two differential configurations of section 2.
- **Builds.** The frame of contract 1.1 from the first template: the safepoint block in
  `BaselineFrame`, home slots and inline areas below the cells, the outgoing area at `[rsp, rsp + O)`
  16-byte aligned. Templates for `arg`, `this`, `imm`, `const.i32`, `unbox.i32`, `box.i32`,
  `add`/`sub`/`mul.i32`, `cmp.i32`, bitwise ops, `not.bool`, `branch`, `jump`, `return`, `poll`.
  Tests that grep `x64_opt*.silk` for a call emitted outside `callOut`/`callLeaf`.
- **Check.** Full. Allocator property tests, parallel-move tests, golden allocation of the sum loop
  (no spill and no move on the back edge, maps empty but the poll's); integer-only scripts of `t1` to
  `t20` under `opt`, `opt-eager`, `opt-stress`, `opt-reconcile`; differential with the two new
  configurations; `optimized-register` nonzero on Crypto; first compile-cost reading against M0.
  First test of the register model's assumptions (memo, verification note): the integer kernels show
  no spill code in their loops.
- **Merge.** M3, after M1E, M1L, M2, M3a, with memo item 5 answered.

### Increment F45: F4 and F5 on the front end (lane B, merge MF45)

- **Owns.** `jit_runtime.silk` site-shape collection for inlined targets, `ssa_input.silk` (the
  `FunctionInput` part that carries them), `ssa_shapes.silk` (`FACT_KNOWN` folding of callee tests
  after a known read, F5).
- **Builds.** A method read in an inlined body with no recorded shapes (today `cachedFieldSlot`,
  about 41 instructions) gets its receiver's shapes from feedback and becomes a tag and shape test;
  the callee test after it folds. Both backends lower the result, so this is measurable before the
  register backend exists.
- **Check.** Light plus goldens; differential `method,protos,calls` flavours 500. On today's backend
  with the guard tools (`step05/guards/tools/opclass.py` on a callgrind of `x20-richards.js`, `--iters
  3830889`): cache-probe compares (1.36 per iteration) and callee tests (1.65) go to about 0, against
  a predicted saving of 16.4 instructions per iteration (F4 12.7, F5 3.7). The memo's trigger (F1 to
  F5 saving under 35 of their predicted 47) is first read when F1 and F3 have merged too; a shortfall
  here already says which item to look at.
- **G2, if Julia assigns it to Step 1:** the `polyFields` probe belongs to the cached-site miss path
  of 5a's templates (backend), and the widening of a missed site belongs here (front end); its check
  is `jitGetField` under 100M instructions on DeltaBlue (today 1,038M), from `callers.py`.
- **Merge.** MF45, after M0, any time before 7.

### Increment 4: the `am3` op set (lane B, merge M4)

- **Owns.** `x64_opt_numbers.silk` (f64 arithmetic ported from `x64_backend_float.silk`, which already
  works on places), new `x64_opt_elements.silk` (`check.array`, `get.elem`/`put.elem` with
  `ELEM_ARRAY`, the counted store and the `DISPLACED` leaf call), `--jit-stats` `displaced` counter.
  The `to.ref`, `check.tag` and proven/keyed `get.field` templates are lane A's (`x64_opt_objects.silk`)
  and land first as M5a.0 so both lanes use one version.
- **Check.** Full. Golden SSA and allocation of `am3` (no spill in the loop); Crypto and NavierStokes
  print `done`; flavours `elements,intloop,numloop`; `am3` instructions per inner iteration by callgrind
  (the guard study expects about 86 here; 48.0 needs 4x).
- **Merge.** M4, after M3 and M5a.0.

### Increment 5a: the Richards op set without calls (lane A, merges M5a.0 and M5a)

- **Owns.** New `x64_opt_objects.silk`: `to.ref`, `check.tag`, `check.shape`, `get.field` and
  `put.field` in all site forms (keyed, cached pairs, known reads, in-place adds), `tag.is`, `get.var`
  (owned cells, globals, the helper as a `callOut`), `equals` (helper on the slow path, a soft
  safepoint), `atom.value`, `box.bool`, `unbox.bool`, `check.callee` (no code when it carries
  `FACT_KNOWN`, as in `x64_backend` since F45: the known read before it proved the callee),
  `is.callee`, `inline.frame` and the shape dispatch (`knownArms`, `armEntry`). F6: a tag test of a value a field or element read
  just produced compares the tag in memory, fused into the read (8.6 per iteration predicted). G2's
  `polyFields` probe if assigned.
- **Check.** Full. Scripts `t30` to `t42` under the four optimizer configurations; flavours
  `fields,method,protos,globals`.
- **Merge.** M5a.0 (the first commit: `to.ref`, `check.tag`, proven and keyed `get.field`), then M5a.

### Increment CD: code dependencies and F1 (lane B, merge MCD)

- **Design first.** No design covers F1 and F2's mechanism. A short note, added to the step 1 design,
  settles: how compiled code registers a dependency on a global binding or a prototype watch (a
  `LINK_*` kind so Step 6 can relink it); what invalidates it; how running code stops relying on it.
  The memo says "lazy deopt at the next entry or poll"; that alone is not enough, because a call made
  between two polls can write the binding or unwatch the prototype and the caller's code after the
  call would use the stale constant. The note must add a validity test on the return of every hard
  safepoint in a function that has dependencies (two instructions, none on Richards' hot loop, which
  has no call) or an equivalent.
- **Owns.** `jit_runtime.silk` (dependency table and invalidation), `x64_safepoints.silk` (the
  post-call validity test, shared with lane A: lands after M5b or is merged by hand), the engine's
  global binding write path and its watch bit, a new SSA pass for F1 (`ssa_consts.silk`, kept out of
  `ssa_translate.silk` so increment 7's translator rewrite does not collide).
- **Builds.** F1: a `get.var` of a top-level binding that no code writes after compilation becomes a
  constant under a binding dependency; its `unbox.i32` and one tag test of `equals` against it go
  (15.5 per iteration predicted).
- **Check.** Full with engine changes; differential `globals,writes,closures` flavours plus a new
  script in `t50` to `t59` where a callee rewrites a constant global the caller has folded; budget
  (the binding write path is an interpreter path).
- **Merge.** MCD, after M3.

### Increment 5b: calls (lane A, merge M5b)

- **Owns.** New `x64_opt_calls.silk`: `call.arg` and `call` as hard safepoints (maps, pins of
  string-family values, adoption through `jitDisplaced`, outgoing cells at `[rsp]` named in the map,
  the order of D21), calls in inlined bodies (`callInBody`, `bodyRecords`), steps (`stepOnFrame`,
  `HOW_STEP` lends, `HOW_STEPPED` gives back), `call.result`, exits leaving inlined bodies from
  registers. Scripts `t50` to `t59` (design 9's list: a field held across a call that overwrites it
  with its last count, in object, string and BigInt forms; a held object whose cycle is collected
  during a call; a value displaced by the frame's own store and used after; a string displaced in a
  loop with no call; adopted results dropped and stored; exits at every guard with each
  representation live; deep recursion suspended at many safepoints; `WeakRef` and
  `FinalizationRegistry` with held targets; the CD script).
- **Check.** Full: all scripts; memcheck of `t50` to `t59`; differential 1,500 over
  `plain,baseline,opt,opt-eager,opt-stress,opt-reconcile`, flavours `aliases,hoists` (the plan's test
  of deferred counting) and `calls,closures,throws,catches,tries`; the eight `done`.
- **First reading** (instructions only, no lock needed): Richards optimized instructions with
  callgrind on the 1b shell and on a 1a build (section 5.3), against the guard study's predictions
  for what has merged by then (1b on today's SSA 876M, 841M to 912M; 1a 1,010M to 1,111M; minus 201M
  for F1 to F5 and 37M for F6 as each lands). This is the first test of the register model on real
  code. Rule proposed here: if 1b, less the predicted savings of the F items not merged yet, is above
  800M, lane work that builds on the backend (6N, 6R, 7) pauses and the numbers go to Julia before
  the old path is deleted.
- **Merge.** M5b, after M5a.

### Increment F3 (lane B, merge MF3)

The exotic-flag test in `knownArms` goes (6.7 per iteration predicted): either a proof, asserted in
the engine's shape creation (`js_shapes.silk`), that an exotic object never shares a shape with an
ordinary one, or an explicit guard op that common values removes per object. Owns that engine
assertion or the SSA op, and the `knownArms` line in `x64_opt_objects.silk` (lane A's file: a small
hand merge). Check: full; budget if the engine assertion is on a hot path. Merge after M5a.

### Increment F2 (lane B, merge MF2)

The `movabs; test [holder + roles], watched; je` per watched prototype goes from `x64_opt`'s
`knownShapes` successor; the holder becomes a code dependency (CD) relinkable through a `LINK_*`
kind; unwatching invalidates (8.5 per iteration predicted). The old backend keeps its test: functions
still on it lose nothing, and no work goes into code increment 7 deletes. Check: full; differential
`protos,method` plus a script that unwatches a prototype from a callee. Merge after M5a and MCD.

### Increment 6: the rest of the ops (6N lane B, 6R lane A; merges M6N, M6R)

- **6N owns** typed arrays (`GetElemF64`, `PutElemF64`, typed element paths), `shr`, `mod` (blocks
  rax and rdx), `neg`, `imul`, `toint32`, `int.f64`, `floor`/`sqrt`/`abs`/`neg.f64`, in
  `x64_opt_numbers.silk` and `x64_opt_elements.silk`.
- **6R owns** `get.key`, `get.length` (strings), `get.scope`/`put.scope`, `put.var`, `truthy`,
  `typeof`, `instanceof`, construct entry and `new`, generic call steps, concatenation, array push and
  pop ported as they are (`NATIVE_PUSH`/`NATIVE_POP`; Step 5's R6 replaces them, D10), in
  `x64_opt_objects.silk` and `x64_opt_calls.silk`.
- **Check.** Full for each; together: `optimized-slots 0` on the eight (`--jit-stats`), all scripts,
  flavours `typed,conversions,intops,literals,tdz`. At M6 (both merged): the G3 reading if adopted
  (each benchmark's optimizer CPU against M0's, 15 interleaved rounds), and the 1a side build is made
  from this tree (section 5.3).

### Increment 4x: the `am3` analyses (lane B, merge M4x; only if memo item 2 keeps the line)

Range and truncation analysis for the multiplies, load CSE, bounds-check hoisting over counted loops,
elements-pointer hoisting, and folding the store's old-tag test into the read's tag test (what clang
does for `KINDCHK=1`). No design exists; a note comes first. Owns the new SSA passes it names and
their place in `pipelineUncounted`, plus the element templates' hoisted forms. Check: full; flavours
`intloop,numloop,elements,intops,conversions`; `am3` at 48.0 or less. Merge after M4, before 7.
If Julia restates the `am3` line instead, 4x is dropped and the restated line is used at the gate.

### Increment 7: delete the old path (lane A, merge M7, then the gate)

- **Deletes** what design 11.7 lists: `x64_backend.silk` (what `x64_frame.silk` did not take),
  `x64_regalloc.silk` and its tests, the slot parts of `x64_backend_tests.silk` and
  `x64_backend_number_tests.silk` (rewritten against `lowerOptimized`); `ssa_opt_borrow.silk`,
  `ssa_opt_unboxed.silk`, `ssa_ownership.silk`, `ssa_uncount.silk`, the counted passes with
  `PASS_BORROW`, `PASS_UNBOXED` and their flags; in `ssa.silk` `Op.Retain`, `Op.Release`,
  `Own.Owned`, `Own.Borrowed`, `RootKind`, `SlotMode.Move`/`Dup`, `Slot.root`, `Exit.drops`,
  `Function.uncounted`, the conservative `put.field` flag; the verifier's ownership rules and tests;
  `ENTRY_VALUE`, `ENTRY_RELEASE`, the five-register dump, `stepLeft`; `covers`, the selection,
  `optimized-slots`; `jit_runtime.publish` and the positional symbol lists (the remaining compiles
  place through `link.place`, D14).
- **Builds.** The translator emits the uncounted form directly. Docs: `docs/jit/optimizer.md` and
  `docs/jit/ssa.md` rewritten; new `docs/jit/register-backend.md` (design sections 3, 5, 6 as built,
  with the held-mode audit and the CD note).
- **Check.** Every check of design 9, full level, plus `embed-smoke` built and run once (G8, if
  adopted). Then the gate session (section 5). Merge M7 carries the results folder.

## 4. Lanes in time

Weeks are estimates (section 0). A lane that waits takes the first open item of its filler list.

```
Week  Lane A                                  Lane B                                   Merges
1     0 retire the tier                       2 uncounted SSA                          M2
2     0, then 3a                              2, then 1E (after M0)                    M0, M3a
3     1L, then 3 (from hand-built SSA)        1E                                       M1L, M1E
4     3                                       F45 (front end, old backend)             M3, MF45
5     5a (M5a.0 first)                        4 am3 op set                             M5a.0, M5a, M4
6     5b, first reading, 1a side build        CD note, then CD and F1                  M5b
7     6R                                      F3, F2                                   MCD, MF3, MF2
8     6R, then M6 readings                    6N, then 4x if taken                     M6R, M6N
9-10  7, gate session                         4x; independent tracks                   M4x, M7
```

Fillers, in order. Lane B: Step 5 R0, follow-ups U2 to U4, Step 5 R1 (after M1E), R2 (after M1L).
Lane A: Step 5 R3 onward, follow-up U6. Neither lane starts a filler that would hold it past the
merge it waits for by more than a day; fillers stop at increment boundaries.

## 5. The Step 1 gate

### 5.1 As the plan states it (section 6, Step 1 row)

Measure **(1a)** `x64_opt` with `ssa_uncount` off (temporary retain/release templates active)
separately from **(1b)** `ssa_uncount` on, stack maps and the `rc == 1` uniqueness guard (temporary
templates deleted before merge).

- **Pass:** Richards optimized instructions 650M or less (from 1,445M) and steady state 1.85x V8 or
  less; `am3` instructions per iteration 1.25x `kernels.c KINDCHK=1` or less; differential (`opt`,
  `opt-eager`, `opt-stress`, forced reconcile at every safepoint) and memcheck pass; interpreter
  instructions within 0.5%.
- **Gray zone** (650M to 800M, or 1.85x to 2.25x V8): one week of bounded diagnosis (guard
  elimination against spills against `jitDisplaced`), then fix, rescope or stop.
- **Stop:** above 800M, or above 2.25x V8.

Measured after the port, on a quiet host, 15 or more paired rounds with the fail-fast runner, plus
callgrind or cachegrind counts.

### 5.2 The absolute numbers (memo, "The gates as absolute numbers")

| Gate | vs node 24 | vs node 22 | SilkJS today |
| --- | ---: | ---: | ---: |
| Richards optimized instructions, pass / stop | 650M / 800M | 650M / 800M | 1,511M |
| the same per schedule-loop iteration (function 9) | 152.0 / 187.0 | 152.0 / 187.0 | 353.4 |
| Richards steady state, pass 1.85x (stop 2.25x), ms | 64.9 (79.0) | 65.9 (80.1) | 136.5 |
| `am3` instructions per inner iteration (1.25 x 38.4) | 48.0 | 48.0 | 290.4 |

The V8 medians moved up to 11% between two sessions, so these rows hold to about 10%; the ratio
measured with V8 in the same session is what binds. The 650M line is absolute and did not move with
the port's +4.6%.

### 5.3 Two builds for 1a and 1b

1b is the tree as merged. 1a is a measurement commit on a local branch (`m/step1-1a`), never merged:
on top of M6 (the last tree that still has the counted pipeline and `ssa_uncount`), it lowers the
counted pipeline's SSA with `x64_opt`, skipping `ssa_uncount`, with temporary templates for
`retain`, `release` and the owned read, and the counted exit kinds. Engine held mode and the
uniqueness guards are present in both (they cost the engine, not optimized code); the 1a frames still
link, which adds the eight-instruction link sequence per call and nothing on Richards' hot loop. The
same commit rebased on M5b gives the first reading. Its shell is kept as `~/bin/sjs-step1-1a-<sha>`
so the gate session can run it beside 1b. Choosing this over developing the backend on counted SSA
first keeps held mode and uncounting, the riskiest correctness work, early, and keeps the temporary
templates off the branch, as the plan's "deleted before merge" asks.

### 5.4 The session

Preconditions: M7 merged in the gate worktree with its full check green, the memcheck runs clean,
`opt-reconcile` and `opt-stress` clean over 1,500 programs, budget within 0.5%.

1. **Instructions** (callgrind, a build slot, no lock): for 1b and 1a, from
   `modules/jit/prof/bench/fixed`: `valgrind --tool=callgrind --dump-instr=yes $S --jit-opt=20
   --jit-threshold=20 --jit-dump --jit-stats x20-richards.js`, then
   `2026-11-30-evidence/tools/breakdown.py` for the optimized-code total and
   `step05/guards/tools/opclass.py ... --iters 3830889` for the per-iteration split. `am3` the same
   way on `am3.js` (`model/kernels.js` up to `timeIt`, then `crypto(200); crypto(1000)`: 1,642,800
   inner iterations; follow-up U3 commits its generator).
2. **Steady state** (measurement lock): `make_warm.py modules/jit/prof/bench/fixed /tmp/warm` (check
   `w-richards.js` sha256 `fb0844d1`), then `step05/rebaseline/tools/steady.py --rounds 15 --cpu 1
   --warm /tmp/warm` with engines `step1-1b`, `step1-1a`, `node24-maglev`, `node22` (and d8 if memo
   item 9 allows). Steady state is the median of the last 10 of 20 chunks times 20; the ratio is
   SilkJS's median over V8's median of the same session.
3. **The plan's three tables** for the report: steady state against node 24 (d8) and node 22; cold
   whole-process CPU from `engines.py`, 15 fail-fast rounds; warm or cached (the V8 column with
   `NODE_COMPILE_CACHE` if follow-up U6 is done, SilkJS empty).
4. **Diagnosis numbers, reported whatever the outcome:** 1a against 1b; frame and spill moves as a
   share of optimized code (design 10: under 5%); checks per iteration by kind against the guard
   study's table, item by item for F1 to F6; `jitDisplaced` rate (contract 2.2: above 1% of
   instructions on any benchmark moves Step 4's returns to uncounted Object returns); compile cost
   against M0 (more than 30% slower is a finding to fix in Step 1); G3 and G8 if adopted.
5. **Commit** `silkjs/docs/jit/<date>-step1/` (JSON, command lines, README table) and update the
   plan's Step 1 row with the measured values.

### 5.5 What each outcome sets off

- **Pass** (every pass condition): the results merge with M7; the shell is kept as `~/bin/sjs-step1`;
  Julia decides whether to fund Step 2 (and with it the route to Steps 3 and 4). The independent
  tracks go on.
- **Gray zone** (Richards in 650M to 800M or 1.85x to 2.25x, neither in the stop zone): one week,
  in the memo's order. Spills first (`Assignment.print` of function 9, spill share from step 4 of
  5.4; fixes from design 12: spill placement at the first safepoint, slots pointers kept in registers
  across reads of one object, intervals with holes). Then guard elimination (which F item delivered
  less than predicted). Then `jitDisplaced`. At the end of the week: a fix and a new gate session,
  a rescope Julia agrees to, or stop. Nothing of Steps 2 to 4 starts during the week.
- **Stop** (above 800M or above 2.25x): the numbers, the 1a/1b split and the diagnosis go to Julia;
  no Step 2 to 4 work starts. The register backend stays on the branch unless she decides otherwise:
  it replaced the old path in increment 7 and passed every correctness check; what stops is further
  investment. The first-reading rule of 5b exists so that a stop-zone design is not the one that
  deletes the old path.
- **A non-Richards condition fails.** Correctness (differential, memcheck) and the budget are fixed
  before a gate session counts; the budget is checked at every engine merge, so it should not first
  appear here. The plan defines no gray zone for `am3`: a reading above 48.0 (or the restated line)
  is reported as not passed, with its op-class split, and Julia decides.

## 6. Tracks beside Step 1

None of these depends on Step 1's outcome. Each lists its files, where it meets Step 1's files, and
its merge points.

### 6.1 Step 5, the regexp compiler

| Increment | Owns | Meets Step 1 | Merge |
| --- | --- | --- | --- |
| R0 measurement | `engine/bench/kernels/regexp-*.js` (five kernels), `jit_kernels.py` entry, `jit/scripts/regexp_scripts.py`, `jit/scripts/regexp_corpus.py`, `jit/tests/regexp/`, a `code:regexp` category in the evidence `tools/breakdown.py` | `breakdown.py` is gate tooling: the category is additive | any time; kernel table taken under the lock |
| R1 engine matcher | `engine/src/regexp_native.silk`, `js_regexp_native.silk` and tests, `js_regexp_matcher.silk` (new), `js_regexp_intrinsics_exec.silk` (the three entry helpers become the `Matcher`), `CompiledTable.regexp`, `releaseAll` in `destroyRuntime` | adds a `CompiledTable` field: after M0 (G1). 1E guards `refillResult` in the same file: land after M1E so the audited site moves with its guard. Shares the cumulative budget, which is per benchmark: R1's expected RegExp drop does not pay for 1E's cost elsewhere | MR1, after M1E |
| R2 assembler | SSE2 instructions in `asm_x64.silk` and fixtures | 1L and 3 add to the same two files in other sections | MR2, after M1L; the second of R2 and 3 merges by hand |
| R3 narrow compiler | `regexp_x64.silk`, `regexp_x64_search.silk`, `regexp_x64_tables.silk`, `regexp_x64_tests.silk`, `jit_regexp.silk` (host), the slab sub-allocation in `code_memory.silk` (contract 6.2; Step 2's data areas reuse it later), one call in `jit_runtime.attach`, shell flags `--jit-regexp=N`, `--jit-regexp-check`, stats and dump, differential configurations `regexp`, `regexp-check`, `regexp-off` and flavour `regexps` | `jit_runtime.silk` and shell flags (0 and 3 edit them; append after M0), `differential.py` (append after M0) | MR3, after M0 and MR1, MR2 |
| R4 rest of narrow | regexp files only, with the contract's `ensure(5)` before `saveChecked` in `loop_split_*` and `ensure(2)` before every `call saveChecked` | none | MR4 |
| R5a, R5b wide | regexp files only | none | MR5a, MR5b |

Each ends with step 5's own check (type checks, `silk test` in `jit` and `engine`,
`baseline_scripts.py`, the regexp scripts, the corpus, differential 1,500 with step 5's configs) and
the budget at R1.

Wait for Step 1 and later: **R6** (direct calls) lowers `call.builtin` only in `x64_opt` and replaces
the `NATIVE_PUSH`/`NATIVE_POP` that 6R ports, and its declined path is Step 4's `call.direct`: after
M7 and Step 4's increment 4 (D10). Landing R6's baseline half earlier would leave `SERVICE_ARRAY`
and `SERVICE_DIRECT` side by side until the optimized half lands, which is the kind of temporary
duplication Julia's rules exclude. **R7** needs R6. **R8** needs Step 3 (and Step 1). **R9**, the gate,
needs Steps 1 to 4. So R0 to R5b speed up matching in every tier (matching is 28% of RegExp) but cannot
reach the RegExp gate alone.

### 6.2 Step 6 Part A, persisted profiles

Optional and not yet funded (plan, Step 6 row). What its design allows before or beside Step 1:

| Increment | Owns | Meets Step 1 | When |
| --- | --- | --- | --- |
| 1 measurement | `engines.py` phases, the `v8@warm` column with `NODE_COMPILE_CACHE`, cold and warm chunk runners | gate tooling, additive | now; its V8 half is follow-up U6 |
| 4 keys and the file | `jit/src/persist_key.silk`, `persist_file.silk` (header, sections, hashes), `--jit-cache`, `runtimeFinish` in `engine/src/cli_options.silk` and `qjs_launch.silk` | `jit_runtime` setup and shell flags (increment 0) | after M0, once funded |
| 5 binder and profiles | `binder.silk`, `engine/src/js_compiled_persist.silk`, `persist_write.silk`, `profile.silk`, `js_hotness.rearm`, `keepClosure` renamed `keepObject`, the differential phase-list form (G9's second half) and `opt-warm-profile`, `opt-warm-cross` | `jit_runtime.silk` (`jitTierUp`, `jitHotFunction`, `compileOptimized`), which 0, F45, CD and 7 all edit; `FunctionInput`, which F45 (inlined targets' site shapes) and CD (binding dependencies) change | after M7 |

Three things to settle before increment 5, all from the design: `Snapshot` was defined in the cut
compile-thread section and needs a home in Part A; the warm start of design 6.3 sets the global
`hotEntryBudget = 1`, which the contract forbids for Part B, so Part A should use the per-function
budget from the start; D20's `layouts`, `untagged` and `osrWaits` arrive with Steps 2 and 4 and are
added then (the cache is keyed by build, so a format change needs no compatibility path). Part A's gate
(each hot function compiled once in a warm run, zero regressions on `opt-warm-cross`) does not depend
on Step 1's outcome; it runs against whichever optimizer is on the branch.

### 6.3 Step 0.5 follow-ups

| # | Follow-up | Files | Meets Step 1 | When |
| --- | --- | --- | --- | --- |
| U1 | Julia's answers to memo items 1 to 9 (section 1) | memo, contract errata | blocks as section 1 says | now |
| U2 | Build one-unit release engines at `ece792f` and `de946cf` in a throwaway worktree; keep as `~/bin/engine-ece792f`, `~/bin/engine-de946cf` | none in the repository | needed at M0 | week 1, one build slot, about 6 minutes each |
| U3 | Commit the `am3.js` generator (from `model/kernels.js`) with its sha256, so the `am3` gate line can be reproduced | `step05/guards/tools/` | gate tooling | before M4 |
| U4 | Reproduce what the verification did not: SplayRMS, cold CPU per benchmark, DeltaBlue's 749 instructions per iteration | a note in `step05/rebaseline/README.md` and `step05/guards/README.md` | none (measurement lock for timing) | any lane gap; DeltaBlue's figure before G2 is sized |
| U5 | If d8 may run: add its column with `steady.py` and restate the gate table in the memo | `step05/memo.md`, `rebaseline/` | the gate's binding column | before the gate |
| U6 | The V8 warm column (`NODE_COMPILE_CACHE`) for the plan's third table | evidence `tools/engines.py` (Step 6 increment 1's V8 half) | gate tooling | any lane gap |
| U7 | Cell layout as its own measured step, with the value width measured again beside it (verification: 8-byte values buy 11% on Boyer only with slim cells) | none until Julia decides (memo item 8) | none | not scheduled |

The register model's own assumptions (spills, kept moves and jumps) are tested inside Step 1, at M3
(integer kernels) and at the 5b first reading (Richards).

### 6.4 Where the tracks meet Step 1's files

| File | Step 1 increments | Track | Rule |
| --- | --- | --- | --- |
| `engine/src/js_core_types.silk` | 0 (deletes), 1E (appends) | R1, Step 6 inc 4 | append only, after M0; struct ledger row each |
| `engine/src/js_regexp_intrinsics_exec.silk` | 1E (guard in `refillResult`) | R1 (Matcher) | R1 after M1E |
| `jit/src/asm_x64.silk`, `asm_x64_fixtures.silk` | 1L, 3, 6 | R2 | separate sections; second to land merges by hand; `encodings.py --check` |
| `jit/src/jit_runtime.silk` | 0, F45, CD, 7 | R3 (attach), Step 6 inc 4 and 5 | R3 and inc 4 after M0; inc 5 after M7 |
| `engine/scripts/differential.py` | 0 (deletes, `--flavors`), 3 (two configs) | R3 (configs, flavour), Step 6 inc 5 (phase lists) | append after M0 |
| shell flags (`jit/shell`) | 0, 3 | R3, Step 6 inc 4 | append after M0 |
| evidence `tools/breakdown.py`, `tools/engines.py` | gate | R0, U6 | additive; never changed during a gate session |
| interpreter budget | 0, 1E, CD, F3 | R1, R7, Step 6 inc 4 | one cumulative ledger; per benchmark |

## 7. Steps 2 to 4, as dependencies

Each starts only if Julia funds it after the Step 1 gate.

- **Step 2** (in-cell proof, known local functions and own scopes, baseline-to-optimized OSR). Needs
  from Step 1: `x64_opt_objects.silk` (the layout-addressed field templates), `ssa_shapes` facts
  widened to `u16`, `ssa_loops.silk`, the link table (`SiteRecord.version` as a `LINK_SHAPE_VERSION`
  relocation), the safepoint protocol. Needs Julia's items 3 (OSR rules and the scope-cell audit move
  with OSR, with the parts of step 4 sections 3.1 to 3.4 an OSR frame uses), 4 (exit order widened
  for OSR frames) and 5 (`FRAME_UNLINK_ON_LEAVE`). Coalesced store counts (`check.word`, step 2
  increments 3 and 4, the region runtime, D13, D15) only if Richards is above 1.15x V8 after
  `check.layout` and Julia chooses to build them. Gate: Richards 1.40x V8 or less (49.1 ms against
  node 24, 49.8 against node 22; 1.15x, 40.4 and 40.9 ms, with coalescing); NavierStokes hot loops
  entered by OSR at 3x or more over baseline (baseline steady state 1,122 ms today); budget;
  differential.
- **Step 3** (inline allocation, inlined constructors, escape analysis). Allocator: free-list runs
  (memo b). Needs Step 1's held mode and maps (fresh cells named like any `ref`), `x64_opt`, and the
  exit kinds numbered after Step 1's; Step 2's `--jit-poll-every` (G11) and `check.layout`; Step 4's
  increment 4 for receiver-made calls (D9). Contract 5's rules (soft safepoints at `new.object`,
  `===` only in `LOCAL` and escape analysis, deopt under `observeFresh`, the 64-cell exit pool,
  `--jit-oom-at-exit=N`). Gate: allocation kernel 11.3 ns and 139 instructions without escape
  analysis, 5.1 ns and 72 with it; RayTrace construct and allocation instructions cut by 80% or more.
  Revisit (b) if refill or fragmentation passes 10% of the kernel.
- **Step 4** (native calls, refusals). Builds on Step 1's frame without moving an offset: the
  outgoing area at `[rsp]`, the block in `BaselineFrame`, the call-site records (step 4 increment 3
  shrinks to the code index, the walker and the materializer). Needs Step 2 (known functions and
  OSR now live there) and Step 3 (RayTrace's whole-benchmark gate). Contract 1.4, 1.5, 2.2.2.
  Generators, async functions, derived constructors and mapped `arguments` are out of the milestone
  (step 4 increments 10 to 12). Step 4 increment 6's constant-global watch is F1, already in Step 1.
  Gates: `fib` 3.73 ns and `tree-sum` 9.49 ns per call (node 24); `optimize-refused 0` on the eight;
  Crypto, RayTrace, NavierStokes 274, 228, 170 ms; DeltaBlue 72.1 ms against node 24 or 45.6 against
  node 22 (memo item 7); pivot if Splay or EarleyBoyer stay above 43.1 or 368 ms. DeltaBlue also
  needs the work the guard study names and no step owns yet: a recompile that widens a deopted method
  site into a shape dispatch, G2, and field type tracking.

## 8. What changed from the integration notes

- **Kept:** D1 (block in the record, call-site records from Step 1), D3 (frame order), D4 (one
  `CompiledEnv` helper table; `DISPLACED` is its index 20), D5 (`callOut` and `callLeaf`), D10
  (builtin calls land once, in `x64_opt`), D14 (link table first, now increment 1L), D19 (AOT tests
  go with the tier), D21 (order inside a hard safepoint); G1 (increment 0), G5 (locks), G9 (`--flavors`
  only), G10 (results folders), G11; the worktree, merge and check mechanics.
- **Changed:** D2 waits on memo item 5. D6 follows contract 2.2.3 and memo item 4. D7's numbers
  shift by two for `OptRef`. D17 follows contract 7 (Step 1 `t50` to `t59`). G2, G3 and G8 wait on
  memo item 8. G4 is memo item 1. G14's stop at M5 becomes the 5b first-reading rule. The step 1
  gate numbers are the plan's (650M, 1.85x, 48.0), not the design's 66 ms and 3.0 ns.
- **Added:** the F items and code dependencies (guard study), 4x (memo item 2), the 1a side build,
  the `opt-reconcile` configuration, `OptRef` throughout.
- **Dropped or moved:** streams C, K and F2 (native calls stay in Step 4; known functions and OSR go
  to Step 2; generators and friends are out); fillers G and AE before the gate (Steps 2 and 3 are not
  funded yet); stream W's compile queue (cut); D15's 256 MB reservation (Step 2 and Step 5 decide it
  with the slab allocator); D20 moves to Step 6 Part A increment 5.
