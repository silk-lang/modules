# Increment 5a: the Richards op set without calls (merge M5a)

1 December 2026, lane A, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment
5a (the rest after M5a.0). Design:
[`../../../designs-draft/step1-register-backend.md`](../../../designs-draft/step1-register-backend.md),
sections 3.1 to 3.5, 6.7 to 6.9. Guard study:
[`../../../step05/guards/README.md`](../../../step05/guards/README.md) (F6, and section 5 for
G2). G2 is 5a's by [`../../defaults.md`](../../defaults.md), item 8.

## What landed

- **`jit/src/x64_opt_objects.silk`**: templates for `check.shape`, `get.field` and `put.field`
  in every site form (one key; the shapes a site recorded, with the helper behind a site that
  left; a site's inline key and the runtime's site cache, with the helper behind them; known
  method reads, `knownOne`; adds in place), `tag.is`, `get.var` (owned cells of exact inlined
  bodies by address, a closure's cell inline as baseline code reads it, else the helper),
  `equals` (answered in place, the helper behind), `atom.value`, `box.bool`, `unbox.bool`,
  `check.callee` (no code under FACT_KNOWN, F5), `is.callee`, `inline.frame` and the shape
  dispatch (`knownArms`, `armEntry`). Also the `optref` family that ssa_repr makes after
  `covers` has chosen the backend (`to.optref`, `nonnull.ref`, `is.null`, `box.optref`):
  without them a covered function with a `link`-style local was refused outright. A test a
  branch reads (`tag.is`, `is.callee`, `equals`, `is.null`) is that branch's flags.
- **Stores are counted** (design 3.1): +1 on the stored value when it is a heap reference,
  then the old value's words, the new ones in place, and -1 on the old value; a count that
  reaches zero goes to `jitDisplaced` by a leaf call out of line that saves the live
  caller-saved registers (`x64_opt.displaced`).
- **Helper calls** are soft safepoints out of line (`x64_opt.spill`, `softCall`):
  live registers to their homes, pins, the frame linked with a map that names the homes and
  the outgoing cells, the call (`x64_safepoints.callOut` with the new `Target.Helper`), unlink,
  unpins, the caller-saved registers restored. A guard of an instruction with such a
  safepoint leaves through a stub that stores the live registers to their homes first
  (`OUT_SPILL`), so its exit record names the homes on every way out. Reads ask the helpers
  for a borrowed answer (the frame holds what it reads without a count); `atom.value`'s owned
  answer is adopted. With `--jit-reconcile-every-safepoint` a helper's safepoint first polls
  with a reconcile (`pollCall`, shared with the poll's slow path).
- **Frame**: from rsp up, the outgoing cells of a helper call, the realm and status words,
  the CompiledFrames a helper is passed (the function's own, one per inline target), the save
  area of main-path leaf calls, the home slots, then the area for exits that leave inlined
  bodies (each area only when the function needs it; integer code keeps its frame of M3).
- **Exits that leave inlined bodies part way through** are taken (`x64_exits.emit` gets the
  leave area). Polls and calls inside bodies still keep a function on the slot backend (5b).
- **Runtime identities through the link table** (contract 3): inline targets' cells, code,
  exact closures, watched holders and owned variable cells (`LINK_FUNCTION_CELL`,
  `LINK_FUNCTION_CODE`, `LINK_OBJECT`, `LINK_VAR_CELL`), shape versions (`LINK_SHAPE_VERSION`,
  which also replaces M5a.0's raw version immediates in keyed reads), atoms (`LINK_ATOM`) and
  memo entries (`LINK_MEMO_SLOT`). `jit_runtime.identitiesOf` gives the compile what it sees
  (`x64_opt.Identities`); `keepTargets` keeps what the code names for either backend (one
  function where the slot path had its own loop).
- **F6** (`readSlot`, `fusible`): a `to.ref`, `unbox.i32` or `unbox.bool` of the value a keyed
  or single-path site read just produced, read by nothing else, compares the tag byte in
  memory and loads only the payload into the test's result; the test's way out loads the value
  first.
- **G2** (`polyProbe`): a general field read in the function's own code (not in an inlined
  body, `probes`) reads, before the helper, what `js_vm_property_ops.refillFieldCached` and
  `refillFieldKey` read: a cached site's spare entry, then the runtime's polyFields entry for an
  ordinary object (its own slot, POLY_OWN, or a prototype's while the entry's epoch is the
  runtime's, POLY_PROTO). When polyFields answers, the probe refills the site as they refill it:
  a cached site's entry (the site's own entry moving to its spare first) or a keyed site's
  inline key. One emitter, called by both backends' general reads (DeltaBlue's `c.execute`
  site is in slot code until 5b). The engine's `FieldLayout` gives the table's layout and hash
  and the cache entry's other keys and spare distance; `js_core_types` names the hash's three
  constants that `polyFieldIndex` uses and `FIELD_SPARE`, which `fieldSpareIndex` uses.
- **Tests**: `jit_engine_tests.objectTemplatesRunOnRegisters` (a list walked to null, stores and
  adds, a read over two shapes, an inlined method, tag tests, equality, string constants, a
  global; then the misses; answers are node's), `x64_opt_tests.polyProbeFindsTheEnginesEntry`,
  script `tests/baseline/t73.js` (every form, then what its guards did not expect; the 5a.0
  verification took `t72`).

## Checks (full level, engine files changed), on `wt/laneA`

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 122 passed, 0 failed (2 new) |
| `scripts/check.py` in `engine` (entry points, native suite, upstream and SilkJS scripts, images, benchmark outputs, plain against observed) | all pass; the native suite (580 tests) passed on its own run, holding both build slots, after the first run's compiler was killed by the memory limit while another lane built |
| `baseline_scripts.py`, release shell | 55 scripts at thresholds 1, 5, 60, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: all agree |
| `t30` to `t42` under the four optimizer configurations of `differential.py` (`opt`, `opt-eager`, `opt-stress`, `opt-reconcile`) against the interpreter | 52 runs, all agree |
| `regexp_scripts.py` (with R0's rewritten `patched.js`) | 7 scripts, both configurations: all agree |
| differential, all eight configurations, `--count 1500 --timeout 60`, seeds 1 to 1500 | 1500 agree, baseline endings all ok; register backend in `opt` 2,111 compiles, `opt-eager` 3,426, `opt-stress` 3,930, `opt-reconcile` 3,426 |
| flavours `fields,method,protos,globals`, 500, seeds 40001 to 40500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 1,916 compiles (M5a.0: 932), `opt-eager` 2,503, `opt-stress` 3,103, `opt-reconcile` 2,503 |
| memcheck, dev shell, `t73.js` at `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint` | 0 errors in 3 runs, output equal to the release shell's |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| G2: DeltaBlue's `jitGetField`, inclusive (callgrind, x20 run) | 99,459,960 instructions, under 100M (the branch head: 1,031.6M) |
| G3 | every benchmark within 5% of M0; RegExp +2.11% the largest (below) |
| interpreter budget (`bcc8ce7`, the final engine) | within 0.5% on all eight; worst Splay +0.37% against `de946cf`, as before (below) |

## Numbers

**Functions on the register backend** (`--jit-stats`, x20 runs at `--jit-opt=20
--jit-threshold=20`; Crypto's total varies run to run):

| benchmark | optimized-register / optimized-slots, M5a.0 (`e5bcc41`) | M5a (`04d6643`) |
| --- | ---: | ---: |
| richards | 0 / 13 | 2 / 12 |
| deltablue | 5 / 102 | 18 / 93 |
| crypto | 1 / 166 | 1 / 166 |
| raytrace | 1 / 129 | 8 / 127 |
| earley-boyer | 1 / 33 | 4 / 30 |
| regexp | 0 / 8 | 0 / 8 |
| splay | 0 / 44 | 2 / 42 |
| navier-stokes | 0 / 3 | 0 / 3 |

What keeps the rest on the slot backend is calls (5b's), polls or calls inside inlined bodies,
field reads that step, and element ops (lane B's). Richards' functions that call stay on the
slot backend until then.

**Richards' optimized code** (informational, callgrind of the x20 run with `--jit-dump`,
attributed by `breakdown.py` of the evidence tools): 1,385,850,448 instructions in optimized
code of 1,713,091,092 for the process (80.9%); increment CD's reading with the same tools
(`../cd/breakdown-richards-after.txt`) was 1,385,994,232. The hot loop is still slot code until
5b; `get.field` is 39.6% of the optimized instructions and `put.field` 18.2%.

**G2.** DeltaBlue's `jitGetField`, inclusive of what it calls, fell from 1,031,602,524
instructions (the branch head before this increment, `bd681ec`, x20 run with `--jit-dump`) to
99,459,960 (x20 run, G3's method); the whole run from 5,933.7M (M5a.0) to 5,488.6M. What the
probe costs and the designs it was chosen from are in decision 6.

**F6.** `f(a, b, n)` reading `o.inner.v + o.k` with `o` alternating between two objects of one
shape (`(s + o.inner.v + o.k) | 0`), by the difference of callgrind counts at n = 1,000,000 and
2,000,000: 46.51 instructions per iteration on M5a.0, 45.51 on M5a. The `unbox.i32` of `v` is
fused into its read (a tag byte compare in memory and a 32-bit payload load); `k`'s read is not,
because the `add.i32` exit after it names the boxed value (decision 10).

**G3, by instruction count.** Whole-process callgrind of the x20 runs (the method of
`../m0/README.md`), this increment's release shell `04d6643` against M0's recorded counts:

| benchmark | M0 | M5a | change |
| --- | ---: | ---: | ---: |
| richards | 1,763,213,080 | 1,635,830,961 | -7.22% |
| deltablue | 6,684,639,785 | 5,488,603,821 | -17.89% |
| crypto | 25,248,366,576 | 25,142,571,818 | -0.42% |
| raytrace | 21,060,701,547 | 21,052,161,873 | -0.04% |
| earley-boyer | 19,330,347,104 | 19,400,018,142 | +0.36% |
| regexp | 15,584,079,521 | 15,912,600,483 | +2.11% |
| splay | 1,773,531,279 | 1,773,523,173 | -0.00% |
| navier-stokes | 14,016,951,582 | 14,017,386,225 | +0.00% |

Every reading is within G3's 5%. RegExp's 2.11% is the G2 probe's (decision 6). EarleyBoyer's
0.36% (65M instructions) is in one region of compiled code (+64M) and was the same with the
probe at no site of EarleyBoyer's hot code (19,399.8M on an intermediate build that probed only
at sites that left), so it is the code of the functions that moved to the register backend
(1 to 4) or of their callers; not traced further in this increment.


## Interpreter budget

`SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions` on a quiet host (measure lock
and both build slots held), one-unit release engines from `~/bin`: the reference, the branch
head's engine (`d471964`, unchanged up to `88d5d7d`) and this increment's (`bcc8ce7`; no engine
file changed after it).

| benchmark | de946cf | branch head d471964 | M5a bcc8ce7 | M5a / de946cf | M5a / head |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 515,947,424 | 514,988,435 | 514,988,435 | -0.19% | +0.000% |
| deltablue | 730,285,607 | 707,916,731 | 707,916,731 | -3.06% | +0.000% |
| crypto | 3,160,710,726 | 3,164,533,625 | 3,164,984,802 | +0.14% | +0.014% |
| raytrace | 1,051,012,817 | 1,048,023,880 | 1,048,023,880 | -0.28% | +0.000% |
| earley-boyer | 1,072,571,140 | 1,075,958,183 | 1,075,958,183 | +0.32% | +0.000% |
| regexp | 1,165,541,333 | 1,167,660,050 | 1,167,660,050 | +0.18% | +0.000% |
| splay | 1,080,417,227 | 1,084,403,515 | 1,084,403,515 | +0.37% | +0.000% |
| navier-stokes | 1,138,502,084 | 1,140,545,763 | 1,140,545,763 | +0.18% | +0.000% |

The engine change is the compiler's view (`FieldLayout`) and four named constants; the
interpreter runs the same instructions. Crypto's 0.014% is its run-to-run variation: the reference
engine itself reads 3,160,891,788 in increment CD's table and 3,160,710,726 here. No field joins
`CompiledTable`, `RuntimeState`, `BaselineFrame` or `FunctionBytecode` (`../ledger.md`).

## Decisions, and why

1. **Every helper call is a soft safepoint, also the two on a main path** (`atom.value`, a
   `get.var` that is not inline), where the design names hard ones. One call mechanism until
   5b's calls bring hard safepoints (and the allocator's segments around them into use);
   those two paths are cold, and a soft safepoint keeps every register's value. 5b can move
   them to hard safepoints with its call template if a profile asks for it.
2. **Reads ask the helpers for borrowed answers** (`get_field`'s borrowed bit, `get_var`'s):
   the uncounted frame holds what an inline read gives it without a count, so the helper's
   answer is the same thing and needs no adoption. `atom.value` has no borrowed form; its
   answer is adopted (-1, `jitDisplaced` at zero).
3. **Exits that leave inlined bodies are taken in 5a** (the plan lists them under 5b):
   `inline.frame`, the callee tests and the shape dispatch mean nothing on a backend that
   refuses every inlined body with a guard, and the exit format and stubs were already
   shared. What stays for 5b is what needs body records: a poll or a call inside a body.
4. **A helper call or a variable read in the body of an inline target that is not exact keeps
   the function on the slot backend** (`covers`, `x64_opt_objects.needsFrame`): such a body's
   CompiledFrame needs its closure, which the uncounted form does not keep alive up to the
   call (`inline.frame` is its last reader). Exact targets, the common case, name their
   closure as a link-time constant.
5. **G2 sits in one emitter that both backends call.** The plan puts the probe in 5a's
   templates; DeltaBlue's site (`Plan.execute`'s `c.execute`, kept general after two deopts)
   is in a function with calls, which stays on the slot backend until 5b. A second copy for
   the slot backend would be duplication; one emitter with the registers as parameters is
   not, and goes on serving the register backend when the slot backend is deleted. The probe
   takes ordinary objects only (an exotic one, a getter or an absent property goes on to the
   helper), which is what the refill answers fastest.
6. **The probe reads what the interpreter's refill reads, refills as it refills, and runs in the
   function's own code only.** Four designs were measured (whole-process callgrind of the x20
   runs). Probing every general read without a refill cost RegExp 2.1% and EarleyBoyer 0.4%
   against the branch head. Probing only sites that left compiled code before left DeltaBlue's
   `jitGetField` at 908M instructions. Refilling the site on every answer from polyFields, with
   no spare entry read, brought RegExp back to the branch head's count but left DeltaBlue at
   6,076.7M (its megamorphic sites move entries between primary and spare on every read). The
   interpreter's order (the spare entry, whose answer refills nothing, then polyFields with a
   refill) gives DeltaBlue 5,488.6M and `jitGetField` 99.5M, under the G2 bound, and costs
   RegExp 2.1% against M0 (15,912.6M against 15,584.1M; G3 allows 5%). That cost is in
   baseline code of the same sites, whose `baselineGetField2` calls rise from 1.51M to 4.98M
   (162M to 542M instructions): since the refill-everywhere design did not have it, it comes
   with the spare entry's answers, which leave the primary entry with the other shape that
   baseline code tests inline. Probing in inlined bodies is left out: such a site is also its
   callee's own, and baseline code of the callee reads the same cache entries; leaving it to
   the helper moved every count by 0.06% or less, each down or unchanged. Handover to whoever
   takes G3 next: to take RegExp's 2.1% back, a spare entry's answer can swap it with the
   primary (the interpreter does not), measured against DeltaBlue's 17.9%.
7. **Shape versions and atoms are link symbols** in every template, M5a.0's keyed read
   included (contract 3 forbids raw versions in `x64_opt`; M5a.0 had them). An atom the probe
   needs in a register is loaded by `movSymbol`, an `Absolute64` relocation whose value is the
   atom's number; the compare against the entry uses `Value32`.
8. **The runtime identities come into the compile** (`x64_opt.Identities`, built by
   `jit_runtime.identitiesOf` for every candidate target) rather than being filled in after
   it: `link.bind` takes a symbol and its value together. The runtime keeps the cells and
   exact closures of every inline target of register code as it does for slot code
   (`keepTargets`), and refuses the code when it cannot.
9. **The `optref` family is templated** although the plan's list does not name it: ssa_repr
   makes those ops in the uncounted form after `covers` has picked the backend, so a covered
   function with an `optref` local was refused outright before (M5a.0 too).
10. **F6 applies where the read's value has no other reader** but the fused test and its exit.
   Where a later exit still names the boxed field value (an `add.i32` whose exit holds the
   field value on the operand stack), the tag word is loaded anyway and the fusion would save
   nothing. Handover to ssa_repr (lane B): an exit dominated by `unbox.i32 v` can name
   `box.i32` of the unbox instead of v, which frees v and lets F6 fuse those tests too.
11. **A store the helper declines exits** (`WRITE_NEEDS_ROOM` included), and field reads that
    step (FIELD_STEPS) keep their function on the slot backend: steps are 5b's.
12. **`--jit-reconcile-every-safepoint` covers helper safepoints**, by a poll that reconciles
    before the helper (as the poll's slow path does): the configuration then tests every
    safepoint the backend has, not only polls.

## For lane B

- `x64_opt.needsOf` takes the shapes (`needsOf(function, shapes)`): a field read's temps and
  safepoint depend on its site's form. Tests that allocate for field code use
  `ssa_tests.uncountedForBackend`, which returns the function with the shapes `ssa_shapes.analyze`
  gives it.
- A template that calls a helper uses `o.spillForHelper` and `o.softCall` (the frame's outgoing
  cells, `CELL_A` up, and the status word); a guard of such an instruction gets its exit from
  `o.deopt`, which routes it through the spill stub. Code out of line goes through `o.later`
  (`Out` gains `what`, `reg` and `disp` for the leaf calls and the fused tests).
- `lower.lowerOnFrame` takes `Identities` after the targets; a new link symbol kind for an
  identity the runtime gives goes into `x64_opt.Identities` and `jit_runtime.identitiesOf`.
- Element ops that read a field site's cache can use `x64_opt_objects.polyProbe` with their own
  registers (`Refill { kind: 0, .. }` refills nothing).
