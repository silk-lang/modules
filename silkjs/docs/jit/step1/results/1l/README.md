# Increment 1L: the link table (merge M1L)

1 December 2026, lane A, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment 1L.
Design: [`../../../designs-draft/step6-persisted.md`](../../../designs-draft/step6-persisted.md),
section 3; contract section 3.

## What landed

- **`jit/src/link.silk` (new).** The thirteen `LINK_*` kinds with Step 6's numbers (1 to 13,
  `LINK_STUB` to `LINK_TEMPLATE`), `LinkSymbol { kind, flags, a, b, c }`, `LinkTable` (the
  symbols, each once), `Binding` (one value per symbol, in symbol order), `bind` and `place`.
  `bind(table, binding, symbol, value)` returns the symbol's number, adding the symbol and its
  value when the five fields are new; binding a known symbol to another value traps, since a
  compile sees one value per identity. `place(memory, code, table, binding)` allocates code
  memory, links the code's relocations with the binding's values at the writer's address and
  publishes it.
- **`asm_x64.RelocationKind.Value32`.** The 4 bytes at the offset receive the symbol's value
  plus the addend; `Code.link` fails with `LinkError` (`unknownSymbol` false) when the result is
  outside 32 signed bits. One emit form records it: `aluStoreSymbol(op, width, mem, symbol)`,
  `op [mem], imm32` always in the 4-byte constant form. With `movSymbol` (`Absolute64`, already
  there) it covers every raw identity the old backend writes today: the shape version compares
  (`cmp qword [mem], imm32`), the transition atom compare (`cmp dword [mem], imm32`) and
  addresses.
- **Fixtures.** `scripts/encodings.py` generates a `value32MatchesLlvm` test: 48 `aluStoreSymbol`
  forms (the eight ALU operations, both widths, three addressing shapes each, seven values
  between -2^31 and 2^31 - 1), each with its own symbol, linked with the values and compared
  byte for byte with what llvm-mc 22.1.8 assembles for the instruction with that constant.
  The file now holds 1,802 cases, 6 programs and the 48 linked forms.
- **`jit/src/link_tests.silk` (new), three tests.**
  `placingATableWritesTheRawImmediates`: a version compare, an atom compare, the same version
  compare again and a closure address, written once with raw constants (`aluStoreImm`,
  `movImm64`) and once through a table; after `place` the bytes are equal, the repeated version
  is one symbol, and before placing they differ. `value32TakesValuesThatFitIn32SignedBits`: 5,
  2^31 - 1, -2^31 and -1 place into the 4-byte field; 2^31, 2^32 - 1 and -2^31 - 1 fail with
  `LinkError` naming relocation 0. `aSymbolIsBoundOnce`: each of the five fields names a new
  symbol, the same five name the same one.
- `lib.silk` imports `link`, `tests.silk` imports `link_tests`, `docs/jit/HANDOFF.md`'s encoder
  paragraph names `Value32` and the link table.

Nothing calls `link` outside its tests yet: increment 3 writes `Emitter.link` in `x64_opt.silk`
on top of `bind`, and the old backend keeps `jit_runtime.publish` until increment 7 (plan).
No engine file changes.

## Checks (light), on `wt/laneA`

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `scripts/encodings.py --check` | current (1,802 cases, 48 linked forms) |
| `silk test --timeout 900` in `jit` | 103 passed, 0 failed (99 before, plus `value32MatchesLlvm` and the three link tests) |
| `baseline_scripts.py`, release shell | 49 scripts at thresholds 1, 5, 60: all agree |
| differential, every configuration that exists (`plain,observed,baseline,baseline-eager,opt,opt-eager`), `--count 500` | 500 agree, 0 mismatch; 500 programs optimized in `opt` and in `opt-eager` (22,743 and 27,546 functions) |
| interpreter budget | not run: no engine path changed (the engine is the M0 binary, `0b27108...`) |

## Decisions, and why

- **`Value32` takes signed 32-bit values only** (-2^31 to 2^31 - 1). A relocation does not know
  whether its instruction reads the field as 32 bits or sign-extends it to 64 (`cmp qword` with
  an imm32 does); in this range both read the same value, so no width can see a different
  identity. The old backend already refuses shape versions of 2^31 and above for the same
  reason (`ssa_shapes.keyAt`); an atom past 2^31 now fails to link and the function stays in
  baseline code, which fails closed.
- **One new emit form, not a family.** `aluStoreSymbol` is the only raw-immediate shape the old
  backend uses for identities (version and atom compares). Further forms (a register compare, a
  symbolic displacement for `LINK_MEMO_SLOT`) land with the template that first needs them, with
  their fixtures, so no form exists without a user.
- **No data relocations or data image in `LinkTable` yet.** The design gives the table `data`
  and `dataImage` for records in a code block's data area. There is no data area until Step 2's
  `allocateData` (or Step 5's slab), so those fields would be empty and unused; the step that
  adds the area adds them. Likewise there is no `code` list in the table: the code's relocations
  stay in `Code.relocations`, whose `symbol` fields index `LinkTable.symbols`, so they are not
  kept twice.
- **`Binding` has values only, no holds.** In Step 1 the binding is the value the compile saw;
  the counts and watches that keep those values valid are still taken by the existing compile
  path. Step 6 adds `holds` with the binder that takes them.
- **`a`, `b` and `c` until Step 6.** The kinds document Step 6's entity meaning. Until entities
  exist, whatever names the identity within one compile goes there (a stub or tail number, a
  version, an atom, an inline target's index); increment 3's `Emitter.link` fixes the choice
  per kind. Dedupe works on all five fields, so it holds either way.
- **`jit_runtime.publish` stays private in `jit_runtime`, beside `place`.** The plan keeps it
  until increment 7; being private, new code cannot reach a positional publish, so `x64_opt`
  has only `place`. Increment 7 deletes it with the positional symbol lists.
- **All thirteen kinds now.** Their numbers are a persisted format (Step 6), and fixing them in
  one place before any user keeps them from being numbered twice.

## Where the logs are

The session scratchpad, `step1/1l/logs` (checks, tests, release build, baseline scripts,
differential).
