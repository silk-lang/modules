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

## Verification

1 December 2026, a separate worktree (`wt/verify-5a0`) at `e28f434` (the branch with M5a.0 and
Step 5's R0), fresh release and dev builds of the shell; the plain configuration runs
`~/bin/engine-0b58d6a`, the engine of that tree.

**Read against the contract, the design and the plan.** M5a.0 owns `to.ref`, `check.tag` and
the proven and keyed `get.field` (plan, increment 5a), and they are there. A keyed read's
result is a held `value`: across a poll it goes to its home slot, is named in the map and
pinned (design 3.2, H3), an exit writes it through the record's entries (held mode makes the
frame's counts), and `return` adds the count the caller owns. The object it reads stays
reachable from the frame's arguments, since no covered instruction stores, calls or runs
JavaScript (a poll's slow path delivers hot functions, reconciles and calls the embedder's
interrupt callback; ssa_shapes counted a poll as changing no shape before this increment too).
`covers` (on the translated form) and `supported` (on the uncounted form) apply one rule,
`fieldSite`, to the same instruction's pc, frame, kind and the same left sites, so they
agree; a disagreement would refuse the compile, and the x20 runs refuse exactly what the
branch head refuses (1, 1, 29, 13, 1 and 8 functions on Crypto, RayTrace, EarleyBoyer,
RegExp, Splay and NavierStokes). The shape test compares `key >> 16` as a sign-extended
immediate, which `keyAt` keeps below 2^31. A read whose result nothing uses still gets a
register segment and is written there. `ssa_state.through` compared by content adds matches
only, and every added match ends in an ambiguity (no guard) or maps a slot to the parameter
that carries the same content; t71 fails on `sjs-laneA-4bf8e90` at thresholds 1, 5 and 20 and
passes after. `x64_opt_numbers.tagByte` became public with no user outside its file (lane B
owns that file in increment 4; left as it is).

**Targeted generators** (`scratchpad/step1/verify-5a0/gen`, not kept). `genfields`: integer
functions of one to three arguments and `this` with keyed reads, chains through a field's
value, early returns of string, object, double and null fields, then objects of another
order, a double or string field, an inner object of another shape, an extra first field,
dictionary mode, a getter that writes the object, frozen objects, a prototype holder and
non-objects. `genkeep`: up to ten field values of every kind held live across an integer loop
with polls (spilled when they do not fit) and chosen for the return, then the same changes
while they are live. Each program ran on node 22, the plain engine and the release shell at
`--jit-opt=20 --jit-threshold=20`, `--jit-opt=2 --jit-threshold=1` and that with
`--jit-opt-stress=1`, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`.

| Generator, programs | register-backend compiles (opt / eager / stress=3 / reconcile) | wrong |
| --- | --- | ---: |
| `genkeep`, 500 | 1,335 / 1,072 / 1,140 / 1,072 | 0 |
| `genfields`, 800 | 577 / 139 / 140 / 139 (seeds 401 to 800) | 1 (seed 169, slot backend, below) |
| `genloops` (nested loops, labeled continue and break), 400 on the shell before the fix | 731 / 717 / 711 / 715 | 7, all slot backend |
| `genloops`, 600 more on the shell with the fix | 1,088 / 1,025 / 1,018 / 1,030 | 0 |

Accessors, a named property on an array, a function's property, a class instance, an
`arguments` object, prototype holders before and after their property becomes a getter, a
frozen object, a deleted and re-added property and a Proxy, through a keyed read on the
register backend: all agree with node.

**Found and fixed: the slot backend's allocator ended a loop too early.** Seed 169 of
`genfields` printed a wrong value on the slot backend only; the base shell of the port
(`~/bin/sjs-base`) prints the same, so the fault is older than Step 1. x64_regalloc made a
value live into a loop header live to the end of the loop's last back edge in block order,
which is reverse postorder. There an outer loop whose header branches to its body first
has its back edge before the inner loop's body and back edge; the mask 0xfffff (a constant
in r15) was given up at the outer back edge, the inner loop computed `t` in r15, and the
second loop masked with `t`. `loopEndOf` now extends the end over every loop whose header lies
in the range, to a fixed point. The register backend's allocator orders each loop's blocks
together and ends it with a back edge, and the same programs agree there. The nested-loop
generator found 7 wrong programs in 400 before the fix and none in 600 after. New script
`tests/baseline/t72.js`; it fails at thresholds 1, 5 and 60 and in both stress modes without
the fix. A differential flavour with the same loop shapes did not reproduce the fault in 300
programs (the slot backend's three registers decide it), so none was added.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings (before and after the fix) |
| `silk test --timeout 900` in `jit` | 119 passed, 0 failed (before and after the fix) |
| `baseline_scripts.py`, release shell | 52 scripts before the fix, 53 with `t72` after it: all agree |
| differential, all eight configurations, `--count 1500 --timeout 60`, seeds 7001 to 8500 (before the fix) and 9001 to 10500 (after) | 1500 agree each time; register backend in `opt` 952 and 876 functions |
| flavours `fields,method,protos,globals`, 500, seeds 81001 to 81500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 950 |
| flavour `deadlocals`, 500, seeds 82001 to 82500, the same five | 500 agree; register backend in `opt` 881 |
| `differential.py --self-test` | PASS |
| memcheck, dev shell, `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3`, `--jit-reconcile-every-safepoint`: the engine test's keyed script, `t71`, a held-value script (string, object and double fields returned after their object is dropped), unused reads, a `genkeep` program; with the fix `t72` and the `genkeep` program again | 0 errors in 21 runs |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done`; register / slots as reported (Crypto 1 / 156) |

**The headline numbers again** (callgrind, whole process, x20 runs, the shell copied to
`~/bin` with a name of the length the earlier runs used):

| benchmark | report (`e5bcc41`) | this worktree before the fix | with the fix | with the fix against M0 |
| --- | ---: | ---: | ---: | ---: |
| richards | 1,678,643,648 | 1,678,643,742 | 1,678,486,340 | -4.81% |
| deltablue | 5,933,681,384 | 5,933,681,404 | 5,933,357,156 | -11.24% |
| crypto | 25,249,583,228 | 25,257,668,970 | 25,047,544,775 | -0.80% |
| raytrace | 21,037,910,639 | 21,037,910,733 | 21,037,520,542 | -0.11% |
| earley-boyer | 19,335,029,647 | 19,335,029,741 | 19,334,995,305 | +0.02% |
| regexp | 15,591,611,320 | 15,591,611,447 | 15,591,600,183 | +0.05% |
| splay | 1,772,678,246 | 1,772,678,266 | 1,772,579,852 | -0.05% |
| navier-stokes | 14,017,333,956 | 14,017,333,976 | 14,017,331,918 | +0.003% |

The report's counts hold to within 100 instructions except Crypto, whose compiles vary from
run to run (156 to 166 functions). The fix moves no benchmark up; G3 holds. No engine file
changed, so there is no budget run.

**After merging the branch again** (increment CD came in: `bd681ec`), rebuilt release shell,
plain configuration `~/bin/engine-d471964`: `silk check` in the four packages passes with no
warnings; `silk test --timeout 900` in `jit` 120 passed, 0 failed; `baseline_scripts.py` 54
scripts (with CD's `t52` and `t72`) all agree; differential, all eight configurations, 500
programs (seeds 11001 to 11500), 500 agree, register backend in `opt` 343 functions; 200 more
`genloops` programs agree. G3 against M0, callgrind of the x20 runs: Richards -7.30%,
DeltaBlue -11.34%, Crypto +0.31% (CD's compile work, `../cd/README.md`), RayTrace -0.06%,
EarleyBoyer +0.02%, RegExp +0.05%, Splay -0.04%, NavierStokes +0.003%; against MCD's own
counts no benchmark moves by more than 0.02%.
