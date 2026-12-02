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
  global; then the misses; answers are node's), `x64_opt_tests.polyProbeHashIsTheEngines`
  (named `polyProbeFindsTheEnginesEntry` until the verification: it checks the hash constants),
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

Every reading is within G3's 5%. RegExp's 2.11% is the G2 probe's (decision 6; the
verification found it is the benchmark file's path instead, see below). EarleyBoyer's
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
   primary (the interpreter does not), measured against DeltaBlue's 17.9%. (Withdrawn by the
   verification below: the 2.1% is the path of the benchmark file, not the probe. M0's own
   shell reads the same 2% more, and `baselineGetField2` the same 162M to 543M, when the file
   is read from `wt/laneA` rather than from a shorter path; with one path for both, M5a and
   M0 agree within 0.05%. No handover remains.)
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
  registers and their site's refill (`REFILL_CACHED` or `REFILL_KEYED`; the verification took
  out the kind that refilled nothing, which no caller used).

## Verification

1 and 2 December 2026, a separate worktree (`wt/verify-5a`) at `e05b2da` (the branch with M5a, the CD
verification and M4), fresh one-unit release builds of the shell and the engine and a dev build
of the shell. A first verifier started here and was stopped when the lanes were reorganized; its
fix and its logs were checked again and its runs that were cut off were run again.

**Read against the contract, the design and the plan.** Every item the plan gives 5a is there,
and F6 and G2 with them. The things the contract watches were read by hand: inline targets'
cells and exact closures are kept by the runtime for register code as for slot code
(`keepTargets`) before code that names them is placed; the watched holders of a known read are
tested in chain order, so a holder is only read while every holder before it is still watched;
every helper call is a soft safepoint whose guards leave through the spill stub, so the exit
record's homes hold the values on every way out; a counted store takes the new value's count
before it drops the old one; shape versions, atoms, memo entries and runtime identities are link
symbols. No shim, optional API or leftover was found in the increment's own code.

**The bug found, and fixed.** `cachedFieldSlot`, the register backend's read of a site cache
entry (a `get.field` whose site was kept general), compared the whole key of a prototype entry
(`version << 16 | FIELD_PROTO_KEY`) with `FIELD_PROTO_KEY >> 16 | version`, which never holds:
the prototype entry of such a site never answered in compiled code. The read was still right,
because the miss went on to the G2 probe, which found the polyFields entry and wrote the site's
entry again (moving the old one to its spare slot) on every read. The compare now shifts the key
as `js_vm_property_ops.readFieldCachedAt` and the slot backend's `cachedFieldSlot` do. Whole runs
(callgrind, x20, the branch head against the fixed shell): DeltaBlue 5,407,534,431 to
5,315,594,034 (-1.70%), all of it in compiled code (931.4M to 839.4M), with `jitGetField`
unchanged at 99,661,468. Richards, Splay, RegExp, EarleyBoyer, RayTrace and NavierStokes move by
less than 500 instructions. Crypto's two readings on each shell differed by 1.4% (13,937.8M and
13,976.0M against 14,132.4M and 14,170.2M), all of it compiler work (182M), but that is Crypto's
run-to-run variation, not the fix: the number of functions it optimizes is 157, 161 or 167 from
run to run on the branch head and on the fixed shell alike. No test or script can tell the two
apart by output; the callgrind reading above is what shows it.

Also from the first verifier, checked and kept: `polyProbe` no longer has a refill kind that
refills nothing (no caller used it; an unknown kind traps), the test
`polyProbeFindsTheEnginesEntry` is renamed `polyProbeHashIsTheEngines` with a comment that says
it checks the hash constants, not the emitted code, and the doc comment of `ownedCells` is back
above that function (it sat above `identitiesOf`).

**RegExp's 2.1% is the benchmark file's path.** The note attributes RegExp's +2.11% against M0
to the G2 probe's spare entry (decision 6). It does not reproduce: the same shell (`04d6643`)
reads 15,590.6M with the x20 file under `wt/verify-5a` and 15,956.2M (with `--jit-stats`) under
`wt/laneA`, and M0's own shell (`025179d`) reads 15,627.7M and 15,949.3M the same two ways
(`--jit-stats` on both). `baselineGetField2` moves with the path, not with the shell: 162.7M and
543.3M for M0, 160.5M and 541.6M for M5a, the 162M to 542M the note gives as the probe's cost.
The path changes what the runtime allocates before the benchmark's code, so its bytecode sits
at other addresses; the site cache is indexed by the low twelve bits of a site's address, which
fits hot sites that share an entry under one path and not the other (not traced further). With one path for both shells,
M5a and M0 agree within 0.05%. DeltaBlue moves with the path too (M0's shell reads 7,860.0M
under `wt/verify-5a` against its recorded 6,684.6M), while Richards (1,763.2M) and EarleyBoyer
(19,331.0M) read M0's recorded counts; EarleyBoyer's +0.36% is real. Handover to whoever runs
G3 next: run M0's shell beside the new one on the same file path, as the CD verification
did for other reasons, rather than comparing with the recorded counts.

**Targeted generators** (`scratchpad/step1/verify-5a/gen` and `v2`, not kept), each program run
on the interpreter and at `--jit-opt=20 --jit-threshold=20`, `--jit-opt=2 --jit-threshold=1`
plain, with `--jit-opt-stress=3` and with `--jit-reconcile-every-safepoint`:

| Generator, programs | shell | register / slot compiles in `opt` | wrong |
| --- | --- | ---: | ---: |
| `gen5a` (call-free kernels: reads and stores in every site form, megamorphic sites to the probe, getters that change the receiver's shape inside a helper call, displaced last references, globals, captured variables, equality, optref lists, F6 tests, inlined methods that exit part way; then types, shapes and prototypes change, objects freeze), 2,500 | branch head | 19,627 / 41,144 | 0 |
| the same, 500 | fixed | 3,756 / 11,225 | 0 |
| `gen5b` (shape dispatch over 1 to 4 classes, inlined bodies that read, write, read globals and captured variables and fail a guard part way with the caller's values live), 500 | fixed | 4,089 / 6,131 | 0 |
| `genproto` (reads of properties held by prototypes at depth 1 to 3 over several receiver shapes; then the holder's value changes, the property is shadowed, deleted, made a getter, prototypes swapped or frozen, exotic receivers), 600 | fixed | 2,982 / 7,854 | 0 |
| `genproto2` (the same with six to ten phases that alternate one and many shapes, so sites are kept general and read through the site cache, the fixed path), 600 | fixed | 3,274 / 10,785 | 0 |
| `gendisp` (stores that drop the last count of an object the frame still holds from an earlier read, loops with polls between, then reads of it), 600 | fixed | 2,723 / 8,634 | 0 |

**Checks on the fixed tree.**

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 124 passed, 0 failed |
| `baseline_scripts.py`, release shell | 57 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| `regexp_scripts.py` | 7 scripts, both configurations: all agree |
| differential, eight configurations, 1,500 programs, seeds 93001 to 94500, timeout 60 | 1,500 agree, baseline endings all ok; register backend in `opt` 3,202 compiles, `opt-eager` 4,703, `opt-stress` 6,016, `opt-reconcile` 4,703 |
| flavours `fields,method,protos,globals`, 500, seeds 45001 to 45500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 2,523 compiles |
| memcheck, dev shell, `--jit-opt=2 --jit-threshold=1`, plain and both stress modes: `t73.js`, two `genproto2` and two `gendisp` programs | 0 errors in 15 runs |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |

**Functions on the register backend** (fixed shell, x20 runs), optimized-register /
optimized-slots: richards 2 / 12, deltablue 21 / 90, crypto 13 / 154, raytrace 17 / 118,
earley-boyer 4 / 30, regexp 0 / 8, splay 2 / 42, navier-stokes 0 / 3 (with M4's ops; the note's
table is M5a's alone).

**The headline, measured again.** G2: DeltaBlue's `jitGetField`, inclusive, on the note's shell
`04d6643` (x20, `--jit-stats`): 99,460,514 instructions against the note's 99,459,960, and the
whole run 5,493.2M against 5,488.6M. On the branch head and on the fixed shell it reads
99,661,468: under the 100M bound, by 0.3%.

**G3 on the fixed shell** (whole-process callgrind of the x20 runs, file under `wt/verify-5a`),
against M0's recorded counts: Richards -7.22%, DeltaBlue -20.48%, Crypto -44.03%, RayTrace
-0.60%, EarleyBoyer +0.37%, RegExp +0.05%, Splay +0.01%, NavierStokes +0.00%.

**Interpreter budget.** `SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions`,
measure lock and both build slots held, the reference against the branch head's engine
(`e05b2da`; the fix changes no engine file and the fixed tree's engine is the same binary):
Richards -0.19%, DeltaBlue -3.06%, Crypto +0.12%, RayTrace -0.38%, EarleyBoyer +0.32%,
RegExp +0.18%, Splay +0.37%, NavierStokes +0.18%. Within 0.5% on all eight; Splay is still the
worst.

**After merging Step 5 R1** (`ce23b53`, regexp engine files), rebuilt at `13f0d8e`: `silk check`
in the four packages pass, `silk test` in `jit` 124 passed, `baseline_scripts.py` 57 scripts and
`regexp_scripts.py` 7 scripts agree, differential over the eight configurations, 500 programs,
seeds 95001 to 95500, all agree (register backend 1,174 compiles in `opt`). G3 on that shell
against M0's recorded counts: Richards -7.22%, DeltaBlue -20.48%, Crypto -44.04%, RayTrace
-0.84%, EarleyBoyer +0.37%, RegExp +0.73% (R1's own reading is +0.73%), Splay +0.01%,
NavierStokes +0.00%.

**A second bug, outside 5a, found after merging Step 5 R2** (`c4ac276`): the differential's seed
96056 crashed under `--jit-opt-stress=3` (SIGSEGV). Its program is one loop, `t === b` over a
number that the stress exits turn into a double. The register allocator hinted a `value` block
parameter's general register units with the register of the `box.f64` feeding it, by number,
though that register was XMM5: the parameter got rbp, and the return read the frame through it.
It reproduces on every shell from M4 (`a73ceff`) on and on none before (M5a's `04d6643`
included), since increment 4 brought doubles into register code. Fixed here as 39b1c1a4 (a hint
only from a unit of the same class), and in the meantime by the increment 4 verification
(`f4cb1f3`) with the same change; the merge kept the branch's version of `x64_ra.silk` and this
verification's tests: `x64_ra_tests`' property check now fails on a word in a register the
allocator does not hand out for its class, `boxedDoublesHintNoGeneralRegister` (fourteen live
doubles boxed into `value` parameters, which handed out rsp, rbp, r11, r12 and r13 before the
fix), and script `t78.js` (the seed's program and a variant; it crashes the shells from M4 on
under `--jit-opt-stress=3`). Checks on the shell with 39b1c1a4: `silk test` in `jit` 129 passed;
`baseline_scripts.py` 58 scripts and `regexp_scripts.py` 7 agree; seed 96056 passes; differential
over the eight configurations, 1,500 programs, seeds 96001 to 97500, timeout 60, all agree;
`gen5a` 500 and `genproto2` 300 programs, none wrong; memcheck on a dev shell of the script,
`t73.js` and `t75.js`, plain and both stress modes, 0 errors in 9 runs; G3 moved by less than
0.01% on seven of eight against the R1 merge's shell, and Crypto (13,939.3M against
14,127.8M) within its run-to-run variation.

**After merging the increment 4 verification, the known-read fix and F3** (`70ad46f`, rebuilt):
`silk check` in the four packages pass, `silk test` in `jit` 130 passed, `baseline_scripts.py`
60 scripts and `regexp_scripts.py` 7 agree, seed 96056 passes, differential over the eight
configurations, 500 programs, seeds 98001 to 98500, all agree (register backend 1,128 compiles
in `opt`), the eight x20 runs print `done` (register / slots: richards 2 / 12, deltablue 21 /
90, crypto 13 / 154, raytrace 17 / 118, earley-boyer 4 / 30, regexp 0 / 8, splay 2 / 42,
navier-stokes 0 / 3). G3 against M0's recorded counts: Richards -9.28%, DeltaBlue -25.32%,
Crypto -44.63%, RayTrace -0.84%, EarleyBoyer +0.37%, RegExp +0.74%, Splay +0.02%,
NavierStokes +0.00%. The budget is not run again: this verification changes no engine file,
and the merged engine is the branch's, whose budget F3 and its verification measured.

**After merging F2 and the known-read verification** (`8391445`, rebuilt): `silk check` in the
four packages pass (`engine` was killed for memory once beside a build and passed alone),
`silk test` in `jit` 130 passed, `baseline_scripts.py` 61 scripts and `regexp_scripts.py` 7
agree, seed 96056 passes, differential over the eight configurations, 500 programs, seeds 99001
to 99500, all agree (register backend 1,074 compiles in `opt`), the eight x20 runs print `done`
(the register counts above, Crypto 12 / 145 on this run). G3 against M0's recorded counts:
Richards -9.28%, DeltaBlue -26.35%, Crypto -43.82%, RayTrace -0.83%, EarleyBoyer +0.37%,
RegExp +0.77%, Splay -0.00%, NavierStokes +0.01%.

**After merging increment 5b** (`f4240a1`, rebuilt): `silk check` in the four packages pass,
`silk test` in `jit` 131 passed, `baseline_scripts.py` 78 scripts and `regexp_scripts.py` 7
agree, seed 96056 passes, differential over the eight configurations, 500 programs, seeds
99601 to 100100, all agree (register backend 3,166 compiles in `opt`), the eight x20 runs print
`done`. G3 against M0's recorded counts: Richards -21.13%, DeltaBlue -24.38%, Crypto -44.83%,
RayTrace +3.17%, EarleyBoyer +4.56%, RegExp +0.77%, **Splay +13.11%**, NavierStokes +0.01%.
Splay's is not this verification's: the branch's own shell with 5b and F2 (`6e35438`) reads
2,006.1M here too, 5b before F2 (`c110e4f`) 1,800.2M and F2 before 5b (`8391445`) 1,773.5M. With
both, Splay optimizes 13 functions instead of 44, and 8 compiles are refused by the SSA
verifier ("operand or result types do not fit the instruction", before the backend), so its hot
code runs in baseline code (`noteSiteShape`, `refillFieldKey`, `baselineGetField` +170M). Handed
to the owners of 5b and F2; G3 fails on the branch until it is fixed.

**After merging the R1 verification** (`0943299`, regexp engine files; rebuilt): the light check
again, all pass (131 tests, 78 and 7 scripts, seed 96056, differential 500, seeds 100201 to
100700, all agree; x20 runs print `done`); RegExp and Splay read the same counts as at `f4240a1`.
