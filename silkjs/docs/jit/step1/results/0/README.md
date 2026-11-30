# Increment 0: the compiled-entry tier retired (merge M0)

30 November 2026, lane A, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment 0.
Start-of-step reference record: [`../m0/README.md`](../m0/README.md).

## What landed

Compiled code now runs only on baseline frames: baseline code (`--jit`, the same as
`--jit-baseline`), and optimized code on the same frame (`--jit-opt`). Everything only the
compiled-entry ABI used is deleted, 6,700 lines against 780 added, in the owned files of the
plan's entry:

- **jit.** `x64_lower` keeps `lowerOnFrame`; `x64_backend` loses `lower`, `lowerIn(on = false)`
  and every non-frame branch (ABI inputs, call blocks, resume points, `directCall`, `nestedCall`,
  stress guards, the tier's exit stubs); `jit_runtime` loses the tier's compile path, OSR headers,
  `install`, the feedback recording before a first compile, the compile budget and `jit_recompile`;
  `ssa_translate` loses `translateOsr` and the OSR, side-exit and `leaves` branches;
  `ssa_liveness` (only `savedAcross`), `jitExitState` and the exit record's status word go;
  `jit_helpers` keeps `CompiledEnv` with a rewritten header (every helper optimized code calls
  stays a `CompiledEnv` index, D4).
- **`ssa_loops.silk`** holds `loopHeaders`, `loopRegion` and `osrMarkers`, moved unchanged
  (contract 3), compiled through `lib.silk` and called by nothing until OSR in Step 2.
- **G1.** `js_compiled.DIRECT_*` and `js_vm.directLayoutHolds` are gone; the backend's reads of
  `DIRECT_OBJECT_CLASS` and `DIRECT_CLOSURE_*` now read `BaselineLayout` (`objectClass`,
  `bytecodeClass`, `closureBytecode`, `closureVarRefs`, `boxHeader`, `closureScope`). No
  hand-written offset into `RuntimeState` or `CompiledTable` survives. `js_compiled.silk` keeps
  only `CompiledFrame`, which lost its `calls` and `activation` words (7 words now).
- **Engine.** `js_compiled_osr.silk`, `js_compiled_math.silk`, `CompiledEntry`, `OsrEntry`,
  `FunctionBytecode.compiled`, `CompiledTable.entries` to `handedOff`, the activation stack and
  its runner, `fastCall`, `enterBase`, the linked-call paths of the dispatch loop and the
  `linked` cells of `enterFrame`. A back-edge poll in a function without baseline code reports
  the loop hot through `js_hotness.loopPoll` directly.
- **Shell and hosts.** `--jit-calls`, `--jit-stress`, `--jit-deopt-limit`,
  `--jit-compile-budget`, `--jit-foresee` and `--jit-profile` go; the `--jit-no-*` pass flags stay
  until increment 7. embed-smoke runs baseline code by default and takes `--jit-opt`.
- **Scripts.** `differential.py` loses the ten `jit*` configurations and gains `--flavors
  NAME[,NAME]` (G9, first half: the named flavours keep their weights; without the flag the
  programs are byte for byte those of before). `jit_coverage.py` and its test go (they read only
  the tier's counters); `verify_jit_octane`, `jit_kernels`, `jit_parity`, `jit_hot`, benchkit and
  `runtime/bench/jit_http.py` take `--jit` and `--jit-opt` instead of `--jit-calls`.
- **Tests.** The AOT tests, the compiled-entry backend tests and the OSR golden go; the behaviour
  tests of `jit_engine_tests` and `jit_exception_tests` run `--jit-opt` with their scripts and
  answers unchanged. `silk test` in `jit`: **84 tests** (was 94); 88 after the verification
  below added `ssa_loops_tests`.
- **Docs.** `compiled-entry.md` and `osr.md` open with where the tier went and where its loop
  analyses live.
- **U3.** `step05/guards/tools/make_am3.py` writes `am3.js` and checks its sha256
  (`d290b42d91406c675fcc8d75747ca8821e36c9337e3061e6f17c2dffaf78ab99`).

## Checks (full level)

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | all pass, no warnings |
| `silk test --timeout 900` in `jit` | 84 passed, 0 failed |
| `baseline_scripts.py`, release shell | 49 scripts at thresholds 1, 5, 60: all agree |
| differential `plain,baseline,opt,opt-eager`, `--count 1500 --timeout 60` (covers the light 500) | 1500 agree, 0 mismatch; 1500 programs optimized in `opt` and `opt-eager` |
| flavour runs | none: the increment names no flavour |
| `scripts/check.py --skip-bench` (engine files changed), release engine | all checks passed (native regression suite, upstream and SilkJS scripts, bytecode images, differential plain against observed) |
| memcheck of the increment's new scripts | none: the increment adds no script. In their place the 49 `tests/baseline` scripts ran under memcheck (`--error-exitcode=99`) on the M0 release shell at `--jit-opt=2 --jit-threshold=1`: 0 errors |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| interpreter budget | below |

The shell checks (baseline scripts, the differential, the x20 runs) ran on a release shell built
before two last deletions (`js_vm_activation.capturesOf` and `js_compiled_inline.plainTarget`, left
without callers) and the test edits; memcheck, the M0 record, the budget, `check.py` and the
tests ran on builds of the commit itself. Optimized code is the same instruction for instruction
on both shells (Richards, DeltaBlue and `am3` under callgrind).

## Interpreter budget

`SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions`, one-unit release engines.
The engine of this increment against both references, and against the branch before it
(`~/bin/engine-3de5f18`):

| benchmark | de946cf | ece792f | 3de5f18 | M0 | M0 / de946cf | M0 / ece792f | M0 / 3de5f18 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| richards | 515,948,114 | 518,614,954 | 514,994,586 | 514,988,362 | 0.998 | 0.993 | 1.000 |
| deltablue | 730,286,199 | 711,689,920 | 706,490,689 | 706,451,053 | 0.967 | 0.993 | 1.000 |
| crypto | 3,160,721,218 | 3,165,620,722 | 3,165,050,829 | 3,164,003,257 | 1.001 | 1.000 | 1.000 |
| raytrace | 1,051,718,154 | 1,051,545,382 | 1,048,082,689 | 1,048,103,238 | 0.997 | 0.997 | 1.000 |
| earley-boyer | 1,072,571,381 | 1,077,788,292 | 1,076,035,916 | 1,076,018,226 | 1.003 | 0.998 | 1.000 |
| regexp | 1,165,542,475 | 1,169,743,137 | 1,167,079,959 | 1,167,777,362 | 1.002 | 0.998 | 1.001 |
| splay | 1,080,417,857 | 1,085,519,067 | 1,084,454,112 | 1,084,410,865 | 1.004 | 0.999 | 1.000 |
| navier-stokes | 1,138,502,584 | 1,140,562,268 | 1,140,561,411 | 1,140,545,503 | 1.002 | 1.000 | 1.000 |

Within 0.5% of both references on all eight. Worst against `de946cf`: Splay +0.37% and
EarleyBoyer +0.32%, as before the increment (the engine before it measured Splay +0.37%); against
`ece792f` every benchmark is at or below it. The increment itself moves nothing by more than
0.06% (RegExp): the deleted paths were off the interpreter's hot paths already (the
`STUB_FRAME_CELLS` refusal kept them out of line), so deleting them saves little, and nothing of
it costs. The plan expected equal or lower; it is equal.

## Decisions, and why

- **`--jit` and `--jit-baseline` both stay**, meaning the same, as the plan's entry says (`--jit`
  means `--jit-baseline`); the scripts that name `--jit-baseline` keep working without a rename.
  `Options.baseline` went: one flag, one field (`enabled`).
- **The exit record lost its status word** (`RECORD_HEAD` 6 to 5, the head's words named
  `RECORD_*` in `jit_exit_state`), since only `jitExitState` read it. Increment 3 extends this
  format; a dead word in it would have been carried forward.
- **`CompiledFrame` lost `calls` and `activation`** (the backend writes 7 words); only the tier
  wrote or read them.
- **The call kinds moved to `ssa_calls`** (`SITE_CALL`, `SITE_ADD`, `SITE_PUT_FIELD`,
  `SITE_EQUAL`): after the deletion no engine code reads them, and the engine should not hold
  encodings only the JIT uses.
- **`jit_coverage.py` was deleted, not rewritten**: every number it printed (runs, deopts, OSR,
  direct calls, refusals of the tier, recompile sites) belonged to the tier; `breakdown.py` and the
  guard-study tools measure optimized code. `verify_jit_octane.py` keeps its own copy of the
  Octane inputs it used to import from it.
- **Tests whose functions run only once** (`osrEntriesKeepTheTdz`, `handlersReenterOsrCode`,
  `tryHeadersEnterThroughOsr`) now assert that baseline code took their loops over
  (`baseline-resumes`); their answers are checked as before. Optimized code enters a running loop
  only once OSR lands (Step 2).
- **A double-argument call in `jit_engine_tests` checks the number 165, not an Int**: optimized
  code may return an integral double, which no script can tell apart.
- **Struct ledger.** The plan starts it at increment 1E. This increment only removes fields:
  `FunctionBytecode.compiled` (u32) and eight `CompiledTable` fields (`entries`, `count`,
  `activations`, `activationWords`, `activationTop`, `nativeDepth`, `loopPc`, `handedOff`), so
  `RuntimeState` shrinks by the same.

## Open items found

- **Element kinds.** `ssa.Function.elementKinds`, `ssa_opt_unboxed.float64Elements`, the
  translator's ordinary-element test (`ssa_translate.getElem`) and the backend's
  typed-class-first element path were fed only by the tier's feedback recording
  (`FunctionInput.elementKinds`, deleted here). Nothing feeds them now; their unit test still
  runs them. They are not dead by design: the step 1 design's representation pass (5.4, array
  checks) places `check.array` from `Function.elementKinds`, increment 6N owns the typed element
  paths (`GetElemF64`, `PutElemF64`), and Step 6 Part A persists `elementKinds`. So deleting them
  is wrong; increment 2 has to give `Function.elementKinds` a producer on the optimizer's path
  (`jit_runtime.compileOptimized` never had one) before its array checks can fire outside the
  unit tests. Corrected by the M0 verification: this item
  first said increment 2 or 7 should delete them.
- **DeltaBlue's optimized code** runs 4,028.0M instructions at M0 against 4,042.6M on the shell
  before it (-0.36%) with the same 109 compiles and the same sizes; the likely cause is heap
  layout (`FunctionBytecode` is 4 bytes shorter, which moves the addresses the site-shape table
  hashes). Richards and `am3` are unchanged to within 164 instructions.

## Where the logs are

Command lines are in the plan's check list; the raw outputs (build, test, differential,
check.py, budget, callgrind) are in this session's scratchpad (`step1/inc0/logs`) and summarised
above.

## Verification (worktree `wt/verify-0`, from `1d6cd65`)

An adversarial pass over the diff against the contract, the step 1 design and the plan's entry,
then the checks rerun on builds of `1d6cd65` (the engine and the release shell came out
byte for byte the implementer's, `0b27108...` and `54cb731...`).

Reran, all passing:

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900 --no-cache` in `jit`, with the fixes below | 88 passed, 0 failed |
| `baseline_scripts.py`, release shell | 49 scripts at thresholds 1, 5, 60: all agree |
| differential, every configuration that exists (`plain,observed,baseline,baseline-eager,opt,opt-eager`), `--count 1500 --timeout 60` | 1500 agree, 0 mismatch; 1500 programs optimized and exited in `opt` and `opt-eager` |
| differential `plain,opt-eager,node` (node 22), seeds 3001 to 3500 | 500 agree |
| `differential.py --self-test` | PASS |
| `--flavors` | the default programs of seeds 1 to 200 are byte for byte those of the script before the increment; an unknown name exits 2 |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| new adversarial scripts (calls of every kind into baseline and optimized code, type changes after optimization, overflow, throws from inlined callees, getters, `arguments`; long loops in generators, async functions, `eval`, `try`/`finally`, for-of and for-in) at six JIT configurations against node 22 | all agree |
| memcheck of those scripts, dev shell, `--jit-opt=2 --jit-threshold=1` | 0 errors |
| interpreter budget, M0 engine at `~/bin/engine-025179d` | as reported above, worst Splay +0.37% against `de946cf` |

`scripts/check.py --skip-bench` was not rerun: the verification changes no engine file and the
engine binary is the one the implementer checked.

Found and fixed:

- **Tests that claimed the deleted tier.** The behaviour tests of `jit_engine_tests` and
  `jit_exception_tests` kept their comments and assertion messages about OSR code, unlinking,
  the deopt limit, recompiles, the activation stack, `OSR_ONLY_CALL_WORDS` and
  `js_vm.leavesForCallee`, none of which exists any more, and three tests kept OSR names. Each
  comment and message now says what the script exercises today (checked for the loop tests:
  every function the text says baseline code takes over shows `baseline-resumes` under
  `--jit-opt=10 --jit-threshold=20`); `osrEntriesKeepTheTdz`, `handlersReenterOsrCode` and
  `tryHeadersEnterThroughOsr` are now `loopsTakenOverKeepTheTdz`, `handlersInLoopsTakenOver`
  and `tryHeadersTakenOverAtBackEdges`. Two assertions the increment dropped come back in
  today's counters: nothing gets baseline or optimized code while `sum` is cold, and `sum`
  gets optimized code once hot. The back-edge takeover assertions now count one resume per
  function called once (3 and 2) instead of any.
- **`ssa_loops` had no test.** The contract keeps `loopHeaders`, `loopRegion` and `osrMarkers`
  for Step 2, and nothing calls them until then, so nothing would notice them break.
  `ssa_loops_tests` checks them on functions the engine compiles: two loops in a row, a nested
  loop (the inner header's region is the outer loop), a loop in a try region (its catch
  marker), and a for-of around a counted loop (the record, with and without the element on
  top). Mutating each function (no merging of regions, no catch marker, no element) fails the
  test that covers it.
- **The element-kinds open item** said increments 2 or 7 should delete `Function.elementKinds`
  and its users; the step 1 design uses them (corrected above).
- **Docs that still described the tier as current**: `compile-cost.md` and `inlining.md` now say
  which of their mechanisms went with it.
- **The budget depends on where the engine runs from.** The same M0 engine binary measures
  RegExp at 1,167.77M from `~/bin/engine-025179d` and from the implementer's scratch path,
  1,170.03M from twelve paths under `/tmp/claude-0/vx/`, and 1,175.66M from this worktree's
  scratch path, which is +0.87% against `de946cf` and over the budget. The environment's size
  does not move it (three padding lengths, 1,167.77M to 1,167.79M); the references
  `de946cf`, `ece792f` and `3de5f18` do not move from either kind of path (within 21,000). The binary
  is the same at every path, so the difference is in where its data lands, not in work its
  code added. The plan's
  budget method (`../../plan.md`, section 2) now copies the engine to `~/bin/engine-<sha7>`
  first, so it runs from the references' directory with a name of their length, and M0 is
  within budget measured that way. Why RegExp's count follows the engine's path from M0 on is
  not found here.
- **G3's reference was one noisy session.** A second session moved medians by up to 5.5%,
  G3's whole margin; the reference is now both sessions pooled, with x20 instruction counts
  beside it (`../m0/README.md`).

Not changed, noted:

- Optimized code recurses less deeply than the interpreter before the stack limit (1,300
  frames of a one-line recursive function against 2,200), with a RangeError as it should. The
  shell before M0 gives the same 1,300, so this is not the increment's; Step 1's frame changes
  will move it.
- `x64_backend` writes `CompiledFrame` at hand-written offsets (0 to 48), checked by nothing
  but execution. The increment moved `code` from 56 to 48 correctly (read against
  `js_compiled.silk`, and every helper that reads the frame runs in the differential). The
  backend is replaced in increment 7, whose `x64_opt` reads `BaselineLayout` only.

