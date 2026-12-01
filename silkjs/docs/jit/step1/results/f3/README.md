# Increment F3: known method reads without the exotic-flag test (merge MF3)

1 December 2026, lane B (remote machine), for Julia. Plan: [`../../plan.md`](../../plan.md),
section 3, increment F3. Guard study: [`../../../step05/guards/README.md`](../../../step05/guards/README.md),
F3 ("ordinary objects by shape", 6.7 instructions per Richards schedule-loop iteration
predicted).

## What landed

- **The rule, in the engine** (`js_shapes.requireAlone`, `ObjectData.holdsShapeAlone`): an
  exotic object of no fast array class (a String wrapper, a module namespace, a Proxy, a host
  class with exotic callbacks) holds a shape no other object holds.
  - `js_shapes.alone` gives one for the reference a caller owns: the shape itself when that
    reference is its only one (unlinked from the hash, with a version no shape had), else an
    unhashed copy. `ownShape` now uses it for its hashed case (one implementation).
  - `js_object_allocate.fromShape`, the one place such an object is made, calls it for a class
    with exotic callbacks that is no fast array class (a cold path: no ordinary object, Array
    or arguments object takes it).
  - The object keeps such a shape: no lookup finds an unhashed shape (`findPrototype`,
    `findTransition`, `findWithPrototype` walk the hash), no transition is memoized from one
    (`memoTransition` remembers only what `findTransition` found), so an add grows it in place
    (`addUntransitionedAs`) and `withPrototype` declines it. `setPrototypeOf` now requires that
    (`js_prototypes`), and a spread into such an object declines the shared shape it would
    take (`js_copy_data_properties.copyPlain`).
  - `js_class_data.fastArrayClass` (Array, the two arguments classes, the typed arrays) names
    the classes the rule leaves out; `fromShape` uses it for its own fast-array decision.
    `holdsShapeAlone` goes by class, not by the fast-array flag, which a slow Array clears.
- **The compile-time half** (`js_compiled_inline.knownMethod`): a site whose name is a
  canonical numeric string (integers included) gets no known shapes. A typed array answers
  such a name itself (`t.NaN` is `undefined` whatever its prototype holds), and an Array or an
  arguments object an integer name.
- **Both backends** (`x64_opt_objects.knownOne`, `knownArms`; `x64_backend.knownOne`,
  `knownArms`): the `test byte [object + flags], exotic; jne general` goes. `knownOne` loads the
  receiver only when the facts did not prove its shape.
- **Script** `tests/baseline/t76.js`: sites warmed by Points meet a String wrapper, an
  arguments object, a mapped arguments object, an Array, a slow Array, a typed array and a
  Proxy whose prototypes and records match; a shape dispatch over several shapes then meets
  them too; ordinary objects of `String.prototype`, `Array.prototype` and
  `Float64Array.prototype` warm sites that wrappers, arrays and typed arrays then read; methods
  named `NaN`, `Infinity`, `1.5` and `7` on prototypes of typed arrays and of Points; a
  prototype that changes under a site that answered by shape. Output equals node 22's.

## Why the engine rule and not a guard op

The plan allows either. A guard op that common values removes per object saves only where one
object meets several method reads in a row; on Richards each method read is of a field just
read (another SSA value each time: `this.currentTcb` is read afresh before each of its two
method reads), so it would save close to nothing of the 6.7. The rule costs the interpreter
nothing on a hot path: it acts when an object of a class with exotic callbacks is made, and
otherwise in paths that already decline (setPrototypeOf's require, the spread's decline).

Why the rule is enough: a site records a prototype pair only for a receiver that reads the name
ordinarily (`js_vm_property_ops.readPrototypeField` checks `namedOrdinary` first), so a shape
such an object holds alone is never one a known read tests. Every other exotic object (Array,
fast or slow, the arguments classes, the typed arrays) reads a name that is not a canonical
numeric string through its prototypes as an ordinary object does (the arguments objects' exotic
callback only defines; a mapped arguments object maps index names only), and `knownMethod`
refuses the canonical numeric names.

## Checks (full level, engine files changed)

On the remote lane B machine. F3 itself is `1d7b245` (release shell `~/bin/sjs-laneB-1d7b245`,
engine `~/bin/engine-f3a`); it landed after two merges of the branch, Step 5 R1 (`3fc9929`) and
the increment 4 verification with R2 (`7e08475`), each followed by the light check.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass |
| `silk test --timeout 900` in `jit` | 124 passed, 0 failed (`1d7b245`, `3fc9929`) |
| `baseline_scripts.py`, release shell | 58 scripts at thresholds 1, 5, 60, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: all agree (`1d7b245`, `3fc9929`) |
| `t76.js` against node 22 | equal, in all four optimizer configurations and plain |
| differential, the eight configurations, `--count 1500 --timeout 60`, seeds 1 to 1500 (`1d7b245`) | 1500 agree, 0 mismatch |
| flavours `method,protos`, 500, seeds 90001 to 90500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree |
| differential, the eight configurations, 500, seeds 20001 to 20500, after merging R1 (`3fc9929`) | 498 agree; seeds 20306 and 20337 segfault under `opt-stress` on this shell, on the branch head `e05b2da` and on M0 alike, and agree on the increment 4 verifier's fixed shell: the bug f4cb1f3 fixes, not F3's |
| `scripts/check.py --skip-bench` (`3fc9929`) | every step passes but the native suite, which had one real failure (below); after the test change, `silk test src/tests.silk` (the suite as check.py runs it): 585 passed |
| memcheck, dev shell, `t76.js` at `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3`, `--jit-reconcile-every-safepoint` | 0 errors in 3 runs, output equal to the release shell's |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| interpreter budget (`3fc9929`, below) | within 0.5% on all eight; worst Splay +0.37% against `de946cf`, as before |
| G3 (below) | every benchmark within 5% of M0 measured here; RegExp +2.80% the largest, which comes with R1 (below) |
| light check after merging the increment 4 verification and R2 (`7e08475`) | `silk check` in the four packages pass; `silk test` 129 passed; `baseline_scripts.py` 58 scripts agree in every mode; differential, the eight configurations, 500, seeds 20001 to 20500: 500 agree (the two seeds of the M4 bug now agree) |

**The native test that changed.** `js_boxing_tests.boxedStringLengthAllocationFailureReturnsBoxWithPendingError`
swept allocation failures through `new String`-style boxing and expected one at the length
definition, where the shared empty String shape was copied on write, leaving a box with a pending
error. Under F3 the box is made with a shape of its own (the copy moves to `fromShape`), with
room for the length record, so the definition allocates nothing and that outcome cannot happen.
The test is renamed `boxedStringAllocationFailureAtEachBoundaryIsLeakFree` and checks what holds
now: a failure at either boundary (the shape's copy, the node) consumes both temporaries, and
every boundary is leak-free (`c50d454`). `js_boxing.flatObject` keeps its handling of a failed
definition: the definition's effect can still fail by its type, though no path reaches it today.

## Interpreter budget

`SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions ~/bin/engine-de946cf
~/bin/engine-3fc9929`, one-unit release engines, on this machine (absolute counts differ from the
coordinator machine's by a few thousand). The increment 4 verifier's differential ran beside it;
callgrind counts instructions, which that does not change.

| benchmark | de946cf | 3fc9929 (F3 + R1) | ratio |
| --- | ---: | ---: | ---: |
| richards | 515,949,064 | 514,988,366 | 0.998 |
| deltablue | 730,287,058 | 707,916,644 | 0.969 |
| crypto | 3,161,234,267 | 3,164,813,816 | 1.001 |
| raytrace | 1,051,616,581 | 1,047,854,515 | 0.996 |
| earley-boyer | 1,072,572,496 | 1,075,957,486 | 1.003 |
| regexp | 1,165,576,493 | 1,168,846,676 | 1.003 |
| splay | 1,080,418,811 | 1,084,403,933 | 1.004 (+0.37%) |
| navier-stokes | 1,138,503,682 | 1,140,545,752 | 1.002 |

The counts equal the M4 report's to within run-to-run noise (Splay 1,084,403,502 there): the
engine change is out of the interpreter's hot paths. No field joins a ledger struct.

## Numbers

**Richards, schedule loop** (`x20-richards.js`, `--jit-opt=20 --jit-threshold=20`, callgrind
with `--dump-instr=yes`, function 9; `step05/guards/tools/opclass.py --iters 3830889 --region 9`;
before: release shell of the branch head `e05b2da`; after: `1d7b245`):

| | before | after | change |
| --- | ---: | ---: | ---: |
| per iteration (slot backend: Richards' loop is slot code until 5b) | 323.33 | 314.80 | -8.53 |
| exotic ("class") checks per iteration | 3.79 | 0 | -3.79 |
| optimized code over the run (`code:opt`, `breakdown.py`) | 1,385,850,448 | 1,349,587,819 | -36.26M (-2.6%) |
| whole run | 1,714,395,039 | 1,677,988,503 | -36.41M |
| JIT compiler | 199,726,060 | 199,567,853 | -0.16M |

On the guard study's register model (`frontend.py`, same runs): the backend on today's SSA goes
from 175.15 to 167.57 per iteration, a saving of 7.58 against the predicted 6.68 (F45 already
found F3 worth 7.58 once its probes became known reads with their own exotic test). What is left
of the front-end items: F2 9.81, F6 8.63, F1 0.04. Tool outputs: `richards-opclass-{before,after}.txt`,
`richards-frontend-{before,after}.txt`, `breakdown-richards-{before,after}.txt`.

**G3, by instruction count.** Whole-process callgrind of the x20 runs at `--jit-opt=20
--jit-threshold=20`, the merged shell `~/bin/sjs-laneB-3fc9929` (F3 with R1) against the M0 shell
`~/bin/sjs-m0-025179d`, both measured on this machine in this session:

| benchmark | M0 | F3 + R1 | change |
| --- | ---: | ---: | ---: |
| richards | 1,763,213,233 | 1,599,560,246 | -9.28% |
| deltablue | 6,684,639,211 | 5,399,093,941 | -19.23% |
| crypto | 25,246,628,061 | 14,132,318,661 | -44.02% |
| raytrace | 21,060,794,259 | 20,882,527,985 | -0.85% |
| earley-boyer | 19,330,371,878 | 19,401,562,844 | +0.37% |
| regexp | 15,584,081,942 | 16,019,871,500 | +2.80% |
| splay | 1,773,529,960 | 1,773,766,614 | +0.01% |
| navier-stokes | 14,016,975,672 | 14,017,485,162 | +0.00% |

Richards moves by F3 (its loop's exotic tests); the other changes against M0 are the merged
increments' (DeltaBlue and Crypto from 5a and 4). RegExp: F3 alone gives 15,591,770,804 against
the branch head's 15,591,156,429 on the same machine (+0.004%); the +2.80% arrives with the R1
merge. R1's own reading on its machine was +0.72% against M0 (`step5/results/r1`), so on this
machine R1's matcher hooks cost RegExp about 2.1% more than there; within G3's 5%, and noted for
the R1 lane.
