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

## Verification

2 December 2026, a separate worktree (`wt/verifykr`) at `6beeee81` (`72d3359` merged with the F3
results), a fresh release shell (byte for byte the same as `sjs-kr1`). No bug found; no code
changed.

**Read against the allocator and the templates.** `defineRef` writes the ref at its place just
after its `to.ref` and, when the ref is stored at its definition, in its home slot too, as
`finish` does on the general path. The register allocator (`x64_ra`) moves a unit only at a
segment start (a hard safepoint, of which register code has none) or by spilling it, and a
spilled value is always stored at its definition (`storedAtDef` is set for the spilled segment
and for an evicted one, including an eviction moved back to a loop start). So the place the
known path wrote is the place the code after the skipped `check.callee` reads: the same register,
or the home slot that `defineRef` filled. No instruction emits moves between two instructions of
a block (only `jump`, `branch` and `jumpTo` move values, at edges), so jumping past the `to.ref`
and the folded test skips no parallel move or home store the general path does; the skipped
`to.ref` exit and stress tick are those of a test the known path already proved (the closure is
an object). The ref may take the register of a value whose last read is the `to.ref` (the read's
payload by hint, or one of its exit values): `defineRef` comes after `defineObject` and no value
read later lives there. In `knownArms` the ref starts after `jumpTo`'s position, so its moves
leave it alone, and a value `jumpTo` moves cannot share the ref's register while both live. The
known path passes no safepoint, so the maps are unchanged. `ToRef` is only made by `ssa_repr` for
the uncounted form (`ssa_verify` requires `f.uncounted`), so `knownTest` and FACT_KNOWN in the
counted (slot) pipeline are as before. A FACT_KNOWN read through the `to.ref` is the known path
or its exit, and any `to.ref` of the read's value is the same pointer, so a folded `check.callee`
of it is reached only with the target's closure.

**One claim does not hold, without a wrong result.** `is.callee` never takes a `to.ref` made right
after the read: `ssa_repr.refs` puts a `to.ref` in front of the operation that takes an object
(`check.callee`, a field read and the like), and only a `to.ref` that dominates an `is.callee`
replaces its operand. A shape dispatch's `is.callee` tests take the read's value, as before the
fix, and `shapeArms` matched them in register code already (a dispatch with no call: a site in a
loop whose receiver changes each turn). The `to.ref` branch of `shapeArms` and `knownArms` was
reached by none of the 3,200 generated programs below (0 `is.callee` of a ref in the optimized
functions of 150 of them), and t77's three-shape dispatch runs in slot code (its miss arm keeps
the call). The branch is consistent with what it would meet; it adds no wrong path.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass |
| `silk test --timeout 900` in `jit` | 129 passed, 0 failed |
| `baseline_scripts.py`, release shell | 59 scripts, every threshold and both stress modes: all agree |
| differential, the eight configurations, 1500, seeds 72001 to 73500, `--timeout 60` | 1500 agree, 0 mismatch; 1500 programs optimized in each optimizer configuration; failed 0; known-reads 6, 10, 19, 10 |
| differential, flavours `protos,method,calls,fields`, 1500, seeds 73001 to 74500, the eight configurations | 1500 agree, 0 mismatch; known-reads 61, 74, 138, 74 |
| generated programs aimed at register code (scratchpad, not kept), plain engine against `--jit-opt=2 --jit-threshold=1`, `--jit-opt=20 --jit-threshold=20`, `--jit-opt-stress=3`, `--jit-reconcile-every-safepoint` | 3,200 programs, 0 mismatch; known-reads 45,930 in all (2,483 programs with some) |
| memcheck, release shell, three of those programs, plain and both stress modes | 0 errors in 9 runs, output equal to the engine's |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done`; known-reads DeltaBlue 4, Splay 1, the others 0 |

The generators write functions with no call but inlined method calls on receivers read from
fields (`p.a.m(k) + p.b.n()`), with 1 to 14 integer locals live across the reads to force spills,
loops around the reads, a ring walk (`q = q.nx`) so that dispatch reads stay in the loop (two to
four receiver classes per site, so `knownArms` runs in register code), methods one and two
prototypes up (classes with `extends`), receivers of the same class with extra fields (several
shapes for one target), `this.v` read in the inlined bodies and the receiver read again after
the call. After warming they meet receivers of new shapes, own methods, object literals,
`Object.create` of a prototype, `null`, `undefined`, numbers and strings (with and without
methods on `String.prototype` and `Number.prototype`), a method replaced on a prototype, a
prototype changed by `Object.setPrototypeOf`, a method turned into a number and back, and twelve
new receiver shapes.
