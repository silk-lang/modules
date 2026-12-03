# Struct ledger

New fields in `CompiledTable`, `RuntimeState`, `BaselineFrame` and `FunctionBytecode` (contract 7:
audited together against the 0.5% interpreter budget, cumulative over the plan, with no per-step
drift). One row per field, appended at each engine merge; the budget column is the worst
benchmark of the cumulative budget against `de946cf` (`../plan.md`, section 2) on the merging
engine. `CompiledTable` sits inside `RuntimeState` (`RuntimeState.compiled`), so its bytes count
twice in no total: they are `RuntimeState`'s.

Increment 0 (M0) only removed fields: `FunctionBytecode.compiled` (u32) and eight `CompiledTable`
fields (`entries`, `count`, `activations`, `activationWords`, `activationTop`, `nativeDepth`,
`loopPc`, `handedOff`), `results/0/README.md`.

| Merge | Struct | Field | Type | Bytes | Read on the interpreter's path | Budget, worst against `de946cf` |
| --- | --- | --- | --- | ---: | --- | --- |
| M1E | `CompiledTable` | `safepoints` | `usize` | 8 | by six of the seven uniqueness guards (the seventh is a phase test), each after a count of 1 is seen (`js_gc.framesSuspended`) | Splay +0.37% (M0: +0.37%); every benchmark within 0.5%, `1e/README.md` |
| M1E | `CompiledTable` | `heldScan` | `?*const u8` | 8 | no | |
| M1E | `CompiledTable` | `deferred` | `?*mut ValueBits` | 8 | no | |
| M1E | `CompiledTable` | `deferredCapacity` | `usize` | 8 | no | |
| M1E | `CompiledTable` | `deferredCount` | `usize` | 8 | no | |
| M1E | `CompiledTable` | `reconciling` | `bool` | 1 (8 with padding) | no | |
| M1E | `BaselineFrame` | `site` | `usize` | 8 | no (baseline code never writes it) | |
| M1E | `BaselineFrame` | `link` | `usize` | 8 | no | |
| MCD | `CompiledTable` | `watchEnded` | `?*const u8` | 8 | no: only when a watched binding is written (`js_var_refs.store`, `js_gc.watchEnded`) | Splay +0.37% (unchanged); every benchmark within 0.5%, `cd/README.md` |
| MR1 | `CompiledTable` | `regexp` | `RegExpNativeTable` (`regexp_native`) | 56 | `regexp.entries`, once per `Matcher` (every exec; every replace, match and split call): one load and a branch while no host lends a table | Splay +0.37% (unchanged), RegExp +0.28%; every benchmark within 0.5%, `../../step5/results/r1/README.md` |
| MCX | `CompiledTable` | `siteShapeCount` | `usize` | 8 | no: only where a compiler lent a site table (`js_core_types.noteSiteShape`, `forgetSiteShape`), behind the null test of `siteShapes` | Splay +0.40%; every benchmark within 0.5%, `compile-determinism/README.md` |

M1E totals: `RuntimeState` +48 bytes (all in `CompiledTable`), `BaselineFrame` +16 bytes (a
baseline frame's record, `recordBytes`, grows by 16), `FunctionBytecode` unchanged.
`BaselineLayout` (a compiler's view, not engine state) gains `site`, `link` and `safepoints`. No
`RuntimeState` field of its own: the plan's `zeroStackRoom`, `heldCells` and `deferredReleases`
became a `GcPhase` value, a second scan and lent storage (`1e/README.md`, decisions).

M3 adds no field to `CompiledTable`, `RuntimeState`, `BaselineFrame` or `FunctionBytecode`.
The jit's `BaselineEnv` (not engine state) gains `stress`, the counter of `--jit-opt-stress`.
Budget at M3, worst against `de946cf`: Splay +0.37%, as at M1E; every benchmark within 0.5%
(`3/README.md`).

MF45 adds no field. Its engine change is two functions only a compiler calls
(`js_compiled_inline.recordFromCache`, `js_shapes.hashedShapeOf`); budget on the merging engine
`56864af` (with M3): worst Splay +0.37%, every benchmark within 0.5% (`f45/README.md`).

M5a adds no field. Its engine change is `FieldLayout` (a compiler's view of the field caches
and the polyFields table, not engine state) and the named constants `POLY_ATOM_SHIFT`,
`POLY_HASH_MULTIPLIER`, `POLY_HASH_SHIFT` and `FIELD_SPARE` in `js_core_types`; budget on the
merging engine `bcc8ce7`: worst Splay +0.37%, every benchmark within 0.5% (`5a/README.md`).


MCD totals: `RuntimeState` +8 bytes (in `CompiledTable`). `VarRef.isConst` (bool) became
`VarRef.flags` (u8) in the same byte: the fast write paths test `VARREF_CONST | VARREF_WATCHED`
where they tested `isConst` (VarRef is not a ledger struct; noted because its test is on the
interpreter's `put_var` path). The jit's `BaselineEnv` gains `invalidated` (4,096 bytes).

M4 adds no field. Its engine change is `FieldLayout.arrayPlain` and `arrayClearHead` and the
functions `FastArrayData.plainOffset` and `clearHeadOffset` that give them (a compiler's view, not
engine state); budget on the merging engine `a73ceff`: worst Splay +0.37%, every benchmark within
0.5% (`4/README.md`). The jit's `CompiledEnv` gains `displaced` (8 bytes, `--jit-stats`).

M5b adds no field and changes no engine file. The jit's `x64_opt.Addresses` (a compile's
view) names the call and step stubs and the step-ended tail (`5b/README.md`).

MCX (`compile-determinism/README.md`) adds `CompiledTable.siteShapeCount`: `RuntimeState` +8
bytes. The interpreter's `refillFieldCached` tests `compiled.siteShapes` where it fills a
site's entry from `polyFields`, and `destroyBytecode` tests it for each atom operand it releases.
