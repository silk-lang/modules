# Increment 5a, first merge: the first object templates (merge M5a.0)

1 December 2026, lane A, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment 5a
("M5a.0: the first commit: `to.ref`, `check.tag`, proven and keyed `get.field`"). Design:
[`../../../designs-draft/step1-register-backend.md`](../../../designs-draft/step1-register-backend.md),
sections 5.4, 5.5 and 6.9. M5a.0 lands early so lane B's increment 4 builds on one version of
these templates; the rest of 5a (the other site forms, stores, `get.var`, `equals`, the shape
dispatch, F6, G2) follows in M5a.

## What landed

- **`jit/src/x64_opt_objects.silk`** (new): `to.ref` (`cmp tag, OBJECT; jne exit`, the result is
  the payload; no test when the operand is a `box.ref` or ssa_shapes proved an object), `check.tag`
  of any tag, and `get.field` at a site lowered against one constant key: the shape test against
  the key's version unless ssa_shapes proved the shape there (FACT_SHAPE), then the slot's two
  words into the result's place. `load64` and `loadValue` (a ValueBits from memory into a value's
  place and home) are public for lane B's element reads. `box.ref` has no code (x64_opt).
- **`x64_opt.covers(function, input, sites)`**: a `get.field` is covered when
  `ssa_shapes.keyedRead` says its site is lowered against one key (a keyed site that has not left,
  whose inline key holds one shape). `lowerOptimized` takes the function's `Shapes`;
  `supported` refuses any other field read, which covers never lets through.
- **`ssa_shapes`**: the site key rule is one function (`fieldSite`) that `analyze` and
  `keyedRead` share. `analyze` runs on the uncounted form as well and is now called before
  either backend (x64_lower): `to.ref` and `nonnull.ref` prove an object where `check.tag v, -1`
  did, the narrowings and boxes alias their operand as `retain` does, and all of them are quiet.
- **`ssa_state.through`** (a fix, below): values compared by content in the uncounted form.
- **Tests**: `jit_engine_tests.keyedFieldReadsRunOnRegisters` (keyed reads in loops, a read the
  first one proved, a chain through a field's value; then misses on shape, a number, null and a
  string field; at least three functions on the register backend), `x64_ra_tests.fieldReadsSpillNothing`,
  the calls test reads `x64_opt_objects.silk` too; new script `tests/baseline/t71.js`.
- **`engine/scripts/differential.py`**: flavour `deadlocals` (below), in the default mix at weight one.
- `optimizer.md` lists the new file.

No engine file changed, so no interpreter budget run and no ledger row.

## The deadlocals flavour, and the bug it found

The increment 3 verification found, with a generator of its own, an entry-edge guard that exited
with a wrong local; the differential had missed it in 1,500 programs (`../3/README.md`). The new
flavour builds that shape: a local dead at the loop header, or written before it is read, that
ends each turn holding the value of a live local the loop does not change (`x = a` at the end of
the turn, `y = a` before the loop), in integer code the register backend takes, with argument
types that change after the hot phase so the entry guards fail.

| Shell, seeds 50001 to 50500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | agree | mismatch |
| --- | ---: | ---: |
| M3 before its verification's fix (`~/bin/sjs-laneA-aca835f`) | 422 | 78 |
| this increment's first commit (`4bf8e90`; the branch head's shell `sjs-vf45-b` prints the same wrong value on the minimized seed 50191, so the bug is older) | 494 | 6 |
| with the fix below (`e5bcc41`) | 500 | 0 |

The six were the same ambiguity seen through a conversion. Edge unboxing gave the loop-carried
local's header parameter an unbox of `a` (`v7 = unbox.i32 v0`), while the exit slots name `a`
itself (`v0`). `ssa_state.through` matched slot values to back-edge arguments by identity, so it
found no parameter for `v0`, mapped both `x` and `y` to `v0`, and the unbox the hoist put in front
of the loop exited with `x = a` where the loop had not run and `x` was 7. Fix: in the uncounted
form `through` compares by content (`root`, through boxes, unboxes and narrowings), both when it
looks for the parameters a value is passed to and when it counts the slots holding it; such an
edge then takes no guard and the guard stays in the loop. The decision is the conservative test
again, for the reason the increment 3 verification gives. `t71.js` fails without the fix at
thresholds 1 and 5 and at `--jit-opt=20`. The fix changes no instruction count of the x20 runs
measurably (Crypto 25,251.9M before it, 25,249.6M after, a run-to-run difference: Crypto's
compiles vary between 156 and 166 on either shell, as `../3a/README.md` notes).

## Checks (light, plus the parts of 5a's full check these ops reach), on `wt/laneA`

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 119 passed, 0 failed (2 new) |
| `baseline_scripts.py`, release shell | 52 scripts (`t30` to `t42` among them) at thresholds 1, 5, 60, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: all agree |
| differential, all eight configurations, `--count 500`, seeds 1 to 500 | 500 agree; register backend in `opt` 322 compiles, `opt-eager` 341, `opt-stress` 356, `opt-reconcile` 341 |
| flavours `fields,method,protos,globals` (5a's), 500, seeds 40001 to 40500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 932 compiles (the branch head: 112), `opt-eager` 1,017, `opt-stress` 1,282, `opt-reconcile` 1,017 |
| flavour `deadlocals`, 500, seeds 50001 to 50500, the same five | 500 agree; register backend in `opt` 876 compiles |
| flavours `intloop,intnest,intbranch,intops,counters,hoists,deadlocals`, 500, seeds 60001 to 60500, the same five | 500 agree; register backend in `opt` 710 compiles |
| memcheck, dev shell at `e5bcc41`, `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: `t71.js`, the field script of the engine test, deadlocals seed 50191 | 0 errors in 9 runs |
| memcheck, dev shell at `4bf8e90` (before the fix), the same three modes: `t50.js`, the field script, a `fields` program (seed 40001) and a `deadlocals` program (seed 50001) | 0 errors in 12 runs |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| G3 | every benchmark within 0.05% of its M0 instruction count or below it (below) |

## Numbers

**Functions on the register backend** (`--jit-stats`, x20 runs at `--jit-opt=20
--jit-threshold=20`; Crypto's total varies run to run):

| benchmark | optimized-register / optimized-slots, branch head (`sjs-vf45-b`) | this increment (`e5bcc41`) |
| --- | ---: | ---: |
| richards | 0 / 13 | 0 / 13 |
| deltablue | 4 / 103 | 5 / 102 |
| crypto | 1 / 156 | 1 / 166 |
| raytrace | 0 / 130 | 1 / 129 |
| earley-boyer | 1 / 33 | 1 / 33 |
| regexp | 0 / 8 | 0 / 8 |
| splay | 0 / 44 | 0 / 44 |
| navier-stokes | 0 / 3 | 0 / 3 |

Few benchmark functions read fields without also storing, calling or testing tags, which is what
M5a adds; Richards keeps all 13 on the slot backend until then. On the 5a flavours (seeds 40001 to
40500) the register backend takes 932 compiles in `opt`, against 112 on the branch head.

**G3, by instruction count.** Whole-process callgrind of the x20 runs (the method of
`../m0/README.md`), this increment's release shell `e5bcc41` against M0's recorded counts. A
callgrind count is the reading G3's timing rule falls back on, and it does not move with the host:

| benchmark | M0 | M5a.0 | change |
| --- | ---: | ---: | ---: |
| richards | 1,763,213,080 | 1,678,643,648 | -4.80% |
| deltablue | 6,684,639,785 | 5,933,681,384 | -11.23% |
| crypto | 25,248,366,576 | 25,249,583,228 | +0.005% |
| raytrace | 21,060,701,547 | 21,037,910,639 | -0.11% |
| earley-boyer | 19,330,347,104 | 19,335,029,647 | +0.02% |
| regexp | 15,584,079,521 | 15,591,611,320 | +0.05% |
| splay | 1,773,531,279 | 1,772,678,246 | -0.05% |
| navier-stokes | 14,016,951,582 | 14,017,333,956 | +0.003% |

Every benchmark is within 0.05% of M0 or below it; Richards and DeltaBlue are below because of
F45. Against the F45 verification's counts of the branch head (`../f45/README.md`: Splay
1,772,608,994, RegExp 15,591,653,972, EarleyBoyer 19,335,068,844, NavierStokes 14,017,333,639)
this increment moves none by more than 0.004%. No G3 reading is above 5%.

**What a keyed read costs.** `len(p, n)` of the engine test (`s = s + p.x * i + p.y`): both reads
and the `to.ref` are hoisted in front of the loop, the second read's shape is proven by the first
(no test), and the loop is the integer code of increment 3. A tested read is six instructions
(`mov r11, [obj + shape]; cmp qword [r11 + version], k; jne exit; mov r11, [obj + slots]`, then
the tag word and the payload into the result's registers); a proven one is the last three.

## Decisions, and why

1. **`covers` asks ssa_shapes for the site's form before the pipeline runs.** The facts are known
   only after the uncounted pipeline, but the backend is chosen before it; the site's key (and
   whether it left) is fixed by the input, so `keyedRead` gives the answer `analyze` gives later,
   from one rule (`fieldSite`). `covers` takes the input and the sites as required parameters.
2. **A read an earlier value still holds is read again, not copied.** `analyze`'s `same` is the
   slot backend's copy from a stored slot; in the register backend the copy needs the earlier
   value live up to the read, which the allocator does not know of. Reading again is exact (the
   shape still holds) and costs three loads; load CSE is increment 4x's.
3. **`to.ref` and `check.tag` with a known tag that is not the one tested always exit** (deopt),
   as the slot backend's tag guard does, rather than leaving declined: a site that left is kept
   general by the next compile, so it does not loop.
4. **A slot word whose place is a home slot goes through xmm15**, so a field read needs no
   temporary register (r11 holds the slots' address).
5. **ssa_shapes runs on the uncounted form** rather than a second facts pass for the register
   backend: the design (5.5) expects the backend to get the facts "as today", and the counted
   pipeline never has the new operations, so its facts are unchanged.
6. **The entry-edge fix is conservative** (no guard on such an edge), as in the increment 3
   verification.

## For lane B

`x64_opt_objects.load64` and `loadValue` read words and ValueBits for any template; the calls
test's file list now has three files (add `x64_opt_elements.silk` to it). `covers` takes
`(function, input, sites)`; a covered `get.field` is a keyed one, and an element op is covered
when lane B adds it to `templated` (ssa_repr's `check.array` comes with it).
