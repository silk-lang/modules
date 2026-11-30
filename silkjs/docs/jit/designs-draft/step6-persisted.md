# Step 6: persisted feedback and code, background compilation

> **Reconciled (30 Nov 2026):** Governed by [`00-runtime-abi-contract.md`](00-runtime-abi-contract.md). Key updates applied from Round 1 council review: (1) `Emitter.link` and `LinkTable` move into **Step 1** from day 1; (2) Step 6 is split into **Part A (persisted feedback/profiles first)** and **Part B (optional persisted native code)**; (3) the **background compile thread is cut from this milestone** (0 ms on the 1-core CPU scoreboard); (4) Part B requires a private trusted cache directory (`0700`), `open` + `fstat` on the open fd (no TOCTOU), SHA-256/BLAKE3 checksum, content-hashed build-ID (not executable `stat`), complete `FunctionKey` (flags + `varRefCount` + `scopeSlots` + all constants), W^X mapping, and selective per-function warm budget (never global `hotEntryBudget = 1`); (5) Step 2 `SiteRecord.word` starts at 0 on load (`SiteWord.version` relocated via `LINK_SHAPE_VERSION`) and layout facts do NOT belong to shapes.

Implementation design for step 6 of `silkjs/docs/jit/plan-2026-11-30.md`. Paths are relative to
`silkjs/modules/` in `silk-lang/modules` (the same files are under `modules/` on the lib-silkjs JIT
branch `claude/project-thread-4okpcj` at `d74b8e9`, which is what this design was read against).
It builds on the designs of steps 1 to 5 in this folder: step 1's register backend `x64_opt.silk`
with safepoint maps among the code bytes, step 2's `CodeMemory.allocateData` and site records,
step 3's allocation site records and templates, step 4's five-word function table, native entries,
`TIER_LOOP` and invariant O1, step 5's `jit_regexp.silk`.

Gate of the step, on the evidence harness (`silkjs/docs/jit/2026-11-30-evidence/`):

- All eight benchmarks under V8 on the fixed-work x20 scoreboard (CPU ms, one pinned core) when
  run warm, that is with the cache file a previous run of the same program wrote.
- The cold run (no cache file; the run writes one) reported in the same table, next to a run
  without the cache flag, so the cost of writing is visible.
- Differential, JIT tests and the interpreter budget pass.

## 0. Decisions in short

1. **One seam for the three parts.** After `ssa_input.inputOf`, a compilation is a pure function
   of plain data: the `FunctionInput` tree (targets, site shapes, double sites, element kinds), the
   `FramePlan`, the value layout and the passes (`x64_lower.lowerEntry` reads nothing else). Persisted
   feedback is that input in symbolic form. Persisted code is a cache of compile(input). Background
   compilation is compile(input) on another thread. Nothing in this step changes what is compiled.
2. **Every runtime identity in code is a typed link symbol.** Today shape versions and atoms are
   immediates (`x64_backend.silk` 2619, 2649, 2666, 2716) and inline targets are positional
   symbols (`ssa.Function.inlineTargets`: symbol `3k` is the cell, `3k + 1` the code, `3k + 2` the
   closure). Step 1's backend emits every such value through one call, `Emitter.link(kind, entity)`,
   which records a relocation and a `LinkSymbol`. A test compiles the same functions in two
   runtimes with different addresses, atom numbers and shape versions and requires the bytes to be
   equal once relocation fields are masked.
3. **Symbols name entities, a binder resolves them.** An atom is named by its string, a function by
   a key (file, line, column, normalized bytecode hash), an object by a heap path from a root, a
   shape by its prototype and property list. The binder resolves fresh compiles (from values the
   snapshot captured) and loaded code (from descriptions) through the same `link.place`. There is
   one link path, not a cold one and a warm one.
4. **Loaded code is correct whatever the profile says.** Each assumption of optimized code is a
   run-time guard (shape version, callee identity, watch bit, tag) or a link-time fact the binder
   checks for fresh code too (section 9). A wrong or stale profile costs exits, never wrong results.
5. **Resolution only where watches may start.** Watches, shape creation and lazy body compiles
   happen only at `TIER` (baseline prologue, at a function's entry) and `TIER_LOOP` (baseline back
   edge), the places step 4's O1 allows. A poll never resolves anything: installing a background
   result at a poll only places code and relinks.
6. **One cache file per program**, named by the user: `--jit-cache=FILE`. Read at runtime setup,
   written at the end of a successful run when something changed, by rename.
7. **The compile thread is feasible in Silk today and buys wall time, not scoreboard time.** The
   scoreboard pins the process to one core and counts user plus system CPU of the whole process
   (`tools/engines.py`), so a second thread's compiling is still counted and shares the core. What
   moves the scoreboard is not compiling at all in the warm run. The compile thread is measured on
   two cores, in wall time, as its own table.

## 1. What the gate needs

| Benchmark | V8 CPU ms | Plan's projection, steady state plus 4 ms | Our compiler today, share of instructions | V8 warm-up excess |
| --- | ---: | ---: | ---: | ---: |
| Richards | 88 | about 40 | 11% | 21 to 25 |
| DeltaBlue | 165 | about 40 to 50 | 12% (497M, about 65 ms) | 87 to 93 |
| Crypto | 349 | about 200 | 6% | noisy |
| RayTrace | 342 | about 155 to 205 | 6% | 100 to 111 |
| EarleyBoyer | 490 | about 370 to 480 | 10% | mostly Earley |
| RegExp | 645 | about 520 | 3% (plus regexp compiles after step 5) | 77 to 97 |
| Splay | 350 | about 190 to 280 | 9% | collector-bound |
| NavierStokes | 252 | about 150 | 2% | 50 to 64 |

The projection assumes no compiling and no warm-up during the run. After steps 1 to 5 the steady
state shrinks by 3 to 15 times while the compiler does not, so cold its share grows to a third or
more of DeltaBlue's run. Warm, the run must link code instead of compiling it, start optimized code
within the first chunk of the run, and spend under 2 ms in the cache (load, resolve, link). The
margins the plan names as thin are EarleyBoyer and RegExp; for those, every millisecond of the
cache counts, and RegExp also needs its compiled programs persisted (increment 7).

## 2. What a compilation reads today, and what lands in the code

Inputs, gathered on the main thread by `jit_runtime.compileOptimized` (`jit/src/jit_runtime.silk`
817):

| Input | Where it comes from | Runtime-specific content |
| --- | --- | --- |
| The function's code and constants | `ssa_input.inputOf` copies `FunctionBytecode.code` | atom operands (runtime atom numbers), inline field keys `version << 16 \| slot` at `pc + 5` of keyed opcodes (`feedback.md` 1) |
| Cached field sites | `siteShapesOf` reads `CompiledTable.siteShapes` (`SiteShapes`, `js_core_types.silk` 2582) | shape versions, holder addresses valid while `shapeEpoch` is unchanged |
| Inline targets | `candidates`: `inline.methodTargets`, `methodTarget`, `knownMethod`, `feedback.snapshot` call targets | `FunctionBytecode` cells, closures (exact targets), watched holders (`KnownMethod.chain`, up to 12), known shapes (versions), owned variable cells |
| Sites that left | `Jit.leftAt`, `leftSeen`, `leftHow` | none: bytecode offsets |
| Array push and pop | `inline.arrayNative` | atoms, native closures |
| Frame | `engineBaseline.shape(bytecode)` (`js_baseline.silk` 452) | `codeWord`, `codeDelta`, `constantsWord`, `constantsDelta`: where this function's bytes live (owned, borrowed from an image) |

Runtime values in emitted code, and their link kind in this design:

| Value | Today | After steps 1 to 5 | Link kind |
| --- | --- | --- | --- |
| Shared stubs | `callSymbol` rel32 | same | `STUB` |
| Own baseline tails and entries (`MARK_MOVED`, `MARK_FINISH`, entry, step tail, construct; step 4's native entries and `MARK_LEAVE`) | positional symbols | same | `TAIL` |
| Inline target cell, code, closure | symbols `3k`, `3k + 1`, `3k + 2` | same | `FUNCTION_CELL`, `FUNCTION_CODE`, `OBJECT` |
| Owned variable cells | symbols after the targets' | same | `VAR_CELL` |
| Watched holders | symbols after the cells | same | `OBJECT` (watched) |
| Array natives | last two symbols | same | `NATIVE` |
| Shape versions in guards | imm32 | imm32, and step 2's `SiteWord.version` | `SHAPE_VERSION` |
| Atoms (`addInPlace`, `atom.value`) | imm32 | same | `ATOM` |
| Transition memo entries (`addInPlace`: `entry + transitionAtom` off r13) | displacement from the base shape's memo slot | same | `MEMO_SLOT` |
| Step 2 site records, step 3 allocation site records | none | data pages, records start at zero, shapes held with a count | `SHAPE_REF`, `TEMPLATE` in the data area |
| Step 4 native call slots | none | `SYMBOL_NATIVE_SLOT` per target | `NATIVE_SLOT` |
| Value layout tags, `RuntimeState` and object field offsets, helper indices, pcs | constants | constants | none: fixed by the build, checked in the file header |

## 3. The link table (`jit/src/link.silk`, new)

```
pub const LINK_STUB: u8 = 1            // a: stub index
pub const LINK_TAIL: u8 = 2            // a: TAIL_* of the function's own baseline code
pub const LINK_FUNCTION_CELL: u8 = 3   // a: function entity
pub const LINK_FUNCTION_CODE: u8 = 4   // a: function entity (inline.codeStart)
pub const LINK_OBJECT: u8 = 5          // a: object entity (closure, holder): its address
pub const LINK_VAR_CELL: u8 = 6        // a: object entity (a closure), b: variable index
pub const LINK_SHAPE_VERSION: u8 = 7   // a: shape entity: ShapeData.version
pub const LINK_SHAPE_REF: u8 = 8       // a: shape entity: its address, the code holding a count
pub const LINK_ATOM: u8 = 9            // a: atom entity
pub const LINK_MEMO_SLOT: u8 = 10      // a: shape entity, b: atom entity, c: property flags
pub const LINK_NATIVE: u8 = 11         // a: native entity
pub const LINK_NATIVE_SLOT: u8 = 12    // a: function entity (step 4's table slot)
pub const LINK_TEMPLATE: u8 = 13       // a: shape entity, b: class id, c: capacity << 8 | extra (step 3)
pub struct LinkSymbol { pub kind: u8, pub flags: u8, pub a: u32, pub b: u32, pub c: u32 }
pub struct LinkTable { pub symbols: List<LinkSymbol>, pub code: List<Relocation>, pub data: List<Relocation>, pub dataImage: List<u8> }
```

- `asm_x64.RelocationKind` gains `Value32`: the 4 bytes at the offset receive the symbol's value,
  which must fit in 32 bits (else `LinkError`). `Absolute64` already serves 64-bit values.
- `Emitter.link(kind, a, b, c) -> u32` (step 1's `x64_opt.silk`) dedupes on the five fields and
  returns the symbol number; the emit helpers take symbol numbers: `cmpVersion(mem, symbol)` emits
  `cmp qword [mem], imm32` with a `Value32` record, `movLinked(reg, symbol)` a `movabs` with an
  `Absolute64` record. There is no emit form that takes a raw version or atom.
- Data relocations write into the code block's data area (step 2's `allocateData`): a site record's
  expected version, an allocation record's shape (with its count) and template words.
- `Lowered.Code` carries the `LinkTable`. `Lowered.inlined` and `Lowered.cells` go (section 16).

The binding: `pub struct Binding { values: List<usize>, holds: List<Hold> }`, one value per
symbol, plus the counts and watches the runtime took for them (`Hold`: kept cell, kept object, kept
shape, atom count, watch). `link.place(memory: &mut CodeMemory, code: &mut Code, table: &LinkTable,
binding: &Binding) -> CodeBlock ! MemoryError | LinkError` allocates code and data, copies,
applies both relocation lists and publishes. It replaces `jit_runtime.publish` and the symbol list
assembly in `compileOptimized`, `compileHeader` and `compileBaseline`.

## 4. Function keys (`jit/src/persist_key.silk`, new)

```
pub struct FunctionKey { pub file: u32 /* string index */, pub line: u32, pub column: u32,
  pub arguments: u16, pub locals: u16, pub stack: u16, pub bytecode: u64 }
```

- `file`, `line`, `column`: the function's file name (`FunctionDebugInfo.filename`) and definition
  position as stack traces report it (engine `inline.functionLocation(bytecode)`, new). A function
  without debug information (`-s`) has no key and is never persisted.
- `bytecode`: `bytecodeHash(rt, function)`, 64-bit multiply-xorshift (`js_code_cache.hashKey`'s
  mixing) over a normalized walk of the final code with `op.opcodeInfo(code, true)`: each opcode
  byte; atom operands as the hash of the atom's bytes (predefined atoms by number, which
  `js_bytecode_image.identity` fixes); the 8 bytes of every inline field key skipped (they change as
  the interpreter runs, `feedback.md` 1); other operand bytes as they are. Then the constants: ints
  and doubles by bits, strings by content, child functions by their arguments, locals and
  definition position (not recursively), anything else by its tag. The walk over atom operands is
  the one `js_binary_object_writer` uses to renumber atoms.
- Lookup is two-level: the loader interns each record's file name once and builds a table keyed by
  `(file atom, line, column)`; a hot report computes that pre-key (a few loads) and computes the
  bytecode hash only on a hit, so functions without a record cost one table probe.

## 5. Entities and the binder (`jit/src/binder.silk`, new)

```
pub const E_ATOM: u8 = 1        // a: string index
pub const E_FUNCTION: u8 = 2    // key index; via: VIA_REPORTED | VIA_CLOSURE (object entity) | VIA_CONSTANT (function entity, constant index)
pub const E_OBJECT: u8 = 3      // root: ROOT_GLOBAL | ROOT_INTRINSIC (class id) | ROOT_ENTERED; steps in the list area; expect: shape entity or NONE; flags: WATCHED
pub const E_SHAPE: u8 = 4       // origin: SHAPE_OWN_OF (object entity) | SHAPE_BUILT (prototype object entity or NONE, property list, layout facts)
pub const E_NATIVE: u8 = 5      // NativeFunctionId family, method, magic
pub struct Entity { pub kind: u8, pub flags: u8, pub state: u8 /* UNRESOLVED, RESOLVED, FAILED */, pub why: u8,
  pub a: u32, pub b: u32, pub c: u32, pub list: u32, pub length: u32, pub value: usize }
pub struct Binder { entities: List<Entity>, lists: List<u32>, strings: List<List<u8>>, keys: List<FunctionKey>, byKey: ..., failures: [u64; 8] }
```

Object path steps (in `lists`): `STEP_OWN atom` (an own plain data property, `inline.ownData`),
`STEP_PROTO` (`inline.prototypeOf`), `STEP_CAPTURED index` (the value in a closure's variable
cell, `inline.ownedCell`). `ROOT_ENTERED` is the closure of the activation that reported the
function: `TIER` and `TIER_LOOP` pass the frame record (step 4's `TIER_LOOP` already does; the
prologue's `TIER` call in `baseline.silk` 2359 gains `rdx = record`). It reaches functions held only
in closures, such as NavierStokes' `FluidField` inner functions.

`Binder.resolve(rt, entity, mode) -> bool`, memoized per entity. Modes: `ENTRY` (at `TIER` and
`TIER_LOOP`: everything allowed) and `QUIET` (at a poll: only entities already `RESOLVED`; nothing
else may run there). Rules, in dependency order:

| Kind | Resolution | Checks | Held for the runtime's life |
| --- | --- | --- | --- |
| Atom | `inline.internAtom(rt, bytes)` | none | one atom count |
| Function | `VIA_CLOSURE`: resolve the object, `inline.closureBytecode`; `VIA_CONSTANT`: resolve the parent, constant `i`; `VIA_REPORTED`: `byKey`, filled at every hot report. A lazy stub gets its body (`inline.ensureBody`, new; the compile a first call makes, no JavaScript runs) | the full key matches; `inline.plainTarget` where the code inlines it | `inline.keep` |
| Object | root, then each step; a step that meets a getter, a proxy or an exotic object fails | `expect`: the object's own shape matches the description (section 6.3); `WATCHED`: `inline.watchHolder` if not watched yet | `inline.keepObject` (today's `keepClosure`, renamed) |
| Shape, own | after its object's watch, the object's current shape | it matches the description | step 2's counted reference |
| Shape, built | `inline.materializeShape(rt, prototype, atoms, flags) -> ?shape` (new): find or create along the transition machinery from the prototype's empty shape, so an object the program builds later gets the same interned shape; the materializer holds each intermediate shape, so `findTransition` never extends one in place | hashed; layout facts (step 2's slot plan, step 3's capacity) equal to the description, or seeded when the shape is new and undecided | counted reference |
| Native | `inline.realmNative(realm, family, method, magic)` (new) | identity | kept object |
| Memo slot, template, native slot, tail, stub | computed from resolved entities (`inline.memoSlot`, `js_compiled_alloc.template`, step 4's slot of the callee, which links the callee's baseline code first, from the cache or compiled) | a template equals the recorded one word for word | as the record |

A failure records its kind and reason in `failures` (printed by `--jit-stats` as
`cache-unresolved:<kind>:<why>`), so a warm run that compiles instead of linking says why.

Cold compiles use the same table. `Snapshot.capture` (section 10) creates entities already
`RESOLVED` with the values it saw (an inline key's version, a candidate's cell, a holder's address)
and no description; descriptions are added only by the writer at the end of the run (section 6.2).

## 6. Persisted feedback (part a)

### 6.1 The profile

The unit of feedback is the input a compilation used, kept per installed artefact:

```
pub struct SymInput {                   // jit/src/profile.silk, new
  pub function: u32,                    // function entity
  pub keyed: List<KeyedSite>,           // pc, shape entity, slot: the inline keys in the input's code copy
  pub siteShapes: List<SymSiteShape>,   // pc, count, per pair: receiver shape entity and slot, or receiver and holder shape entities and slot
  pub doubleSites: List<u32>,           // with repeats, as compileOptimized builds them (a site named twice is stepped)
  pub elementKinds: List<u32>,
  pub targets: List<SymTarget>,         // pc, callee function entity, atCall, chained, exact closure object entity or NONE, owned mask,
                                        // known: shape entities and lengths, holders: object entities (WATCHED); input: SymInput (nested)
  pub arrayPush: u32, pub arrayPop: u32 // atom entities or NONE, with their native entities
}
pub struct ProfileRecord { pub kind: u8 /* OPTIMIZED, OSR */, pub pc: u32, pub depth: u32, pub input: SymInput, pub outcome: u8, pub leftAt: List<u32> }
```

`Jit` keeps, per installed artefact, the runtime form it compiled from (`Snapshot`: the
`FunctionInput` tree plus the entities its numbers came from). A function given back to baseline
code keeps its last record with the sites it left at, so a warm run does not learn them again. A
refusal by the translator or verifier is recorded as `outcome = REFUSED` with the bytecode hash
(deterministic for the same input), so the warm run does not compile it to refuse it again.

### 6.2 Writing (symbolization, at the end of the run)

`jit/src/persist_write.silk`, called from the new `runtimeFinish` hook (section 12):

1. **Versions to shapes.** Inline keys and `SiteShapes` hold versions, not shapes. `inline.liveShapes`
   (new) lists the runtime's interned and parked shapes; the writer maps version to shape once.
   Holders' own shapes (unhashed after `watchHolder`) come from the holder objects the snapshot kept.
   A version no live shape has any more drops what names it. Once step 2's site records hold counted
   shapes, the snapshot captures the shape and this map is only for inline keys.
2. **Shapes to descriptions.** `inline.describeShape(rt, shape, out)` (new): prototype, hashed,
   `(atom, flags)` per property in order, layout facts.
3. **Objects to paths.** One breadth-first walk from the roots, `ROOT_ENTERED` of each compile (the
   snapshot keeps the entered closure), then the global object, then the intrinsic prototypes by
   class id, over own plain data properties (`inline.ownDataEntries`, new) and captured cells, depth
   at most 6, 20,000 objects at most per write, stopping when every wanted address has a path.
   Shortest path wins.
4. **Functions to vias.** A function cell that is a closure's bytecode on a path gets `VIA_CLOSURE`;
   one that is a constant of a function with a via gets `VIA_CONSTANT`; one that was reported gets
   `VIA_REPORTED`.
5. **Atoms to strings** (`inline.atomBytes`).

An entity without a description makes the writer drop every code entry that names it and the
feedback items that name it. `--jit-stats` prints `cache-dropped:<kind>`.

The cost lands in cold runs only, and is reported (`cache-write-ns`).

### 6.3 Reading and the warm start

At runtime setup (`jitRuntimeSetup`) the JIT reads the file (section 8), checks the header and
builds the binder's tables and the pre-key table. Nothing is resolved yet. With at least one
record it sets `runtime.setHotEntryBudget(rt, 1)`, so every function is reported at the poll after
its first entry. Then:

1. `jitHotFunction` (a poll): pre-key, then the key. No record: `hotness.rearm(bytecode, threshold)`
   (new, `engine/src/js_hotness.silk`) restores the normal threshold and nothing else happens. A
   record: link its baseline code entry (stubs only, allowed at a poll) or compile baseline code,
   then `engineBaseline.countFrom(bytecode, 1)`.
2. The next entry reaches the baseline prologue, which reports `TIER`; `jitTierUp` resolves the
   optimized code entry in `ENTRY` mode and places it (section 7). The entry that reported goes on in
   baseline code, the next runs optimized code. A loop in the first activation reaches `TIER_LOOP`,
   which links the OSR entry for `(pc, depth)` the same way.
3. A code entry that does not resolve: `countFrom(bytecode, 4 << retry)` and try again, at most
   three times (a prototype still being built at first entry is the usual cause, which the `expect`
   check catches before a watch is wasted). Then the profile path: `profile.toInput(binder, record)`
   builds a live `FunctionInput` from `inputOf(live bytecode)` with the record overlaid (resolved
   inline keys written into the copy at `pc + 5`, site shapes, double sites, element kinds, targets
   resolved recursively, known shapes and holders watched), dropping items whose entities failed,
   and submits it to the compile queue. Without a code entry (profile only) step 3 is taken at once.

The record replaces the warm-up the cold run spent learning: `--jit-opt=20` entries, the site
caches filling, and the recompiles after exits (35 of DeltaBlue's 80 compiles today).

## 7. Persisted code (part b)

```
pub struct CodeEntry {                  // jit/src/persist_file.silk
  pub kind: u8,                         // BASELINE, OPTIMIZED, OSR, REGEXP
  pub function: u32,                    // function record, or regexp program index
  pub pc: u32, pub depth: u32, pub start: u32, pub end: u32,   // OSR: header, depth, OsrEntry range
  pub bytes: Blob, pub relocations: Blob, pub links: Blob, pub data: Blob, pub dataRelocations: Blob,
  pub marks: Blob,                      // BASELINE: the (offset, pc, what) map compileBaseline reads MARK_* from
  pub entries: [u32; 5],                // offsets of the entry kinds of step 4's table (plain, construct, resume, native, native construct)
  pub callWords: u32, pub genericSites: u32, pub profile: u32, pub hash: u64 }
```

Code bytes already carry exits, exit chunks and safepoint maps (step 1: maps are RIP-relative records
after the exit tables), so nothing else of the backend's output needs saving. Data areas are saved
as their initial image (step 2 and 3 records start at zero) with their relocations.

Placing a loaded entry, `persist_link.place(jit, entry, record, mode)`:

1. Verify the entry's blob hash.
2. Resolve every link symbol (section 5) in `ENTRY` mode; any failure leaves the entry unplaced.
3. `link.place` with the binding; a `LinkError` (a value past 32 bits, a target out of rel32 reach)
   counts as a failure of the entry.
4. `engineBaseline.link` or `relink` with all five entry words, as a fresh compile does; set the
   tier state, `optimized` and `cache-linked` counters.

With `--jit-cache-verify` (tests only) step 3 is followed by a compile from the record's input and
a byte compare of both placed blocks: they must be equal.

Baseline code is persisted too: its only symbols are stubs and its own data, so it links at a poll,
and a warm run compiles nothing at all for the functions it saw. Regexp programs (step 5) are
keyed by the program's bytes and `wide`, stored in full, and placed at `jitRegExpHot` when the
bytes compare equal.

## 8. The cache file (`jit/src/persist_file.silk`)

All integers little-endian. One file, read whole into memory (`js_libc_platform.readFile`) and never
mapped executable: code is copied into `CodeMemory` when placed.

```
Header, 80 bytes
  0   "SILKJSJC"
  8   format: u32 (1), flags: u32 (0)
  16  executable: st_dev u64, st_ino u64, st_size u64, st_mtime_ns u64 of /proc/self/exe (js_os_platform.stat)
  48  engine: u64, js_bytecode_image.identity()
  56  layout: u32, hash of value_layout.probe()
  60  fields: u32, hash of js_compiled_objects.fieldLayout(), the baseline frame constants and BaselineSettings
  64  sections: u32, reserved: u32
  72  total length: u64
Section table: sections x { kind u32, reserved u32, offset u64, length u64, hash u64 }
Sections
  STRINGS     u32 count, then { u32 length, u8 wide, bytes } (atoms, file names)
  KEYS        FunctionKey records
  ENTITIES    Entity records without state or value; LISTS: u32 words (steps, property lists, chains)
  FUNCTIONS   per key: baseline Shape (the eight u32 fields of js_baseline.Shape), first record, record count, first code entry, entry count, outcome
  PROFILES    SymInput trees, LEB128 integers, depth first
  CODE        CodeEntry records; BLOBS: the bytes they point into
```

- Identity: the executable's stat tuple is the build identity (a rebuild or a copy changes it, which
  only costs a cold run); engine, layout and field hashes are checked too and name the reason in
  `cache-rejected:<why>`. Any header mismatch ignores the whole file, and the run writes a new one.
- Hashes: the small sections are hashed at load; code blobs only when their entry is placed.
- Trust: machine code from this file is executed, so the file and its directory must belong to the
  effective user and not be writable by group or others (`stat` mode bits), else
  `cache-rejected:untrusted`.
- Writing: when the run loaded nothing, or placed something it compiled, or unlinked a loaded entry,
  or learned a site. The writer serializes this run's records plus the loaded records of functions
  this run never reported (other entry points of the same program keep their entries), writes
  `FILE.<pid>.tmp` with `cli_io.writeFile` and renames it over `FILE` (`js_os_platform.rename`). A
  crash leaves a stray temporary file, never a partial cache. `--jit-cache-bytes=N` (default 64 MB)
  bounds the code blobs; profiles are always kept.
- Flags: `--jit-cache=FILE`; `--jit-cache-bytes=N`; `--jit-cache-code=0` reads and writes profiles
  but no code entries (the fallback path, for the differential and the warm-profile column);
  `--jit-cache-verify` (tests: section 7).

## 9. What a load verifies, and why loaded code is correct

Verified on load: the header (section 8); per function, the pre-key, the full key and the baseline
`Shape` (code entries read bytecode and constants through `codeWord`/`codeDelta`, which differ for a
function borrowed from an image); per code entry, its hash and every link symbol with the checks
of section 5.

Why that is enough. Optimized code relies on two kinds of fact.

- **Guarded at run time**, so a wrong value only costs an exit or a slow path: every shape version
  (`cmpVersion`, step 2's site words), callee identity (`check.callee` by cell, exact targets by
  closure address, the chain's `is.callee`), the watched bit of a known method's holders, tags and
  kinds, the array natives, the shape epoch read from `RuntimeState`.
- **Established at link time**, and checked by the binder for fresh code and loaded code alike:
  1. the bytecode of the function and of every inlined callee is the one the code was compiled
     from, since exits, inlined frames (`ssa.ExitFrame`) and steps name their pcs: the key's
     bytecode hash, checked for every function entity;
  2. a `VAR_OWNED` cell is detached and initialized (the read has no test): `inline.ownedCell` is
     nonzero;
  3. a known method's holder is watched and holds that closure when the watch starts: the `expect`
     check, then `watchHolder`;
  4. a shape's layout facts that slot offsets follow from (steps 2 and 3): checked or seeded;
  5. a template's words: recomputed and compared;
  6. the stubs, the helpers' ABI, field offsets and the value layout: the build identity.

Every symbol's value is held for the runtime's life (`Hold`), so no relocated address can dangle.

**Exits and deopt.** An exit leaves to the function's own baseline code through `TAIL` symbols,
resolved against the baseline code linked in this run (compiled or loaded), with the frame state
its records describe at pcs the bytecode hash guarantees. `jitFrameLeft`, `noteLeft`, the
`EXIT_BURST` rule and steps are unchanged: loaded code that leaves too often is given back to
baseline code, the site joins `leftAt`, and the next compile is a fresh one, from the live caches
merged with the record (the record's double sites and targets are kept; live inline keys and site
shapes win where both exist). The loaded entry is then stale: the writer replaces it with the new
artefact's entry. `--jit-stats` counts `cache-exits` (guard exits of loaded code) so a warm run
whose loaded code exits more than the cold run's did shows it.

## 10. Background compilation (part c)

### 10.1 The job

`jit/src/compile_queue.silk`, new:

```
pub struct Job { pub id: u32, pub kind: u8 /* BASELINE, OPTIMIZED, OSR, REGEXP */, pub function: u32, pub generation: u32,
  pub pc: u32, pub depth: u32, pub input: FunctionInput, pub plan: FramePlan, pub layout: ValueLayout, pub passes: u32,
  pub baselineShape: Shape, pub program: List<u8> }
pub struct Done { pub id: u32, pub outcome: Lowered, pub cost: Cost, pub dump: List<u8> }
struct Lists { queued: List<Job>, done: List<Done>, cancel: bool }
struct Shared { lists: Mutex<Lists>, wake: u32 }
pub struct Queue { shared: Arc<Shared>, thread: Option<JoinHandle<i32>>, inline: bool, pending: List<Pending> }
struct Pending { id: u32, binding: Binding, snapshot: Snapshot }   // main thread only
```

`Job` holds plain data only (`FunctionInput` is lists of integers and a code copy). Heap pointers
never cross: they stay in the main thread's `Binding` and `Snapshot`.

- `Snapshot.capture` (main thread, at `TIER` or `TIER_LOOP`, mode `ENTRY`): what
  `compileOptimized` does before `lowerOnFrame` today: park the count, watches, `candidates`,
  `siteShapesOf`, the left sites, the array natives, `inputOf`, with entities and holds recorded.
  The tier state becomes `TIER_QUEUED` and `BaselineInfo.generation` is the job's.
- `x64_lower.compile(job) -> Done` (worker): `lowerEntry` from `translate` on, which reads only the
  job. Dumps are built into `Done.dump` and printed at install, so `--jit-dump` keeps its order.
- Install, at a poll: the engine's poll sees `CompiledTable.ready` and calls the JIT's install entry
  (section 12). For each `Done`: drop it if the function's generation or state changed (given
  back, runtime closing); else `link.place` with the pending binding, `link`/`relink`, set the tier.
  Install resolves nothing (`QUIET`), so a poll still changes no shape.
- Refusals are installed the same way (tier state `TIER_REFUSED` with the reason), so state changes
  only at install.
- Teardown (`runtimeFinish`, then destroy): set `cancel`, wake the worker, join it, drop `done`. The
  writer runs after the join.

Baseline compiles use the queue too (input: the code copy and the baseline `Shape`); the function
keeps interpreting until its baseline code is installed. OSR compiles from `TIER_LOOP` are queued;
the activation goes on in baseline code and enters optimized code at a later back edge after the
install, as step 4 already allows for a missing artefact.

### 10.2 What Silk gives today

| Need | Available | Where it is used already |
| --- | --- | --- |
| A native thread | `silk.concurrency.thread_native.NativeThread.spawn`, `JoinHandle` | `engine/src/js_preparse_pool.silk` 392 |
| Wake and wait | `silk.concurrency.atomic.Atomic.wait`, `notifyAll`, `load`, `store`, `compareExchange` | the preparse pool's `P_GENERATION` |
| Shared lists | `silk.concurrency.sync.Arc<Mutex<T>>`, `impl Transferable` and `Concurrent` | `engine/src/js_code_cache.silk` |
| An allocator both threads can use | `Allocator.systemAllocatorProvider()`; lists made and dropped under it on either thread | the code cache's tables |
| No global mutable state in the compiler | true: `jit/src` has no `static` state; `value_layout.probe` is pure | |

To add: `impl Transferable` for `FunctionInput`, `CallTarget`, `SiteShape`, `KnownShapes`,
`FramePlan`, `ValueLayout`, `Code`, `LinkTable`, `Lowered`, `Cost`, `Job`, `Done`. `CodeMemory` stays
main-thread only. `SILKJS_PREPARSE_THREADS` does not govern this thread; `--jit-compile-thread=0`
selects the inline executor: the main thread runs `compile(job)` at submission and the result is
installed at the next poll, through the same `Done` and install path. Tests with exact counts use
it, and the differential runs both.

### 10.3 What it buys

On one pinned core (the scoreboard) nothing: the worker's CPU is counted and shares the core. On two
cores the main thread keeps running baseline code while the optimizer works, so wall time drops by
up to the compile time. The step reports both; the old plan's gate for background compiling,
compiler instructions on the main thread under 1% on all eight (callgrind
`--separate-threads=yes`), is reported as a check of this part.

## 11. A run, end to end

Cold (`--jit-cache=FILE`, no file): as today, except that compiles go through the queue and every
artefact keeps its `Snapshot`; at the end `runtimeFinish` joins the worker, symbolizes and writes.

Warm (FILE from an earlier run of the same program):

| When | What |
| --- | --- |
| Runtime setup | read FILE (about 0.3 to 2 MB), check the header, build tables; hot entry budget 1 |
| First entry of f, next poll | report; pre-key hit; baseline code entry placed (or compiled); `countFrom(f, 1)` |
| Second entry | `TIER`: resolve the optimized entry (atoms, functions, paths, watches, shapes), place, relink |
| Third entry on | optimized code |
| First loop of a long activation | `TIER_LOOP`: OSR entry for `(pc, depth)` placed |
| End | nothing new: no write |

## 12. Engine changes

The engine never imports `modules/jit`; every addition is a function the JIT calls or storage and
entry points the embedder lends, as `siteShapes`, `kept` and `serviceEntry` are today.

| File | Change |
| --- | --- |
| `engine/src/js_core_types.silk` | `CompiledTable.ready: u32` (written by the compile thread with a release store), `installEntry: ?*const u8` and `installData: ?*mut u8` (the embedder's install function, C ABI, like `serviceEntry`) |
| `engine/src/js_interrupts.silk` | `deliverHot`'s fast path also returns early only when `ready` is 0 (relaxed load); the slow path exchanges it to 0 and calls `installEntry`. One load and branch per poll, about once per 10,007 counted back edges and calls |
| `engine/src/js_hotness.silk` | `rearm(bytecode, entries)` |
| `engine/src/js_compiled_persist.silk` (new; `js_compiled_inline` stays about inlining) | `functionLocation`, `internAtom`, `atomBytes`, `ownData`, `ownDataEntries`, `prototypeOf`, `globalObject`, `intrinsicPrototype(realm, classId)`, `describeShape`, `materializeShape`, `liveShapes`, `memoSlot`, `realmNative`, `ensureBody` |
| `engine/src/js_compiled_inline.silk` | `keepClosure` becomes `keepObject` (any object; the callers are the JIT's) |
| `engine/src/cli_options.silk`, `qjs_launch.silk` | `runtimeFinish` and `runtimeFinishData` beside `runtimeSetup`, called after `qjs.execute` when the status is 0, before `session.close` |

None of these is on an interpreter path except the poll's extra load. The budget check (0.5% on
the eight benchmarks, cachegrind, interpreter only) runs in increments 2 and 4.

## 13. Tests

**Golden SSA** (`jit/tests/golden/persist/*.js`, `*.ssa`; driver `jit/src/persist_tests.silk`). For each
script: run it in runtime A, take the first compile of each named function, print its SSA with link
symbols written as entity names (`shape#3{GLOBAL.Packet.prototype; link,id,kind,a1,a2}`,
`fn{t.js:12:5}`) instead of numbers; write the profile, read it in a fresh runtime B with other
addresses, atom numbers and versions (allocate and intern filler first), build the input with
`profile.toInput`, compile, print. Both prints must equal the checked-in `.ssa`. Cases: Richards'
`schedule` and `runTask` chain, DeltaBlue's `Plan.execute`, a known method with a two-level
holder chain, a site with four receiver shapes, double sites and stepped sites from exits, an OSR
artefact, a target reached only through `ROOT_ENTERED`.

**JIT unit tests** (`silk test` in `jit`):
- `link_tests.silk`: `codeIsRuntimeIndependent`: the golden scripts plus `tests/baseline/t30` to `t42`
  compiled in two perturbed runtimes; bytes equal with relocation fields masked, link tables equal
  after entity naming. `Value32` overflow gives `LinkError`.
- `persist_tests.silk`: key stability across runtimes and across inline key refills; the key changes
  with one edited constant, one atom, one opcode; a file round trip; each header field mismatch,
  a truncated file, a wrong section hash and a group-writable file are rejected with their reason;
  `--jit-cache-verify` byte equality for every code entry of the golden scripts.
- `compile_queue_tests.silk`: inline and threaded executors give the same placed bytes; a job whose
  function was given back before install is dropped; cancel and join at teardown with jobs queued
  and one running; 1,000 jobs through the thread under `--jit-dump` keep dump order.
- `jit_engine_tests.tagsAndGenericSitesStayCompiled`: its counts move with install at a poll; it runs
  with `--jit-compile-thread=0` and the deopt totals are rechecked before the numbers are updated.

**Engine tests** (`engine/src/js_compiled_persist_tests.silk`): `materializeShape` before any object
of a class exists, then `new F()` built by the interpreter, by a constructor plan and by step 3's
template: the same shape cell, version and layout; `ownData` declines getters, proxies, exotic
objects; `internAtom`/`atomBytes` round trip for one-byte and wide strings; `ensureBody` on a lazy
stub equals the body a call compiles.

**Scripts** (`jit/scripts/baseline_scripts.py --warm`): every `tests/baseline/*.js` runs cold with a
cache, warm, and warm again with the same file; all three outputs and exit codes equal the
interpreter's; the warm runs print `cache-linked` above zero for every script that has optimized
functions and `cache-written 0` on the third run. New scripts:
- `t50` a prototype built after its first method call (the retry path; the watch not wasted);
- `t51` the same class with its properties added in another order on the warm run (built shapes do
  not match; guards fail; output right);
- `t52` a method replaced on the warm run before and after its code is placed (t40's changes, loaded);
- `t53` callees only reachable through closures (`ROOT_ENTERED`, `STEP_CAPTURED`);
- `t54` a lazily compiled callee inlined by loaded code;
- `t55` two scripts whose functions share file, line and column (keys collide on the pre-key,
  differ on the hash);
- `t56` a getter installed on the warm run where the cold run had a data property (paths fail).

**Differential** (`engine/scripts/differential.py`). A configuration becomes a list of phases run in
order with a shared `{cache}` path; every phase's output is compared with the baseline config.
New configurations, 1,500 programs each:
- `opt-thread`: the gate flags with the compile thread;
- `opt-warm`: `opt` with `--jit-cache={cache}`, twice;
- `opt-warm-eager`: trained with `opt-eager`'s thresholds (early, unsettled feedback), run with the gate flags;
- `opt-warm-profile`: as `opt-warm`, the second phase with `--jit-cache-code=0` (profiles only), the fallback path;
- `opt-warm-cross`: the generator emits programs whose value mix and property order depend on
  `scriptArgs[1]`; trained with variant 0, run with variant 1, compared with plain variant 1. This is
  the test of decision 4.

**Benchmarks**: the eight at fixed work print `done` cold and warm with the gate flags, with and
without the thread; a long Richards run warm (it once caught a count bug nothing else did).

## 14. Measurement and the gate

Machine and harness of the evidence folder: `taskset -c 1`, user plus system CPU of the whole
process, interleaved and rotated rounds, median per cell, 5 rounds (15 for any cell within 5% of
V8, since single runs on this host move up to 50%).

`tools/engines.py` gains phases: an engine named `NAME@cold` runs with `{cache}` deleted first; an
engine named `NAME@warm` gets one untimed training run per benchmark (its own command) at the start,
and the trained file copied over `{cache}` before each timed run; after a warm run the tool checks
the file is unchanged and marks the cell `rewrote` otherwise. Columns:

```sh
FIXED=modules/jit/prof/bench/fixed python3 tools/engines.py --rounds 5 --cpu 1 --out step6.json \
  v8=node \
  v8@warm='env NODE_COMPILE_CACHE={cache} node' \
  ours="$SHELL_BIN --jit-opt=20 --jit-threshold=20" \
  ours@cold="$SHELL_BIN --jit-opt=20 --jit-threshold=20 --jit-cache={cache}" \
  ours@warm="$SHELL_BIN --jit-opt=20 --jit-threshold=20 --jit-cache={cache}"
```

`NODE_COMPILE_CACHE` (node 22) caches bytecode only; it is reported so the comparison is not only
against a cold V8. The gate is `ours@warm` under `v8` on all eight. Reported with it:

- **Instructions** (cachegrind, whole process) cold and warm, and `breakdown.py` split by region
  with a new `cache` group (`persist_*`, `binder`, `link`); warm: compiler under 1%, cache under 2 ms.
- **Warm-up**: `make_warm.py`'s chunk runners under `ours@cold` and `ours@warm`: first chunk against
  the steady chunk median; warm should be within 1.25 times on every benchmark but Splay.
- **Counters** from `--jit-stats`: `cache-linked`, `cache-profile-compiled`, `cache-unresolved:*`,
  `cache-exits`, `compile-ns-main`, `compile-ns-thread`, `cache-load-ns`, `cache-link-ns`,
  `cache-write-ns`, `cache-written`, `cache-bytes`.
- **The compile thread**, a second table on `--cpu 1,2` in wall time: `ours` with
  `--jit-compile-thread=0` and `=1`, and main-thread compiler instructions (callgrind
  `--separate-threads=yes`).
- **Interpreter budget**: `python3 scripts/v8bench.py --instructions old new` in `engine`.

Results go to `silkjs/docs/jit/<date>-step6/` with the JSON and the command lines, as the evidence
folder does.

## 15. Increments

Each ends with its check; all earlier checks keep passing. Days are estimates.

1. **Measurement first** (half a day). `engines.py` phases, the `v8@warm` column, chunk runners for
   cold and warm. Check: the table for the state steps 1 to 5 left, `ours` only, saved; the cold and
   warm columns equal `ours` (no cache yet) within noise.
2. **Link table** (3 days; needs step 1's backend). `link.silk`, `Value32`, `Emitter.link`, entities
   for fresh compiles, `link.place`; `compileOptimized`, OSR and baseline compiles place through it.
   Check: `codeIsRuntimeIndependent`; optimized code instructions on the eight within 0.1% of before
   (same encodings); scripts, `silk test`, differential `opt`, `opt-eager`.
3. **Compile queue** (3 to 4 days; after 2, in parallel with 4). `compile_queue.silk`, `Snapshot`,
   install at a poll, engine `ready` and `installEntry`, `--jit-compile-thread`. Check: queue tests;
   differential `opt-thread` and `opt` with the inline executor; interpreter budget; two-core wall
   table and main-thread compiler share.
4. **Keys and the file** (2 days; in parallel with 2 and 3). `persist_key.silk`, `persist_file.silk`
   with header, sections and hashes, `--jit-cache`, `runtimeFinish`, trust and rename; the file holds
   keys and baseline Shapes only. Check: persist tests for keys and rejection; `cache-functions`
   counts on the eight; a run with the flag costs under 1 ms over one without (start-up, empty file).
5. **Binder, symbolization, profiles** (4 days; after 2 and 4). `binder.silk`, the engine's
   `js_compiled_persist.silk`, `persist_write.silk`, `profile.silk`, warm start (budget 1, `rearm`),
   `profile.toInput`, retries. Check: golden SSA tests; engine persist tests; scripts `--warm` with
   code entries disabled; differential `opt-warm-profile`, `opt-warm-cross`; on the eight, warm with
   profiles only: compiles per function 1 (no recompiles where the cold run had none at its end).
6. **Code entries** (3 to 4 days; after 5). `CodeEntry`, `persist_link.place`, baseline and OSR
   entries, staleness and the write rule, `--jit-cache-verify`. Check: verify mode on all scripts and
   the eight; scripts `--warm` including t50 to t56; differential `opt-warm`, `opt-warm-eager`; the
   eight warm print `done` with `cache-written 0` and compile time under 1% of instructions.
7. **Regexp programs** (1 day; after step 5 and increment 6). `REGEXP` entries. Check: step 5's
   `--jit-regexp-check` on the warm RegExp run; `regexp-compiled 0` warm.
8. **The gate** (2 to 3 days). The full table, instructions, chunks, counters. Misses are read from
   `cache-unresolved:*` and `cache-exits` first. Check: section 14's gate.
9. **Deletions and docs** (1 day). Section 16; `docs/jit/persisted.md` from this design with the
   measured tables; `optimizer.md` (Tier-up, Shape facts' rule on where watches start) and
   `compiled-entry.md` section 4 point to it.

## 16. What is deleted at the end

- The positional symbol convention: `ssa.Function.inlineTargets`' "symbol `3k`, `3k + 1`, `3k + 2`"
  contract, `Lowered.inlined`, `Lowered.cells`, and the symbol list loops of `compileOptimized` and
  `compileHeader` (`jit_runtime.silk` 922 to 977 and 1444). The link table replaces them.
- `jit_runtime.publish(memory, code, symbols: &[usize])`: `link.place` replaces it.
- Emit forms that take a raw shape version or atom (`aluStoreImm(Cmp, ...)` against
  `versionOf(key)`, `protoKey >> 16`, the `transitionAtom` compare): `codeIsRuntimeIndependent`
  keeps them from coming back.
- The synchronous compiles inside `jitTierUp`, `jitHotFunction` and step 4's `jitLoopTier`: they
  capture and submit; `compileNanoseconds` splits into `compile-ns-main` and `compile-ns-thread`
  with no total kept beside them.
- `jit_engine_tests.compiledCodeLoadsIntoAnotherRuntime`, `AotCase`, `AOT_SUM`, `AOT_FIELDS`,
  `aotSession`: the persist round trip and verify tests cover more.
- `keepClosure` (renamed `keepObject`, no alias).
- The header comment of `jit_runtime.silk` ("Compilation happens in the hot function report") and
  `compiled-entry.md` section 4's description of what AOT would need.

## 17. Risks

| Risk | Why it is real | Answer |
| --- | --- | --- |
| Built shapes are not the program's shapes | Constructor plans, keyed shapes, dictionary mode and slot plan sampling may build a class's objects another way than the transition walk | The engine test of section 13 on every construction path. A mismatch shows as `cache-exits`; the entry is then given back and recompiled live, which costs what a cold run costs |
| Objects without paths | Classes in closures, objects reachable only from the stack | `ROOT_ENTERED` with captured cells; otherwise the profile path compiles at first entry, which still saves warm-up but not compile time. `cache-dropped:object` names them |
| A watch started too early | First entry happens while a prototype is still being built | `expect` checks the holder's shape before watching, and retries; t50 |
| Background compiling shows nothing on the scoreboard | One core, CPU counted | Reported separately in wall time on two cores; the gate rests on warm code |
| The warm gate needs steps 1 to 5 | The projection's steady state is theirs | Increment 8 measures what they left; cold and warm both reported |
| Build identity by stat | A rebuild or copy of the binary changes it | Conservative: it costs one cold run. Shipping caches to other machines needs a content identity of the build; the header has room for it later |
| Executing code read from disk | The file is machine code | Ownership and mode checks; never mapped executable; checksums against truncation, not against an attacker who can write the user's files |
| Write cost in cold runs | Path search and shape descriptions at exit | Bounded walk, measured (`cache-write-ns`); cold is reported with and without the flag |
| Silk ownership across threads | `Transferable` bounds on the job types, lists freed on the other thread | Increment 3 alone; the inline executor keeps the install-at-poll design working if a bound needs a change upstream |

## 18. Dependencies and conflicts

- **Step 1** must land first: increment 2 changes its emitter (`Emitter.link`, no raw identities)
  and its compile entry (`Lowered` with a link table). Coordinate early so step 1 emits through
  `link` from its first increment instead of retrofitting.
- **Step 2**: `SiteWord.version` entries are `SHAPE_VERSION` data relocations while `SiteRecord.word`
  starts at 0 on load (lazily filled and retained by `jitLog`, per `00-runtime-abi-contract.md`).
  Layout facts are proved per-object by `check.layout`, NOT stored on shapes.
- **Step 3**: allocation records' shapes and templates are `SHAPE_REF` and `TEMPLATE` data
  relocations; `materializeShape` must agree with `allocCapacity` and templates.
- **Step 4**: `link`/`relink` with five words, native slots as `NATIVE_SLOT`, OSR artefacts keyed by
  `(pc, depth)`, `TIER_LOOP` passing the record, O1 for where resolution may run.
- **Step 5**: `jitRegExpHot` places a stored program before compiling one.
- Files shared with other steps: `jit/src/jit_runtime.silk` (`compileOptimized`, `jitTierUp`,
  `jitHotFunction`), `jit/src/x64_lower.silk` (`Lowered`), `jit/src/asm_x64.silk`
  (`RelocationKind`), `jit/src/code_memory.silk` (data areas), `engine/src/js_core_types.silk`
  (`CompiledTable`), `engine/src/js_interrupts.silk` (`deliverHot`), `engine/src/js_compiled_inline.silk`.
