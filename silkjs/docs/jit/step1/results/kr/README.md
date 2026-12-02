# Known method reads in register code (a fix before F2)

2 December 2026, lane B (remote machine), for Julia. Not an increment of the plan: a fix to what
F45 (front end) and 5a (register templates) built, found while making F2, landed on its own at
the coordinator's request so that 5b's first Richards reading counts only what register code
really does.

## What was wrong

The uncounted pipeline narrows a method read's result to a ref before the callee test takes it
(`v4 = get.field v3; v5 = to.ref v4; check.callee v5, 0`). `ssa_shapes.knownTest` looked for a
`check.callee` of the read's own result, `x64_opt_objects.skipOrJoin` for the test right after
the read, `shapeArms` for `is.callee` tests of the read's result alone. None matched, so the
register backend never took the known path: every method read in register code went the general
way (a version compare per recorded shape or the site cache probe, then the callee test). The
slot backend, whose form has no `to.ref`, was not affected; F45's numbers were measured there.

## What landed

- `ssa_shapes.knownTest`: the tests may take the read's result or the one `to.ref` of it that
  follows. FACT_KNOWN and the folded callee test then hold for register code too.
- `x64_opt_objects.skipOrJoin`: with such a `to.ref`, the known path gives its ref the target's
  closure (`defineRef`) and goes past both it and the folded test.
- `x64_opt_objects.shapeArms` and `knownArms`: the dispatch accepts that `to.ref` right after the
  read; each arm gives the ref its closure before it enters the arm.
- `--jit-stats known-reads`: the known method reads placed register code makes (one per
  `knownOne`, one per arm of a `knownArms`), so a reading can tell.
- Tests: `ssa_tests.knownReadsFoldTheirCalleeTest` runs the uncounted pipeline as well (the read
  is known through the `to.ref`; the facts add FACT_OBJECT, 1, for the receiver the uncounted
  form narrowed first); script `tests/baseline/t77.js` (register-code functions with one known
  target and a three-shape dispatch, then receivers of other shapes, own methods, `null` and a
  number, a replaced method, the receiver read again through the ref, doubles and strings).

## Checks (light, plus the counter)

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass |
| `silk test --timeout 900` in `jit` | 129 passed |
| `baseline_scripts.py`, release shell | 59 scripts, every threshold and both stress modes: all agree |
| `t77.js` against node 22 | equal in plain and the four optimizer configurations; known reads 4 (`--jit-opt=2 --jit-threshold=1`) and 2 (`--jit-opt=20`) |
| memcheck, dev shell, `t77.js`, plain and both stress modes | 0 errors in 3 runs, output equal to node's |
| differential, the eight configurations, 500, seeds 40001 to 40500 | 500 agree |
| flavours `protos,method`, 500, seeds 41001 to 41500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done`; `optimize-refused` unchanged |

`known-reads` on the eight x20 runs (`--jit-opt=20 --jit-threshold=20`): DeltaBlue 4, Splay 1, the
others 0 (before the fix: 0 on all eight). Richards' two register functions read no method; its
schedule loop is slot code until 5b, which is where this fix starts to count. No engine file
changed: no budget run.
