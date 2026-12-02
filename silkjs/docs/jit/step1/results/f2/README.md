# Increment F2: prototype watches as code dependencies (merge MF2)

2 December 2026, lane B (remote machine), for Julia. Plan: [`../../plan.md`](../../plan.md),
section 3, increment F2. Design: the step 1 design, section 3.7 ("Watched prototypes", added
here). Guard study: [`../../../step05/guards/README.md`](../../../step05/guards/README.md), F2
(8.5 instructions per Richards schedule-loop iteration predicted; 9.81 on the model after F45).

## What landed

- **Engine.** `ObjectData.unwatch`, which every change to a watched object's slots, records or
  prototype goes through, now ends the watch out of line (`endWatch`: clears the bit and calls
  `watchEnded` with the object's runtime, read from its shape, and its cell,
  `HeapCell.ofPayload`). Inline, a slot write keeps the test it had and a call on the path
  where the bit was set, which only prototypes compiled code watched take. `watchEnded` and
  its type move from `js_gc` to `js_core_types`, beside `CompiledTable.watchEnded`.
  `fieldLayout` checks the payload offset `ofPayload` assumes. `destroyRuntime` drops the hook
  first: the watched prototypes die with the runtime, and no code runs after.
- **SSA.** `ssa_consts.watches`, run after `covers` chose the register backend: every cached
  field read at a (frame, pc) that a callee test of that frame names as the site of a known
  target (`TARGET_KNOWN`) is marked, and `placements` puts a `check.deps` before it wherever
  something that can run the program's code came first, as `fold` does for folded reads.
  `Function.watches` says the code depends on watches.
- **Register backend.** Code with `Function.watches` gets a validity byte and tests it at entry.
  `knownShapes` emits no watch test; each prototype a known read relies on is bound as
  `LINK_HOLDER` (a: the inline target, b: the object's number; the value is the object, which no
  relocation reads), and `holderDependency` traps if the code has no validity byte.
- **Runtime.** After placing register code, `jit_runtime` collects its `LINK_HOLDER` values,
  checks each object is still watched (else refuses the compile), registers each in the
  dependency table `jitWatchEnded` walks, and keeps the function. A compile with no validity
  byte left marks no target known (`candidates`), for either backend. `--jit-stats
  holder-dependencies`.
- **The slot backend keeps its watch tests** (plan: functions still on it lose nothing).
- **Script `t70.js`**: prototypes changed from a callee, from the method the read itself
  called, from a getter and from `valueOf` run between two reads, by the loop's own store, by a
  shadowing property on a middle prototype, by `setPrototypeOf`, by `delete`, by a getter in the
  method's place, under a dispatch over three shapes; then functions with no call, which the
  register backend takes, whose prototypes change between entries (records, slots, a middle
  prototype's new method, `setPrototypeOf`, `defineProperty` with a getter, `freeze`). Output
  equal to node's in plain and the four optimizer configurations; 3 invalidations and 9 holder
  dependencies at `--jit-opt=20`, 4 and 11 at `--jit-opt=2 --jit-threshold=1`.
- `ssa_tests.knownReadsFoldTheirCalleeTest` checks that the uncounted pipeline marks a function
  with a known read (and not one without).

## Decisions

1. **Reads are marked by site, not by value.** The first version marked the read whose result
   a callee test compared; a dispatch whose tests take a copy of the result was missed, the
   backend lowered a known read in code with no validity byte and the trap fired (differential
   flavours `protos,method`, seed 31394). Every read the known path can serve is at the site a
   test of a known target names, so marking by (frame, pc) covers them all.
2. **The hook lives in `unwatch`**, the one place the bit is cleared, rather than at the call
   sites of the slot writes (dozens, in several files). The first version cleared the bit inline;
   moving the clear out of line with the call keeps the inline part a test and a call (budget,
   below).
3. **No new struct field in the engine**: the hook is the one CD added. Nothing joins the ledger.
4. **Array lengths skip the watch test** (`085739b`). Even out of line, the call made the hot
   array paths that inline a slot write into functions with a frame: NavierStokes went from
   +0.18% to +0.44% against `de946cf`, all 3.0M instructions in
   `js_vm_property_ops.appendElementAt` (per-function callgrind). Compiled code watches plain
   objects only, so an array-like object's length slot never needs the test:
   `ObjectData.setLengthSlot` writes slot 0 without it, and the paths that write the length per
   element use it (`appendElementAt`, `defineFieldArrayFast`, `pushInto`, `popOne`,
   `appendFastInPlace`). NavierStokes is back at +0.18%.

## Checks (full level, engine files changed)

On `8e787af` (release shell `~/bin/sjs-f2e`, engine `~/bin/engine-8e787af`), on top of F3 and the
known-read fix `72d3359`.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass |
| `silk test --timeout 900` in `jit` | 129 passed |
| `scripts/check.py --skip-bench` | all checks passed |
| `baseline_scripts.py`, release shell | 60 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| `t70.js`, `t76.js`, `t77.js` against node 22 | equal in plain and the four optimizer configurations |
| flavours `protos,method`, 500, seeds 31001 to 31500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree (two seeds trapped before decision 1) |
| differential, the eight configurations, `--count 1500 --timeout 60`, seeds 30001 to 31500 | 1500 agree |
| memcheck, dev shell, `t70.js` at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 3 runs, output equal to node's |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| interpreter budget (`b26e13b`, below) | within 0.5% on all eight; worst Splay +0.40% |
| light check after the budget fix and merging the F3 verification (`b26e13b`) | `silk check` in the four packages pass; `silk test` 129 passed; `baseline_scripts.py` 60 scripts agree; differential, the eight configurations, 500, seeds 50001 to 50500: 500 agree; `check.py --skip-bench`: every step passes but the native suite, which an out-of-memory kill stopped while a build ran beside it; run alone, `silk test src/tests.silk` as check.py runs it: 585 passed |

## Numbers

Richards' schedule loop is slot code until 5b, which keeps its watch tests, so F2 cannot move it
yet; the guard study's register model puts F2 at 9.81 instructions per iteration there
(`frontend.py` on the F3 run). Register code that reads known methods today is in DeltaBlue and
Splay (`known-reads` 4 and 1 on the x20 runs, since the fix `72d3359`):

| DeltaBlue, x20, callgrind | before (`72d3359`) | after (`8e787af`) | change |
| --- | ---: | ---: | ---: |
| optimized code (`code:opt`, `breakdown.py`) | 3,255,602,087 | 3,215,623,188 | -40.0M (-1.2%) |
| whole run | 5,164,112,289 | 5,133,685,211 | -30.4M |
| holder dependencies | 0 | 9 | |

Tool outputs: `breakdown-deltablue-{before,after}.txt`.

## Interpreter budget

`SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions ~/bin/engine-de946cf
~/bin/engine-b26e13b`, one-unit release engines, this machine. RegExp's count moves by about 0.2%
between runs of one binary here (the F3 verification read +0.48% where this run reads +0.30%).

| benchmark | de946cf | b26e13b (F2 merged) | ratio |
| --- | ---: | ---: | ---: |
| richards | 515,947,662 | 514,918,110 | 0.998 |
| deltablue | 730,285,666 | 708,153,085 | 0.970 |
| crypto | 3,161,058,727 | 3,164,967,537 | 1.001 |
| raytrace | 1,051,012,862 | 1,048,639,945 | 0.998 |
| earley-boyer | 1,072,571,242 | 1,075,961,203 | 1.003 |
| regexp | 1,165,540,677 | 1,169,017,031 | 1.003 |
| splay | 1,080,417,485 | 1,084,780,932 | 1.004 (+0.40%) |
| navier-stokes | 1,138,502,191 | 1,140,550,301 | 1.002 |

Before the length-slot fix (`8e787af`): NavierStokes 1,143,528,979 (+0.44%), Splay +0.41%.

## Verification

2 December 2026, a separate worktree (`wt/verifyf2`) at `f289487`, fresh release and dev builds.
Two bugs found, fixed in `501424b` ("stores in inlined bodies end prototype watches; check.deps
verifies under watches"), with a regression test; then the branch merged twice (increment 5b,
`8f2fe13`; the R1 verification) and the light level run again.

**Bug 1: a store in an inlined body ended a watch with no `check.deps` after it.**
`ssa_consts.ends` counted a call and a step (`ssa_calls.steppable`, which is false for any
instruction of an inlined frame). A `put.field` of an inlined body is neither, but in its
general form (no key, no site shapes: an inline key that names an add, for instance) its helper,
`js_compiled_objects.writeField`, stores into whatever object it is given
(`writeFieldInPlace` finds the property by atom and writes it through `setSlotUnchecked`, or
adds it along a memo entry): a watched prototype among them, whose watch ends there. The code
went on to the next known read with no test of its validity byte and called the old method.
`function f(p){var s=p.x.m();p.h.put(p.P,p.v);return s*1000+p.x.m()}` with
`H.prototype.put=function(o,v){o.m=v}`, warmed on fresh objects and then given
`A.prototype`: the interpreter and `sjs-kr1` print 3007, F2's shell printed 3003 in every
optimizer configuration but stress. The watch tests F2 removed had caught it. Every `put.field`
now ends a watch.

**Bug 2: register code that needed a `check.deps` for its known reads never compiled.**
`ssa_verify` took a `check.deps` only when `Function.dependencies` was not empty, so code whose
only dependencies were watches (`Function.watches`) failed to verify wherever `placements` put
one (`operand or result types do not fit the instruction`) and was refused. With no call in
register code before 5b, that was any function with a store of its own before a known read; on
the 5b tree it is every register function with a call before a known read. No wrong result,
but F2's `check.deps` path never ran, and the 5b readings' register counts fell with F2
(DeltaBlue 68 to 56 register functions, Splay 23 to 4, RayTrace 67 to 60, `results/5b`). With
the fix, on the merged tree, the x20 runs are back at the counts from before F2 with every
known read: optimized-register / optimized-slots richards 13 / 0, deltablue 68 / 43, crypto
67 / 99, raytrace 67 / 64, earley-boyer 17 / 18, regexp 1 / 7, splay 23 / 21, navier-stokes
0 / 3; known-reads 114, 82, 126, 5, 0, 0, 25, 0; holder-dependencies 114, 210, 136, 5, 0, 0,
29, 0; all print `done`.

Test `jit_engine_tests.inlinedStoresEndPrototypeWatches`: `f` above and `g`, whose own store
writes the prototype, warmed (register backend, known reads, holder dependencies, nothing
refused), then each store given `A.prototype`. It fails on F2 at its first answer (3003), and
with bug 1 fixed alone on its refusal check.

**What holds.** Every write to a watched object's slots in the engine goes through `unwatch`
(`setSlot`, `setSlotUnchecked`, `truncateSlots`, `takeSlots`, `setSlots`, `slotListMut`, the
shape changes); the writes that skip it are keyed (a key is filled only after a tested store,
and `watchHolder` gives the object a new version), fresh (objects being made), the last
(`takeSlotsLast`, destruction, and watched objects are kept until the runtime goes), or the
new `setLengthSlot`, whose six callers all hold a fast Array (`fastArray()`, and four test
`JS_CLASS_ARRAY` or the standard Array prototype), which `watchHolder` never watches (plain
`JS_CLASS_OBJECT`, not exotic). `endWatch` is reached only from `unwatch`, clears the bit before
the hook, and `HeapCell.ofPayload` is the inverse `fieldLayout` checks. `jitWatchEnded` sets the
byte once per code, relinks only the function whose current code holds that byte, drops each
entry it matched (swap and pop, the index not advanced) and leaves stale entries of older code
harmless (bytes are never reused). The other helpers register code calls change no object
(`jitGetField`, `equals`, `get_var`, `atom_value`, `jitDisplaced` frees only a dead value). The
known path binds every holder of the pair it takes, for one target and for each arm.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` (fix, then the 5b merge) | pass, pass |
| `silk test --timeout 900` in `jit` | 130 passed (fix); 131 passed (5b merge) |
| `baseline_scripts.py`, release shell | 60 scripts agree (fix); 77 scripts agree (5b merge), every threshold and both stress modes |
| differential, the eight configurations, 1500, seeds 81001 to 82500, `--timeout 60` (fix) | 1500 agree; known-reads 1, 6, 11, 6; invalidated 72, 58, 58, 58; failed 0 |
| differential, flavours `protos,method,globals,writes`, 1500, seeds 83001 to 84500, eight configurations (fix) | 1500 agree; known-reads 41, 55, 105, 55 |
| differential, the eight configurations, 500, seeds 85001 to 85500 (5b merge) | 500 agree; failed 0 |
| generated programs aimed at F2 (scratchpad, not kept), plain against `--jit-opt=2 --jit-threshold=1`, `--jit-opt=20 --jit-threshold=20`, `--jit-opt=2 --jit-threshold=1 --jit-opt-stress=3`, `--jit-opt=2 --jit-threshold=1 --jit-reconcile-every-safepoint` | fix: 2,000 + 1,000 programs, 0 mismatch, 0 refused; known-reads 83,190, holder-dependencies 125,307, invalidated 15,917 (2,933 programs with known reads, 2,373 with an invalidation). 5b merge: 1,300 of them again, 0 mismatch, known-reads 79,581, invalidated 16,428. F2's shell fails 9 of the first 240 (bug 1) and refuses 252 compiles (bug 2) |
| memcheck, dev shell, `--jit-opt=2 --jit-threshold=1`: `t70.js`, the bug's script, four generated programs | 0 errors in 6 runs |
| after merging the R1 verification (`851b906`, light, fresh release engine and shell): `silk check` in the four packages, `silk test`, `baseline_scripts.py`, differential on the eight configurations (500, seeds 86001 to 86500), 300 generated programs | pass; 131 passed; 77 scripts agree; 500 agree; 0 mismatch (known-reads 20,419, invalidated 2,739) |
| after merging the 5a verification (`5897e7b`, light, fresh release shell): `silk check` in the four packages, `silk test`, `baseline_scripts.py`, differential on the eight configurations (500, seeds 87001 to 87500), 300 generated programs | pass; 132 passed; 78 scripts agree; 500 agree; 0 mismatch (known-reads 16,456, invalidated 4,633) |
| interpreter budget, `engine-de946cf` against `engine-501424b` (the fix changes no engine file) | richards 0.998, deltablue 0.970, crypto 1.002, raytrace 0.997, earley-boyer 1.003, regexp 0.996, splay 1.004, navier-stokes 1.002: all within 0.5% |

The generators write, per program, two to four scenarios: one to three prototypes above the
receiver with the method at any level; functions with no call (`p.a.m() + p.b.m()`, receivers
from fields), with an inlined store (`p.h.put(p.P, v)`, `put2` through a second inlined
method, `putk`, an add), with a store of their own, with a call, a getter read, a `valueOf`
coercion, a loop with `try`/`catch`/`finally`, a dispatch over one to four classes and a ring
walk. After warming, one prototype changes by assignment, `defineProperty` (value and getter),
`defineProperties`, `delete`, `freeze`, `seal`, `preventExtensions`, `setPrototypeOf` (to an
object and to a Proxy), `__proto__`, `Object.assign`, `__defineGetter__`, `Reflect.set`,
`Reflect.defineProperty`, a computed key, a class's static field read in the new method, a
replaced `prototype` and an own method on the receiver; between calls, from a callee, a getter,
`valueOf`, the method itself, and from the inlined or own store given the prototype; then the
functions run warm again.

**Not covered.** Each `put.field` of an inlined body now ends a watch, also where its form is
keyed or by site shapes and so cannot reach a watched object; the shapes facts that tell those
apart come later (`ssa_shapes.analyze`, in the backend). A `check.deps` is placed only where a
known or folded read follows, so this costs one byte test at most per such read. The
`t70.js` claim holds as written (it covers callee, getter, valueOf, own-loop store, middle
shadow, setPrototypeOf, delete, getter, dispatch, register code between entries), but none of
its parts store into a prototype from an inlined body or from register code's own store before
a known read; the new test does.
