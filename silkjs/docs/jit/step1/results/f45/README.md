# Increment F45: F4 and F5 on the front end (merge MF45)

1 December 2026, lane B, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment
F45. Guard study: [`../../../step05/guards/README.md`](../../../step05/guards/README.md), sections 3
and 6 (F4 12.7 and F5 3.7 instructions per schedule-loop iteration, register model).

## What landed

- **Why the method reads probed the cache.** On `x20-richards.js`, eight method reads of the
  schedule loop (in the inlined task bodies and `TaskControlBlock` methods) were lowered as
  `cachedFieldSlot` probes, 0.45 per iteration at about 41 instructions each, and their callee
  tests ran. Their sites had no record in the compiler's table (`SiteShapes`): the interpreter
  fills a cached site from `polyFields` without recording it (by design, to keep the cost off the
  interpreter), baseline code that then only hits that entry records nothing either, and the
  task bodies never get baseline code at all, because `TaskControlBlock.run` is optimized with
  them inlined first. The site cache entry still says what they read (key, holder, slot, epoch),
  but with no `protoKey`, so the existing fallback in `js_compiled_inline.siteShapes` gave up and
  `knownMethod` found nothing.
- **F4: the record from the cache** (`engine/src/js_compiled_inline.silk`
  `recordFromCache`, `engine/src/js_shapes.silk` `hashedShapeOf`). For a `get_field2` with no
  record, its site cache entries (spare, then primary) are recorded as
  `readFieldCachedNoting` records a refill: an own key as it is; a prototype key while its epoch
  is current, with the holder's version and slot, and with the receivers' shape, found by its
  version in the shape table, telling whether the holder is their own prototype (`firsts`).
  `jit_runtime.candidates` calls it for every `get_field2` of the compiled function and of each
  inline target in its watch pass, before `watchSite`. From there the existing machinery works:
  the holders are watched, `methodTargets` and `knownMethod` answer, the target is
  `TARGET_KNOWN`, and `siteShapesOf` gives the inlined bodies their shapes.
- **`ssa_input.inputOf`** takes the site shapes as a required argument (was: filled in by
  each caller afterwards); `jit_runtime` and `x64_lower.lowerOnFrame` pass what was collected,
  the tests an empty list.
- **F5: callee tests folded** (`ssa_shapes.silk`). `FACT_KNOWN` now goes to a cached read whose
  inline target is known (`TARGET_KNOWN`, `TARGET_EXACT`) for every shape its site recorded, not
  only to a site with no shapes, and to the `check.callee` that `knownTarget` names after it
  (`knownTest`). Such a read is the known path or its exit, so its value is the target's closure
  and the test proves nothing new. `x64_backend` emits no code for a `check.callee` with
  `FACT_KNOWN` (two lines); `x64_opt` takes the same fact when 5a ports `check.callee`.
- **Tests.** `ssa_tests.knownReadsFoldTheirCalleeTest` (goldens of the facts: recorded shapes all
  known, nothing recorded, one recorded shape not known, a method not known by shape);
  `jit_engine_tests.inlinedMethodSitesRecordTheirShapes` (a site the interpreter filled from
  `polyFields` has no record; the compile that inlines it records it; answers through a replaced
  method and an own method on another receiver); `tests/baseline/t51.js` (a scheduler-like object
  whose methods inlined task bodies read: a replaced and restored method, an own method, a
  swapped prototype, a getter in the method's place).

## Richards: optimized instructions (callgrind)

`valgrind --tool=callgrind --dump-instr=yes $S --jit-opt=20 --jit-threshold=20 --jit-dump
--jit-stats x20-richards.js`, then `step05/guards/tools/opclass.py ... --iters 3830889 --region
8` and `2026-11-30-evidence/tools/breakdown.py`. Before: release shell of `ab053e3` (the branch
this increment started from); after: `babb667`.

| | before | after | change |
| --- | ---: | ---: | ---: |
| optimized code over the run (`code:opt`) | 1,513,097,725 | 1,429,005,815 | -84.1M (-5.6%) |
| whole run | 1,842,756,003 | 1,755,488,979 | -87.3M |
| JIT compiler (`jit-compiler`) | 199,892,028 | 196,978,193 | -2.9M |
| schedule loop, function 9, per iteration | 353.36 | 333.64 | -19.72 |

Per iteration of the schedule loop, by SSA operation:

| | before | after | change |
| --- | ---: | ---: | ---: |
| `get.field` (the eight probes become known reads: tag, exotic, shape, watch tests and the closure) | 143.84 | 129.25 | -14.59 |
| `check.callee` (0.83 tests, 1.65 compares, all folded) | 4.13 | 0 | -4.13 |
| `check.tag` (receivers the known reads now prove objects) | 0.70 | 0 | -0.70 |
| `put.field` (the same facts) | 58.60 | 58.30 | -0.30 |

Checks per iteration: cache-probe compares 1.36 to 0, callee 1.65 to 0 (the plan's "about 0");
holder (watch) tests 2.82 to 3.27 and tag tests 12.19 to 11.74, because the former probes are now
known reads with their own watch test (F2's work grows by that much).

Against the guard study's prediction, on its register model (`frontend.py`, the same tools on
the same run): Step 1's backend on today's SSA goes from 204.83 to 187.46 instructions per
iteration, a saving of 17.37 against the predicted 16.39 (F4 12.67 plus F5 3.72), 106% of it.
With the remaining items (F1, F2, F3, F6) the model now gives 145.93 per iteration (624M), against
149.18 (638M) before; F2 and F3 are worth a little more than predicted (9.81 and 7.58 against
8.45 and 6.68) for the same reason as the holder tests above. The memo's trigger (F1 to F5 under
35 of their predicted 47) is read once F1 and F3 have merged; F4 and F5 are on target. Tool
outputs: `richards-opclass-{before,after}.txt`, `richards-frontend-{before,after}.txt`,
`breakdown-richards-{before,after}.txt`.

## The eight benchmarks (callgrind, whole run)

`valgrind --tool=callgrind $S --jit-opt=20 --jit-threshold=20 --jit-stats x20-<bench>.js`, the
same two shells. Not yet G3 (it starts at M3); recorded so a regression from the records would
show.

| benchmark | before (`ab053e3`) | after (`babb667`) | change |
| --- | ---: | ---: | ---: |
| richards | 1,800,302,294 | 1,714,821,999 | -4.75% |
| deltablue | 6,734,327,403 | 5,969,047,175 | -11.36% |
| crypto | 25,312,285,783 | 25,107,348,818 | -0.81% |
| raytrace | 21,136,968,330 | 21,076,509,200 | -0.29% |
| earley-boyer | 19,389,672,751 | 19,389,670,327 | -0.00% |
| regexp | 15,631,217,140 | 15,631,233,521 | +0.00% |
| splay | 1,812,233,195 | 1,808,701,194 | -0.19% |
| navier-stokes | 14,052,904,979 | 14,052,904,363 | -0.00% |

No benchmark runs more instructions. DeltaBlue gains most (-765M); where in its code was not
broken down here. Without `--jit-dump` the Richards run is 1,800M, not the
1,843M above.

## Checks (full level), on `wt/laneB` at `babb667`

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 108 passed, 0 failed (106 before, plus the two new tests) |
| `scripts/check.py --skip-bench`, release engine `babb667` | all checks passed |
| `baseline_scripts.py`, release shell | 50 scripts at thresholds 1, 5, 60: all agree |
| differential, every configuration that exists (`plain,observed,baseline,baseline-eager,opt,opt-eager`), `--count 1500 --timeout 60` (covers the light 500) | 1500 agree, 0 mismatch; 1500 programs optimized and exited in `opt` and in `opt-eager` (67,875 and 82,462 functions optimized, 735 and 754 inlined, failed 0) |
| flavour runs `method,protos,calls`, 500 programs (seeds 6001 to 6500), same configurations | 500 agree, 0 mismatch; 500 programs optimized in `opt` and `opt-eager` (2,022 and 2,002 inlined) |
| memcheck of `t51.js` (then named `t50.js`) on a dev shell of `babb667` at `--jit-opt=2 --jit-threshold=1` | 0 errors |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| interpreter budget (`js_compiled_inline.silk` and `js_shapes.silk` changed) | below: within 0.5% on all eight |

## After merging M3 and its verification (the merge point's check), at `94ddbbc`

M3 (`aca835f`, `40bde12`) and the increment 3 verification (`e025ccf`) came in while this
increment ran. Conflicts: `x64_lower.lowerOnFrame` (M3's `register` argument kept, the site
shapes passed to `inputOf`), the ledger, and `tests/baseline/t50.js`, which the verification
took; this increment's script is `t51.js`. The full check ran again on the merged tree; the
engine is the same as at the first merge (`56864af`; the verification changed no engine file),
so `check.py` and the budget were run on that engine.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 117 passed, 0 failed |
| `scripts/check.py --skip-bench`, release engine `56864af` | all checks passed (the first run was killed for memory by a concurrent build's compiler; the rerun passed) |
| `baseline_scripts.py`, release shell | 51 scripts at thresholds 1, 5, 60 and with `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: all agree |
| differential `plain,observed,baseline,baseline-eager,opt,opt-eager,opt-stress,opt-reconcile`, `--count 1500 --timeout 60` | 1500 agree, 0 mismatch; 1500 programs optimized and exited in each optimizer configuration; failed 0; inlined 735, 754, 766, 754; on the register backend 537, 562, 511, 562 functions (`opt`, `opt-eager`, `opt-stress`, `opt-reconcile`) |
| flavours `method,protos,calls`, 500 programs (seeds 6001 to 6500), the same eight configurations | 500 agree, 0 mismatch; 500 programs optimized in each optimizer configuration; inlined 2,022, 2,002, 2,029, 2,002 |
| memcheck of `t51.js`, dev shell of `94ddbbc`, `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3`, `--jit-reconcile-every-safepoint` | 0 errors in each run |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| interpreter budget, engine `56864af` | worst Splay +0.37% (1,084,403,350 against 1,080,417,920), every benchmark within 0.5% |
| Richards under callgrind, shell `94ddbbc` | optimized code 1,429,005,815 (the same as `babb667`); JIT compiler 199.9M (M3 alone: 202.9M) |
| G3 | below |

**G3** (from M3 on: no benchmark's optimizer CPU more than 5% above the M0 reference).
`engines.py --rounds 15 --cpu 1` under the measurement lock with both build slots held, the M0,
M3 and merged (`56864af`) shells interleaved ([`g3-x20-opt-cpu.json`](g3-x20-opt-cpu.json)),
median ms:

| benchmark | M0 this session | M3 | MF45 | MF45 / M0 | M0 pooled reference |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 238.5 | 244.4 | 227.6 | 0.95 | 162.0 |
| deltablue | 1,006.0 | 1,146.5 | 861.4 | 0.86 | 761.9 |
| crypto | 2,079.9 | 1,946.4 | 1,932.9 | 0.93 | 1,968.9 |
| raytrace | 2,375.8 | 2,410.6 | 2,327.5 | 0.98 | 2,493.5 |
| earley-boyer | 2,511.4 | 2,637.8 | 2,668.1 | 1.06 | 2,165.2 |
| regexp | 1,785.8 | 1,951.9 | 2,035.8 | 1.14 | 1,759.3 |
| splay | 412.9 | 408.0 | 429.2 | 1.04 | 377.4 |
| navier-stokes | 1,059.6 | 1,052.8 | 1,087.0 | 1.03 | 1,183.1 |

The host was loaded by work outside the build slots: the M0 shell itself read 47% above its
own reference on Richards, and M3 read 9% above M0 on RegExp in the same session. M0's rule
applies: a reading above 5% counts once callgrind confirms it. Under callgrind (whole run, no
`--jit-stats`, the same directory), the final shell `94ddbbc` against the M3 shell `aca835f`:
Splay 1,772,608,994 against 1,776,264,616 (-0.21%), RegExp 15,591,653,972 against
15,591,636,821 (+0.0001%), EarleyBoyer 19,335,068,844 against 19,335,069,156, NavierStokes
14,017,333,639 against 14,017,334,002; against M0's recorded counts (`../m0/README.md`) every one
is within 0.05%. Richards, DeltaBlue, Crypto and RayTrace run fewer instructions than before
this increment (table above). No G3 reading is confirmed.

## Interpreter budget

`SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions`, one-unit release engines
run from `~/bin`: the reference `de946cf`, the M1E engine (`c0dbcef`) and this increment's
(`babb667`). The new functions run only when a compiler asks; the interpreter's paths are
unchanged.

| benchmark | de946cf | c0dbcef | babb667 | babb667 / de946cf |
| --- | ---: | ---: | ---: | ---: |
| richards | 515,948,124 | 514,988,118 | 514,987,899 | 0.998 |
| deltablue | 730,286,261 | 707,948,561 | 707,916,200 | 0.969 |
| crypto | 3,160,767,381 | 3,164,905,165 | 3,164,756,508 | 1.001 |
| raytrace | 1,051,615,740 | 1,048,929,240 | 1,047,699,957 | 0.996 |
| earley-boyer | 1,072,571,820 | 1,076,140,094 | 1,075,956,632 | 1.003 |
| regexp | 1,165,550,693 | 1,168,103,456 | 1,167,662,642 | 1.002 |
| splay | 1,080,417,986 | 1,084,457,332 | 1,084,403,416 | 1.004 |
| navier-stokes | 1,138,502,767 | 1,140,545,563 | 1,140,545,251 | 1.002 |

Worst: Splay +0.37%, as at M0 and M1E. No struct field added (`../ledger.md`).

## Decisions

- **The record comes from the cache at compile time.** The first version cleared a function's
  site cache entries when it got baseline code, so that baseline code's first read refilled and
  recorded. It fixed 4 of the 8 Richards sites (-45.2M optimized instructions) and missed the
  rest: the task bodies never get baseline code. Reading the entries when the compile needs them
  covers both cases, leaves baseline code and the interpreter alone, and replaced it.
- **The interpreter's `polyFields` refill still records nothing.** Recording there would add
  instructions to every interpreter refill, with 0.13% of budget left on Splay.
- **Finding the receivers' shape by version** walks the whole shape table. A version names one
  shape, so the answer is exact; it runs at most once per unrecorded site per compile, and
  Richards' compiler instructions went down. An entry whose shape is not in the table (not
  hashed), or whose epoch is old, is not recorded and the read stays a probe, as before.
- **A recorded read whose method is known for every recorded shape leaves on any other
  receiver** (no general read behind the known path). It had no other shape to serve; a frame-0
  site that leaves is hedged on the recompile, an inlined one is not inlined again, as for the
  known reads of sites with no shapes before.
- **Files outside the plan's owned list.** The plan names `jit_runtime`, `ssa_input` and
  `ssa_shapes`. The field cache is engine state and the engine already answers the compiler from
  it (`js_compiled_inline`), so the record is made there, with the shape lookup in `js_shapes`
  where the shape table lives. `x64_backend` gets the two lines that read the new fact, and
  `x64_lower` the new `inputOf` argument (lane A's increment 3 also edits `x64_lower`; the
  change is one call).
- **G2** stays with increment 5a (defaults item 8).
- **Script range.** The script is `t51.js`: increment 3's verification took `t50.js` while this
  increment ran (it was `t50.js` until the merge).

## Open items

- `x64_opt` must honour `FACT_KNOWN` on `check.callee` when 5a ports it (no test is emitted).
- Sites whose receivers' shape is not hashed (dictionary-like objects) still probe when nothing
  recorded them; none on Richards.

## Verification

1 December 2026, a separate worktree (`wt/verify-f45`) at `2bbd7aca`, fresh release and dev
builds of engine and shell.

**Read against the contract and the plan.** `recordFromCache` records only what
`readFieldCachedNoting` would record from the same entries: an own key as it is, a prototype
key only while its epoch is current (so the holder is alive and the chain unchanged), with the
receivers' shape found by its version (versions are never reused, `renewVersion`; a hashed
shape, parked or not, still owns its prototype). The table owns no count, as before. It runs at
compile time only; no interpreter path changed. In the back end a read with `FACT_KNOWN` is the
known path or its exit (no general read), so every path that reaches the folded `check.callee`
carries the target's closure: when the known path is not taken (another callee test pending,
or a proven shape the method is not known for) the read jumps to its exit and the test is
unreachable. A `FACT_KNOWN` read never takes `sameAs` and leaves nothing in the held values
(`plain` needs a read list entry or a key), so no copied value reaches a folded test. Presets
are unchanged: their known path already jumped over the test. `x64_opt` compiles neither
`get.field` nor `check.callee` yet, so the fact cannot be dropped there today; the 5a entry of
`../../plan.md` now says that its `check.callee` emits no code under `FACT_KNOWN`. The fallback
in `js_compiled_inline.siteShapes` (the primary entry when the table lost the site) is still
reachable when two sites take both of a record's table slots, so it is not dead code.

**Targeted scripts** (`scratchpad`, not kept: each agrees with node 22 and, on the release
shell, across `--jit-opt=2 --jit-threshold=1` with and without `--jit-opt-stress=1,2,3` and
`--jit-reconcile-every-safepoint`, `--jit-opt=20 --jit-threshold=20`, and `--jit-opt=1
--jit-opt-stress=5 --jit-reconcile-every-safepoint`): a method two prototypes up read through
three receiver shapes, then shadowed and unshadowed on the middle prototype, replaced by a
number (the call throws), a fourth shape; recorded shapes all known, then 60 new receiver
shapes and dictionary-mode receivers; an argument that swaps the method between the read and
the call (the call runs what was read); own methods of object literals reassigned under one
shape; a method on `Object.prototype` through a class instance and a literal, then deleted;
a Proxy receiver; methods on `String.prototype` and `Array.prototype` with primitive and array
receivers across 720 sites; the read method passed as the argument, compared, and called by
`call`; the method turned into a getter by a call inside the compiled loop. The optimized code
of the first three is smaller than on the M3 shell (`aca835f`), so the new path ran. Shapes
arriving after the code is optimized for two (8 rotating) run as fast as on the M3 shell
(150 to 230 ms either way, noise). The shape-table walk does not show: 20,000 hashed shapes and
600 inlined method sites on dictionary receivers spend 9.8M instructions in `candidates` in all
at `--jit-opt=2 --jit-threshold=1`.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 117 passed, 0 failed |
| `scripts/check.py --skip-bench`, release engine | all checks passed (run before the fix; the release engine built with it is byte for byte the same, since only the JIT calls `recordFromCache`) |
| `baseline_scripts.py`, release shell | 51 scripts, thresholds 1, 5, 60, both stress modes: all agree |
| differential, all eight configurations, `--count 1500 --timeout 60` | 1500 agree, 0 mismatch; 1500 programs optimized and exited in each optimizer configuration; failed 0; inlined 735, 754, 766, 754; on the register backend 537, 562, 511, 562 functions |
| flavours `method,protos,calls,classes,instanceof`, 500 programs (seed 45045), the same eight configurations | 500 agree, 0 mismatch; 500 programs optimized in each optimizer configuration; failed 0; inlined 1,759, 1,735, 1,779, 1,735 |
| memcheck, dev shell, `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3`, `--jit-reconcile-every-safepoint`: `t51.js` and three of the scripts above | 0 errors in each of the 12 runs |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| interpreter budget against `de946cf` | worst Splay +0.37% (1,084,403,429 against 1,080,417,827); every benchmark within 0.5% (the same engine binary before and after the fix) |
| callgrind whole run against the M3 shell `aca835f` | Richards 1,678,568,028 against 1,764,294,359 (-4.86%); DeltaBlue 5,925,433,995 against 6,691,729,496 (-11.45%) |

Fixed: the own-key test in `recordFromCache` took any key with a clear top bit, which admits a
setter key (top bits 01, `fieldSetterKey`) as an own key. It now takes top bits 00, the test
`readFieldCachedNoting` makes by version. No `get_field2` site can hold a setter entry today
(they are stored under `put_field` sites only), so nothing ran differently; the record would
otherwise have named an accessor slot as a data slot. The checks in the table ran again on the
engine and shell built with the fix, except where the row says otherwise.
