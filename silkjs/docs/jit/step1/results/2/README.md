# Increment 2: uncounted SSA (lane B, merge M2)

30 November 2026, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment 2. Design:
[`../../../designs-draft/step1-register-backend.md`](../../../designs-draft/step1-register-backend.md),
sections 4 and 5 (the optref rule and the decisions of this increment are new in 5.4).

## What landed

- **Design first.** Section 5.4 gains part 6, the rule that narrows a value to `optref` (reads
  compared with null and used as objects, and the loop parameters they reach; `to.optref` right
  after the read, with the read's own exit), and the increment's decisions with their reasons.
- **`ssa.silk`.** `Type.Ref`, `Type.OptRef`; `Own.Held`; `SlotMode.Ref`, `OptRef`, `Value`; the
  ops `to.ref`, `to.optref`, `nonnull.ref`, `is.null`, `box.ref`, `box.optref`, `check.array`;
  `Function.uncounted`; the printer (`ref`, `optref`, a held `value` prints bare).
- **`ssa_simplify.silk`** (new): the half of `ssa_ownership.silk` that is not about counts, moved
  unchanged (folds, trivial parameters, parameter unboxing, dead code, common values, `fixSlots`,
  `hoistConstants`), plus what the uncounted form needs: dead parameter elimination, the
  `to.ref (box.ref r)` folds, the new ops as repeatable guards and pure boxes, slot modes for
  `ref`, `optref` and held values. `ssa_ownership.silk` keeps the counted half (argument webs,
  field borrows) and calls it.
- **`ssa_uncount.silk`** (new, transition only): retains and releases go, values become held,
  slots lose `Move`/`Dup` and drops, `put.field` k 0 becomes 1.
- **`ssa_repr.silk`** (new): optref, ref narrowing, edge unboxing with guards on loop entry and
  back edges, `check.array`, dead locals at guard exits (the parked patch's liveness), and the
  `finish` half after the second hoist; `report` gives the `jit: repr` line.
- **`ssa_state.silk`** (new): the bytecode liveness of locals, the control-flow graph the hoist
  used to build itself, and the loop header's state as an edge carries it (`through`), shared
  by the hoist and `ssa_repr`.
- **`ssa_opt_hoist.silk`**: reads move without the borrow rule in the uncounted form; `to.ref`,
  `to.optref`, `nonnull.ref` and `check.array` are candidates; its exit construction is
  `ssa_state.through` (the counted goldens are byte for byte what they were).
- **`ssa_verify.silk`**: the uncounted rules (no counts, held or immediate values, `ref` object
  operands, no counted slot modes, no drops); the ownership rules only for the counted form.
- **`ssa_opt.pipelineUncounted`**: uncount, simplify, hoist, `narrow`, simplify, hoist, `finish`,
  simplify.
- **Tests** (`ssa_tests.silk`): goldens for the sum loop, `am3`, an object pass-through, field
  reads after a shape test, a field read live across a call (stays `value`), an inlined method
  call and
  a Richards-style queue walk (`optref`); verifier rejections of a `release`, a `value` where a
  `ref` is due and a `Move` slot; a linear compile-work test for the uncounted pipeline. The
  opt-in census (`ssa_census_tests.silk`) now also runs the uncounted pipeline on every function
  of the eight benchmarks.

Nothing lowers the uncounted form yet: the runtime does not call `pipelineUncounted`, so the
release shell behaves as before except for the two fixes to shared passes below.

## Decisions taken, and why

1. `check.array` has a result (`a: ref = check.array r`). `put.elem` keeps its index in `k`, so a
   `k` flag cannot mark all three accesses; an access whose object is a `check.array` result is
   `ELEM_ARRAY`, and dominance comes from SSA. Common values merges repeated checks.
2. `is.callee`, `inline.frame`, `get.length` (and a for-of `get.elem` that may meet other
   iterables) take a `ref` when one dominates them, else the `value`; every other object
   operation takes a `ref` only. `is.callee` has no exit for a guard in front of it.
3. `ssa_repr` runs in two halves around the second hoist. Exit slots inside a loop that named a
   `to.ref` defined in the loop would leave the hoist no state to build its front exit from.
4. New exits at a loop header (hoist, edge guards) write `undefined` for dead locals in the
   uncounted form: the latch's poll may name a loop value for a dead local that the entry edge
   cannot give (`am3`'s `l`, `h`, `m`).
5. Edge guards take the header's state worked out before any edge argument changes: once a back
   edge's argument is rewritten, it no longer names what its poll's state names, and a second
   latch's guard could not be placed (found by the census on RayTrace).
6. `ssa_translate.silk`: nine private decoding helpers (`byteAt`, `u16At`, `sizeAt`, `isReturn`,
   `isThrow`, `isBranch`, `isGoto`, `targetOf`, `lazyArgumentsLocal`) made `pub`, nothing else.
   The plan keeps the translator for increment 7; copying `targetOf` and the branch tables into
   the liveness module would be the duplication the rules exclude, and nine `pub` words merge
   with increment 0 without conflict.
7. Array checks without feedback. Increment 0 deleted `FunctionInput.elementKinds`, which only
   the compiled-entry tier's recording fed, so design 5.4 part 4 has nothing to read. Every
   plain element access is checked through `check.array` unless the function left at its pc
   before; a miss deoptimizes there and the next compilation keeps the access general, as for
   any other speculation. `ssa.Function.elementKinds` and `ssa_opt_unboxed.float64Elements` stay
   for the counted path, which increment 7 deletes with them.
8. `ssa_calls.wellFormed` accepts a held result in the uncounted form (the verifier's rule for
   calls lives there).
9. The `jit: repr` line is `ssa_repr.report`; increment 3 prints it in `--jit-dump` when
   `x64_lower` takes the new pipeline, the first place a function reaches it outside the tests.

Shared passes fixed on the way (the uncounted form exposed them; the counted form reached them
only through a `retain` copy, so its output is unchanged on everything checked below):

- `ssa_simplify.unboxMarked` now boxes an unboxed parameter that is the second operand of
  `equals` or `instanceof`, and puts every box it adds for a call's operand in front of the
  call's first `call.arg` (a box between two `call.arg`s broke the call's shape).
- `ssa_opt_hoist`: `toint32` cannot fail, so it is a pure operation, not a guard; as a guard it
  was given an exit it cannot carry (found by the differential on the uncounted pipeline).

## Checks (light, plan section 2)

On `wt/laneB` after merging M0 (`1d6cd65`, then its verification `ab794e3`) into it, 4 cores, two build slots; the release shell
built with `silk task release`, the reference engine `~/bin/engine-025179d` (M0's).

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` (`embed-smoke` is part of the light check, defaults item 8) | clean, no warnings |
| `silk test --timeout 900` in `jit` | 99 passed, 0 failed (11 of them new here) |
| `baseline_scripts.py` on the release shell | 49 scripts at thresholds 1, 5, 60: all agree |
| differential, 500 programs, every configuration that exists after M0 (`plain`, `observed`, `baseline`, `baseline-eager`, `opt`, `opt-eager`) | agree 500, mismatch 0; 500 programs optimized in `opt` and `opt-eager` |

Before the merge the same check passed on the pre-M0 tree: `silk test` 105 passed, the baseline
scripts agreed, and the differential over the 16 configurations that existed then agreed on 500
programs.

Beyond the light check, because nothing in the runtime runs the uncounted pipeline yet:

- **Census** (opt-in `ssa_census_tests`, every function of the eight benchmarks): the uncounted
  pipeline's result verifies for all 362 functions the counted pipeline accepts, before and after
  the merge (Crypto replaced by a second Richards run, see Problems). The counted totals are those
  of `9ead783`: 936 functions, 362 accepted, 3 rejected.
- **Real inputs** (a local, uncommitted hook in `x64_lower.lowerEntry` that also ran
  `pipelineUncounted` and the verifier on every function the optimizer compiled, with inlining,
  site shapes and the sites earlier code left at): the eight `x20-<bench>.js` at
  `--jit-opt=2 --jit-threshold=1` on a dev shell, zero verifier failures and all print `done`,
  before and after the merge. The hook over 300 differential programs (seeds
  1001 on) at `--jit-opt=2 --jit-threshold=1` after the merge: agree 300, no verifier failure (a
  pre-merge run from seed 1 had found none when it was stopped for the merge). Its first runs found the two shared-pass bugs above
  and the multi-latch guard case (decision 5); the hook is not in the tree.

No engine file changed, so neither the interpreter budget nor the struct ledger applies.

## Numbers

- Richards, the scheduler (`x20-richards.js`, the hook's `--jit-dump`): `jit: repr i32 90 f64 0
  bool 54 ref 97 optref 85 value 244`; 63 `to.ref`, 46 `to.optref`, 35 `is.null`, 34
  `nonnull.ref` after common values; its loop parameters are `optref` (the queue walks).
- `am3` golden: `i`, `j`, `c`, `n` are `i32` loop parameters; `this.array` and `w.array` each get
  one `to.ref` and one `check.array` in front of the loop; `l`, `h`, `m` have no parameter; the
  loop body has no `value` parameter and no count. `jit: repr i32 41 f64 0 bool 2 ref 6 optref 0
  value 16`.
- Compile work (`ssa.Function.work`, the linear test's function): 38,720 for 395 bytecode bytes
  and 146,900 for 1,475 (3.8 times the work for 3.7 times the code), against 29,553 and 112,623
  for the counted pipeline; the bound is 200 per byte.

## Problems found, not fixed here

- The opt-in census traps in `ssa_translate.Translator.generic` on Crypto (`invalid shift count`:
  a generic instruction with 32 or more operands); it predates this increment. The census here
  ran with Crypto replaced by a second Richards run. Fixed in the verification below, where it
  turned out to crash the release shell too.
- The counted verifier rejects three EarleyBoyer functions in the census ("a borrow used after
  its root was consumed"), the same count at `9ead783` without this increment.

## Verification (worktree `wt/verify-2`, from `dc80595`)

An adversarial pass over the diff against the contract, the step 1 design and the plan's entry,
then the light check rerun on builds of `dc80595` and again with the fixes below.

| Check | `dc80595` | with the fixes |
| --- | --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings | pass, no warnings |
| `silk test --timeout 900` in `jit` | 99 passed | 102 passed, 0 failed (`--no-cache`) |
| `baseline_scripts.py`, release shell | 49 scripts at thresholds 1, 5, 60: all agree | the same |
| differential, `plain,observed,baseline,baseline-eager,opt,opt-eager`, seeds 1 to 500, reference `~/bin/engine-025179d` | agree 500, mismatch 0 | agree 500, mismatch 0 |
| the eight `x20-<bench>.js`, dev shell with an uncommitted hook that runs `pipelineUncounted` and the verifier on every function the optimizer compiles, `--jit-opt=2 --jit-threshold=1` | | all print `done`, no verifier failure |
| differential `plain,opt-eager,opt` on that hook shell (a failure prints to stdout, so it shows as a mismatch), seeds 2001 to 2300 | | agree 300, mismatch 0 |
| opt-in census, every function of the eight benchmarks, Crypto included | traps on Crypto | 1,030 functions, 391 accepted; the uncounted result verifies for all 391; the counted verifier still rejects the 3 EarleyBoyer functions |

After merging M3a (`a3120ea`) the light check passed again on a fresh release shell: `silk
check` clean in all four, `silk test --no-cache` 102 passed, the baseline scripts agree, and the
differential over the six configurations agrees on seeds 1 to 500. After merging M1L
(`094b721`) as well, the same again: `silk test --no-cache` 106 passed, the rest unchanged.

No engine file changed, so neither the interpreter budget nor the struct ledger applies.

Found and fixed:

- **`check.array` was reused across code that can make an Array slow.** `check.array` tests the
  object (its class and fast flag), not its operand, and an Array stops being fast whenever
  JavaScript runs (`Object.defineProperty(a, 1, {get ...})`, `a.length = 1` and others reach
  `js_array_storage.convertFastToSlow`, which frees the fast storage). Common values merged a
  repeated `check.array` into any dominating one, and `finish` gave `get.length` any dominating
  `check.array`, both across calls: `function g(a,h){var x=a[0];h();return x+a[1]}` read `a[1]`
  through the check made before `h()`, which once lowered reads storage the Array may no
  longer have. Now `ssa_simplify.changesArrays` names what can do it (an operation outside
  `quiet`, a field read that steps, `put.field`, `put.var`, `put.scope`, the set the hoist
  already used for `check.array`), common values merges two checks only in one block with none
  of those between, `get.length` takes a check under the same rule, and the hoist tests
  `changesArrays` instead of its own three flags. `quiet` moved from `ssa_opt_borrow` to
  `ssa_simplify` with it (one definition; `ssa_opt_borrow` goes in increment 7, `quiet` stays).
  Three goldens: the read after a call gets its own check, `get.length` after a call takes the
  `ref`, and accesses with nothing between share one check, `get.length` included. `am3`, the
  other goldens and the compile work are unchanged. Design 5.4 part 4 says the rule.
- **A hot function with an array literal of 32 or more elements crashed the optimizing JIT**
  (an illegal instruction, before this increment too: `~/bin/sjs-3de5f18` and the M0 shell crash
  the same way). `Translator.generic` shifted the kept-cells mask by the operand count before it
  refused more than eight operands; `array_from` of 32 elements makes that a shift by 32, which
  traps. The two tests are swapped, so the function is refused as one of 9 to 31 elements always
  was; a test translates a 32-element literal. This is the census trap of the problems below,
  and it was not only the census's: `function f(x){ var a=[x+0, ..., x+39]; ... }` called in a
  loop killed the release shell at `--jit-opt=2 --jit-threshold=1` and at
  `--jit-opt=20 --jit-threshold=20`. The fix touches `ssa_translate.silk`, which this increment
  otherwise leaves to increment 7; a crash in the live tier does not wait for it.
- **Design 5.4 part 2 described a narrower edge unboxing than the code.** The code unboxes a
  parameter whose unboxing uses agree on one kind and boxes its other uses (a call argument, a
  store); the design said every use must unbox. The code's rule is the better one (a loop
  variable that is also passed to a call keeps its `i32` parameter, and a value of another kind
  exits at the loop header, which the next compilation then leaves alone), so the design now
  says what the code does.

Read and found sound: the optref rule (non-stepping `get.field` and plain `get.elem` decline
getters and exit without effects, so `to.optref` with the read's exit is exact; `tag.is` and
`==`/`===` with null or `== undefined` mean `is.null` on `Object | Null`), the liveness (every
supported opcode that names a local is decoded; closures over locals, `catch`, `gosub`,
`make_loc_ref` and more than 64 locals leave it untracked; the lazy arguments local is kept),
the exits that keep every local (polls, calls, `put.field` and stepping reads, the only places
the interpreter steps on the frame), exit copies per instruction after compaction (so a guard
inserted with its user's exit does not name its own result), and the verifier's uncounted rules.

Not changed, noted:

- Section 4 lists the receiver of a call known to be an object among the operands that take a
  `ref`; `ssa_calls.wellFormed` still wants a `value` there, and `finish` passes `box.ref`. No
  plan check names it; increment 5b (calls) is where it matters.
- `get.length` in a loop does not use a `check.array` hoisted in front of it (the rule above
  works within one block). It reads through the general path until increment 4x's bounds and
  elements-pointer hoisting.
- `Function.elementKinds`, `elementKindAt`, `ssa_opt_unboxed.float64Elements` and the
  backend's element-kind branch have had no feeder since increment 0 (the implementer's
  problem 2); they are the counted path's and go with it in increment 7.
