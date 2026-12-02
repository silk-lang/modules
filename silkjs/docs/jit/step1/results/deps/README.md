# Repeated `check.deps`: one test where fold and watches meet, none after stores that cannot end a watch

2 December 2026, lane B (remote machine), for Julia. Handover 1 after increment 4x, on top of
`d241361`. Design: the step 1 design, section 3.7 (a paragraph added with this change).

## What was wrong

Richards' function 9 (the scheduler loop) ran 19.30 `check.deps` per iteration at `d241361`,
against 2.5 at M5b. Two causes:

- **Pairs.** `ssa_consts.fold` places a `check.deps` (F1); `ssa_consts.watches` runs after it
  (F2) and places its own. A `check.deps` has an exit and ends nothing, so it "anchored" a test,
  and `watches` put a second one right in front of `fold`'s. 132 static tests in function 9, 66
  of them pairs.
- **Stores.** Every `put.field` counted as something that can end a watch, so every store between
  two known reads was followed by a test. Only the helper (`js_compiled_objects.writeField`) can
  store into a watched prototype.

## What changed

- **`ssa_consts.walk`** is the one forward walk shared by `placements` (placing, before the backend
  chooses forms) and the new `tests` (judging, in the register backend). A `check.deps` already in
  the code counts as a test, so `watches` places nothing in front of `fold`'s.
- **`ssa_consts.ends(inst, store)`**: a `put.field` ends a watch only when it takes its helper.
  Placing, every `put.field` may (the forms are not chosen yet). Judging, `x64_opt` builds the list
  from `x64_opt_objects.storeCalls`, true only for `WRITE_GENERAL`.
- **`x64_opt`** lowers a `check.deps` to nothing when `tests` says no instruction that can end a
  watch came after the last test on any path to it. The instruction stays in the SSA; only its
  code goes, so the exits and the verifier see the same function.

## Decisions

- **Keyed and site stores need no test after them.** They store only into an object whose shape
  is the key or one of the shapes the site recorded, and leave on any other. Watching a prototype
  gives it a shape of its own with a new version (`js_compiled_inline.watchHolder`), which no key
  or recorded shape names. A store that reached that prototype through the helper since has ended
  the watch, and a prototype is watched once. So a keyed or site store cannot end a watch.
- **Judged in the backend, not dropped from the SSA.** Which `put.field`s call their helper is
  known only once `x64_opt_objects` picks forms; doing it in lowering keeps one SSA for both
  backends and needs no new pass or op.
- **The engine test for the k case was not kept.** In `jit_engine_tests` the optimizer did not
  reliably compile the function under test, so the test could pass without checking anything. The
  baseline script `t80` covers the same cases, at thresholds 1, 5 and 60 and in both stress modes.

## Measurements

Function 9 per schedule-loop iteration (`opclass.py --iters 3830889 --region 8`), callgrind:

| | `d241361` | pairs fixed | pairs and stores fixed |
| --- | ---: | ---: | ---: |
| function 9, instructions per iteration | 246.9 | 237.0 | 229.2 |
| `check.deps` per iteration | 19.30 (132 static) | 9.65 (66 static) | 2.00 (66 static, 16 emit a test) |
| optimized code Ir | 945,658,222 | 908,012,764 | 878,039,854 |
| whole run Ir | 1,508,397,052 | 1,457,701,856 | 1,425,943,619 |

G3 (callgrind, eight benchmarks at x20), against M0 and against `fafa985` (4x):

| benchmark | M0 | this change | vs M0 | vs 4x |
| --- | ---: | ---: | ---: | ---: |
| richards | 1,763,211,847 | 1,325,276,528 | -24.84% | -10.13% |
| deltablue | 6,684,637,029 | 4,974,522,177 | -25.58% | -1.57% |
| crypto | 25,085,530,475 | 12,732,074,726 | -49.25% | -1.95% |
| raytrace | 21,060,708,645 | 21,549,880,093 | +2.32% | -0.02% |
| earley-boyer | 19,330,369,824 | 20,216,855,959 | +4.59% | +0.02% |
| regexp | 15,906,180,716 | 15,702,996,019 | -1.28% | -0.00% |
| splay | 1,773,527,491 | 1,805,502,561 | +1.80% | +0.09% |
| navier-stokes | 14,016,974,411 | 14,017,713,628 | +0.01% | -0.00% |

No engine file changed, so the interpreter rule does not apply.

## Tests and checks

- `ssa_tests`: `describeConstants` and `expectConstants` take `known`, which runs `watches` after
  `fold`. A read across a call with a constant global and a known read now gives one test
  (`tests 1`); it gave `tests 2` before the fix.
- `tests/baseline/t80.js` (new): a known read, then a store into the class's own prototype by the
  keyed form, the site form, an add, an inlined prototype method's store, in a loop, and a call that
  replaces the method or writes a constant global. Each read after must see the new value.
- `scripts/gen_watches.py` (new; `gen_calls.py` now takes a generator class): programs with known
  method reads and every store kind between them, warmed on ordinary objects, then handed a
  prototype by a store, a getter or `defineProperty`. On `sjs-laneB-b26e13b` (before the F2
  verifier fix) it finds the old bug in 6 of 200 programs.
- Results on this change:
  - `silk test` in jit: 135 passed, 0 failed.
  - baseline scripts: 82 scripts agree at thresholds 1, 5, 60 and in both stress modes.
  - differential, 8 configurations x 1500 (seed 72001): 1500 agree.
  - flavours protos, method, globals, writes x 1500 (seed 73001): 1500 agree.
  - `gen_watches` 1500 programs: 0 failed (18917 register compiles).
  - `gen_calls` 300 programs: 0 failed.
  - memcheck of `t80` in the dev shell, plain and both stress modes: 0 errors.

After merging the branch (item 3c, R3, then the 4x verification), on the rebuilt shell:

- `silk test` in jit: 145 passed, 0 failed.
- baseline scripts: 84 scripts agree (t103 included).
- differential, 8 configurations x 500 (seed 74001): 500 agree; flavours x 500 (seed 75001): 500 agree.
- `gen_watches` 300 programs (seeds 2001 to 2300): 0 failed.
