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
  baseline script `t104` covers the same cases, at thresholds 1, 5 and 60 and in both stress modes.

## Measurements

Function 9 per schedule-loop iteration (`opclass.py --iters 3830889 --region 8`), callgrind:

| | `d241361` | pairs fixed | pairs and stores fixed |
| --- | ---: | ---: | ---: |
| function 9, instructions per iteration | 246.9 | 237.0 | 229.2 |
| `check.deps` per iteration | 19.30 (132 static) | 9.65 (66 static) | 2.00 (66 static, 16 emit a test) |
| function 9 Ir (per iteration x 3,830,889; not code:opt) | 945,658,222 | 908,012,764 | 878,039,854 |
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
- `tests/baseline/t104.js` (new; written as t80, renumbered into the Step 1 range in 66c5bbd4): a known read, then a store into the class's own prototype by the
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
  - memcheck of `t104` in the dev shell, plain and both stress modes: 0 errors.

After merging the branch (item 3c, R3, then the 4x verification), on the rebuilt shell:

- `silk test` in jit: 145 passed, 0 failed.
- baseline scripts: 84 scripts agree (t103 included).
- differential, 8 configurations x 500 (seed 74001): 500 agree; flavours x 500 (seed 75001): 500 agree.
- `gen_watches` 300 programs (seeds 2001 to 2300): 0 failed.

## Verification

An adversarial review of `655f3dd1` at `2ea2ceeb`, on a release shell built from that tree with
the two test additions below (`sjs-vdeps`). No bug found; no source changed.

What was checked, by reading:

- **Keyed and site stores into a watched prototype.** A `WRITE_KEYED` or `WRITE_SITE` store
  compares the object's shape version with a constant: a key or a recorded shape, read from the
  site at compile time (`ssa_shapes.fieldSite`). `watchHolder` always leaves the prototype on a
  version no shape had before (`ownShape`: `renewVersion`, or `alone`, which unlinks or clones),
  on a shape no other object holds or comes to hold. A store key or a store site's shape names
  that version only after a store reached the object through `setSlot` or `setSlotUnchecked`,
  which ends the watch (`setSlotKeyedUnchecked`'s comment, the same rule the interpreter uses),
  and an add to a prototype ends it (`js_shapes`). `watchHolder` moves only read entries' holder
  keys (`protoKey`, `midKey`, `farKey`, site `protoKeys`), and a store writes its receiver, never
  a holder. `wasWatched` keeps a prototype from being watched twice. A fact that removes a
  store's shape test (`FACT_SHAPE`, `FACT_PAIR`) is set only when the proven version equals the
  store's own key. The old value's release goes to the deferred list, which runs no code.
- **Forms.** `storeCalls` and `putField` both read `writeForm` on the same `Shapes`, which
  `lowerOptimized` moves into `Opt` unchanged; a `put.field` is lowered only by `putField`.
  A `put.field` of the function's own code with an exit is still `steppable`, so the change only
  affects inlined bodies' stores, as described.
- **Paths.** `walk` is a must-analysis started optimistic and lowered only (true to false), so it
  converges; a back edge that ends untested makes its header untested. Only `jump` and `branch`
  have edges; a call that throws leaves at its exit, so no handler block is entered from inside
  the code, and a block the walk never reaches is dead. There is no on-stack entry into
  optimized code: every entry goes through `x64_frame.enter`, which tests the validity byte, as
  the walk's tested entry block assumes. `tests` judges the function that is lowered, after
  every pass.
- **Polls and safepoints.** A poll (and, with reconcile, every helper's safepoint) runs the
  deferred releases and `interrupts.handle`: the hot report makes baseline code only
  (`jit_runtime.compileHot`), and the host callback may not run JavaScript or change a shape.
  Neither watches nor writes a prototype, so a poll ends no watch.
- **An existing `check.deps` as a test** in `placements`: it tests the same validity byte at that
  point, and `watches` runs after `fold` on the same function, so the code after it is tested.

What was run:

- A mutant that reports every `put.field` as one that cannot end a watch (the `stores` list in
  `lowerOptimized` all false): `t104` fails at thresholds 1, 5 and 60 and with reconcile, and
  `gen_watches` (seeds 9001 to 9200) fails 8 of 200. The tests see the boundary the change draws.
- `tests/baseline/t106.js` (new): a prototype that is an object literal of the very shape a
  keyed store's site saw before the watch; a store site warmed on the prototype itself; a store
  through a setter on the receiver's prototype; a call on one arm of a join and a store on the
  other; a loop whose call comes last and whose read comes first; a store into another class's
  watched prototype.
- `scripts/gen_watches.py`: object-literal prototypes, a join kind and a loop-call kind.
- Results on `sjs-vdeps`:
  - baseline scripts: 85 scripts agree at thresholds 1, 5, 60 and in both stress modes.
  - differential, 8 configurations x 1000 (seed 78001): 1000 agree.
  - flavours protos, method, globals, writes x 1000 (seed 79001): 1000 agree.
  - `gen_watches` 1500 programs (seeds 9301 to 10800): 0 failed (18493 register compiles).
  - `gen_calls` 300 programs: 0 failed.
  - `silk test` in jit: 145 passed, 0 failed.

After merging the branch (step 5 R4, regexp source only), on the rebuilt shell (`sjs-vdeps2`):

- baseline scripts: 85 scripts agree.
- `gen_watches` 200 programs (seeds 11001 to 11200): 0 failed.
- `silk test` in jit: 146 passed, 0 failed.

### The helpers of `equals`, `instanceof`, `typeof` and keyed reads

The review above left one item open: whether these four helpers can run JavaScript without
leaving compiled code first. `ends` does not count them, so a watch ended inside one would go
untested. Traced 2 December, on the tree of the callee change. None of them can: each answers
from data alone or declines, and the code then leaves at the instruction's exit.

- **`equals`** (`jitEquals` in jit_helpers, `js_compiled_objects.equals`). The slot backend's
  `Op.Equals` and the register backend's general path (`equalsGeneral`, `helpers.EQUALS`) call
  the same helper.
  - Strict: `operators.strictIdentity` compares objects, symbols, booleans, null and undefined
    by identity, and strings by `Strings.equal`.
  - Loose: `operators.looseIdentity` settles string with string, nullish with nullish, and two
    objects, symbols or booleans. It answers -1 for every other mix, an object against a
    primitive included, and for a nullish value against document.all.
  - Two numbers or two BigInts are compared by value (`primitives.equal`, strict mode).
  - Anything else returns 2, and the code exits. So no `valueOf`, `toString` or
    `Symbol.toPrimitive` runs.
- **`instanceof`** (`jitInstanceOf`, `objectOps.quickInstanceOf`, the interpreter's own fast
  path).
  - The right side must be a bytecode or C function; a bound function or a proxy declines.
  - On a cache miss, `instanceOfFill` reads `Symbol.hasInstance` and `prototype` with
    `lookupField`, which declines an accessor (`JS_PROP_TMASK`) and an exotic object. The
    method must be the ordinary `Function.prototype[Symbol.hasInstance]`
    (`ordinaryHasInstanceRealm`), so a user `Symbol.hasInstance` declines.
  - `inheritsFrom` walks shape prototypes and declines any exotic link but fast Arrays and
    typed arrays; a proxy is exotic. `getPrototypeOf` traps never run.
  - It writes only the runtime's `instanceCache`, never a shape or a slot.
- **`typeof`** (`jitTypeof`, `js_compiled_objects.typeofAtom`): the value's tag, class id and
  the class table's `call` entry. A proxy returns 0, and the code exits.
- **Keyed reads** (`jitGetKey`, `js_compiled_objects.readKey`).
  - Only a plain `JS_CLASS_OBJECT` that is not exotic, or an element read (`readElement`:
    dense Arrays, typed arrays, fast arguments).
  - Int, string and symbol keys go to `quickIndexRead` and `quickSymbolRead` (both
    `getters.quickGet`) or to `namedStringRead`. Each declines an accessor at any level of
    the chain and any exotic link but an Array, and never coerces the key: any other key kind
    declines.
  - A string key that is not already an atom declines, and no atom is made.

`instanceof`, `typeof` and keyed reads also have no register template, so in register code
(where F2's watches apply) they never appear. They matter only for F1's folded globals in the
slot backend, where the same helpers decline the same way. Nothing here can end a watch, so no
new gen_watches kind is needed.
