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
