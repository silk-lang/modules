# Step 2: slots inside the object, shape word guards, coalesced store counts

> **Reconciled (30 Nov 2026):** Governed by [`00-runtime-abi-contract.md`](00-runtime-abi-contract.md). Key updates applied from Round 1 council review: (1) land `check.layout` (in-cell proof) alone first alongside early coverage (known/scoped functions + OSR from Step 4); (2) region-based coalesced store counts (`check.word`) are **conditional** on Richards missing 1.20x V8 after `check.layout`; (3) if enabled, `ssa_regions` MUST settle before **every** safepoint (hard AND soft, including `equals`, `FIELD_STEPS`, `SERVICE_ALLOC`, element slow paths) or exclude the loop from tagging; (4) Step 3's fresh objects are never born tagged (`QUEUE` drop on tagged store); (5) `SiteRecord.word` starts at 0 on persisted load while `SiteWord.version` is relocated via `LINK_SHAPE_VERSION`.

Implementation design for step 2 of `silkjs/docs/jit/plan-2026-11-30.md`. Paths are relative to
`silkjs/modules/` in `silk-lang/modules` (the same files are under `modules/` on the lib-silkjs JIT
branch `claude/project-thread-4okpcj` at `d74b8e9`, which is what this design was read against).
It builds on the step 1 design (`step1-register-backend.md`): the register backend `x64_opt.silk`,
uncounted frames, safepoints with stack maps, `jitDisplaced`, held mode and `reconcile`.

Gate of the step, on the evidence harness:

- Richards steady state within 5% of V8's (the plan's model: 36.0 ms against 35.3).
- Interpreter instructions within 0.5% (cachegrind, the eight benchmarks at fixed work).
- Differential and JIT tests pass.

## 0. Decisions in short

1. **No engine layout change.** The engine already keeps the slots of most objects inside the
   cell: `js_object_allocate.inlineNode` places them over the payload of a plain object and in the
   tail of other classes, and `ObjectData.slotList` (a `ThinList`) points there. What costs us is
   that compiled code reaches every slot through that pointer. Compiled code gets constant-offset
   slots by proving where the slots are, not by moving them. A split layout (first N in the cell,
   the rest out of line) is rejected: it adds a branch to every slot access in the interpreter and
   gives compiled code nothing the proof does not (section 3.4).
2. **Two guard forms.** Outside loops, a guard is the version test it is today plus an in-cell
   proof (`check.layout`: the slots pointer equals the cell's own address). Inside loops that make
   no call, a guard is one compare of the object's shape word against a per-site word
   (`check.word`) that proves the shape, the slot layout and that the object is logged.
3. **Coalesced store counts inside regions.** Between two safepoints of one optimized frame
   nothing but that frame runs. Optimized code logs an object (a snapshot of its slots) the first
   time a guard in a call-free loop sees it, marks it in the low bits of its shape word, and
   stores into it without counts. Every safepoint, return and exit settles the log first (counts
   for the current slots up, for the snapshot down, marks cleared), so the engine never sees a
   marked word or a stale count. This is the LXR log with epochs bounded by safepoints, and its
   barrier costs nothing on the hot path because it is the shape guard.
4. **Shape pointer guards exist only as `check.word`.** They are sound because the code holds a
   count on each shape it compares by address and only hashed shapes qualify; a hashed shape is
   edited in place only by its sole owner (section 4.4). The engine checks that invariant.
5. **Do it in this step.** The model says the gate cannot be met with counted heap stores (47 ms
   against a 37.1 ms gate) nor with a separate log-bit test (41 ms); only the fused form gets
   there (section 2). Land the in-cell proof first, measure on the register backend, then the
   regions.

## 1. Where the code is today

Read on the JIT branch.

- `ObjectData` (`engine/src/js_core_types.silk`): header 8 bytes, then `flags`, `roles`,
  `classBits`, `weakRefCount` (one word), `shape: *mut HeapHeader`, `slotList: ThinList<SlotBits>`
  (data pointer, `count: u32`, `meta: u32` with capacity and owner tag), `payload: ObjectPayload`.
  "Only these methods see how they are stored": every slot access goes through `slot`,
  `slotUnchecked`, `setSlot*`, `appendSlot`, `reserveSlots`, `takeSlots`, `setSlots`, `putSlots`,
  `slotView`, `truncateSlots`, `slotListMut`. Compiled code reads `fields.objectSlots` (the data
  word), `slotCount`, `slotMeta` (`js_compiled_objects.fieldLayout`).
- Slot storage is all or nothing. `inlineNode` gives an object a tail of `capacity` slots borrowed
  from its own cell (`ThinList.borrowing`, owner tag `OWNER_NONE`); a plain object (class
  `JS_CLASS_OBJECT`, no extra values) keeps them over its payload after the 8-byte tag word
  (`PAYLOAD_TAG_BYTES`, `slotsOverPayload`), any other class after the payload
  (`HeapCell.tailAddress<ObjectData>`). Growth past the tail moves every slot to owned storage
  (`growForTransition`, `reserveProperties`, `ThinList.reserveExact`). How big the tail is comes
  from `prepareNode`: records (`exact`) get exactly their count up to `RECORD_INLINE_SLOTS` (24),
  construct plans past `INLINE_SLOTS` get exactly their count, others get `planInline`'s answer
  (8, a pair, or separate, sampled per prototype's empty shape: `slotPlan`, `planCreated`,
  `planOutgrown`, `noteOutgrown`), functions 4 (`QUAD_SLOTS`), and `builtSlots` for objects built
  field by field. So objects with one shape can have different layouts.
- Shapes are interned by prototype and records (`shapeHash`), carry a `version` (unique, from
  `RuntimeState.nextShapeVersion`) and are edited in place in these cases: `ownShape` (an
  unhashed shape, or a hashed one whose only owner is the object, which is unlinked first),
  `addUntransitionedAs`/`appendMetadata` (unhashed, or hashed with at least `SMALL_SHAPE` (64)
  records and one owner), keyed shapes (`addKeyedProperty`, unhashed), `deleteUnshared`
  (unhashed), `withPrototype`'s in-place path (unhashed), `js_global_bindings.redefineRaw`
  (`invariant` on hashed), `js_auto_init` (flag edits of lazily initialized intrinsic
  properties). Every in-place record edit calls `renewVersion`; `growMetadata` changes capacity
  only. A freed shape's address can be reused by any cell, so caches key on versions.
- Compiled guards: `check.shape` and the keyed and cached field sites compare
  `[[obj + shape] + version]` with an immediate (`x64_backend.shapedSlots`, `siteSlot`,
  `fieldSlot`, `cachedFieldSlot`, `knownArms`), then load the data word, then the slot. The
  interpreter's inline keys (`version << 16 | index`) and `SiteShapes` entries hold versions.
- Heap stores are counted in compiled code: +1 on the new value, -1 on the old one with a zero
  test (step 1 keeps this; it moves the zero case to `jitDisplaced`).

## 2. What the model says

`model/richards.c` of the evidence folder, extended with three variants (the patched file is in
this session's scratchpad at `s2model/r.c`; increment 0 copies it into the evidence folder):
`INLINE=2` (slots in the cell, each shape check also proves the slots pointer equals the
cell address), `LOGBIT=1|2` (a log bit per object tested at each store or once per object per
body, with a snapshot log settled once per run), `TAG=1` (the design: each guard compares the
object's word against a site word loaded from memory, objects logged once, settled once per
run). All with counts on heap stores off unless named. `clang -O2 -fno-strict-aliasing
-march=x86-64-v2 -DLAYOUT=1`, 400 runs, instructions from cachegrind, CPU ms fastest and median of
41 interleaved runs pinned to one core, 30 November, on a host busier than the evidence session
(variant 00 took 51.8 ms here against 49.5 there).

| Variant | Instructions | ms fastest / median |
| --- | ---: | ---: |
| 00: slots out of line, version guard | 472M | 51.8 / 53.8 |
| 10: slots in the cell, version guard (the ideal) | 426M | 37.0 / 38.2 |
| 20: slots in the cell, version guard plus in-cell proof | 480M | 38.2 / 39.9 |
| tag: slots in the cell, one word compare, logged once per region | 436M | 38.7 / 40.0 |
| log10: slots in the cell, version guard, log bit tested per store | 512M | 40.6 / 42.6 |
| logc2: in-cell proof plus log bit tested per object | 570M | 44.5 / 46.1 |
| 10rc: slots in the cell, version guard, counted stores | 530M | 47.1 / 48.7 |

Also measured: a shape pointer compare alone, slots out of line: 469M, 46.1 ms; with slots in the
cell: 422M, 38.0 ms. Recompiling variants with `-falign-functions=64 -falign-loops=64` moved them
by up to 3 ms (the pointer-compare variant went to 34.9), so differences under about 5% between
variants 10, 20 and tag are code layout, not mechanism.

What follows from it:

- Constant-offset slots are the large win (51.8 to 37.0). A shape pointer compare adds little once
  slots are in the cell.
- The in-cell proof gets nearly all of that win without changing the engine (38.2).
- Counted heap stores cost 27% (47.1). A separate log-bit test still costs 10% (40.6), and with
  the in-cell proof both checks compound (44.5). Only the fused word compare stays at the level
  of the ideal (38.7, 436M instructions).
- The gate is 1.05 x 35.3 = 37.1 ms. The fused design's model sits within code-layout noise of
  it. Meeting it needs the register backend to come close to clang on this code (step 1's risk).

## 3. Slots in the cell, proved

### 3.1 Layouts

A layout says where slot `i` of an object is. Three exist, all already produced by the engine:

| Code | Name | Slot `i` at | When |
| --- | --- | --- | --- |
| 0 | `LAYOUT_SEPARATE` | `[[obj + objectSlots]] + 16 i` | slots in owned storage, or none |
| 1 | `LAYOUT_PLAIN` | `obj + slotsPlain + 16 i` | plain object, slots over the payload |
| 2 | `LAYOUT_TAIL` | `obj + slotsTail + 16 i` | other class, slots in the cell tail |

`slotsPlain` and `slotsTail` are new `FieldLayout` fields (`js_compiled_objects.fieldLayout`):
the payload offset plus `PAYLOAD_TAG_BYTES` (exported as `js_object_allocate.plainSlotOffset()`),
and the offset of `HeapCell.tailAddress<ObjectData>`.

The proof that an object has layout `L` (1 or 2) is that its data word equals `obj + base(L)`.
It needs no engine invariant beyond what `ThinList` means (slot `i` is at data + 16 i), so it is
sound for any class: a wrong guess fails the compare. The shape (proved by the guard) gives the
slot count, so every index the code uses is below it.

### 3.2 `check.layout`

New SSA op `check.layout r, L exit e` (`Op.CheckLayout`, `k` = L): a guard, no result. Lowering:

```
lea  r11, [r + base(L)]
cmp  [r + objectSlots], r11
jne  exit
```

It establishes the fact `FACT_INCELL(L)` for `r`. `get.field`/`put.field` of `r` under that fact
address `[r + base(L) + 16 i]` directly: no load of the data word. The fact dies where
`FACT_SHAPE` dies (calls and helpers that can run JavaScript, hence every hard safepoint), because
only engine code moves slot storage (`growForTransition`, `reserveProperties`, `shrinkSlots`,
`takeSlots`/`setSlots`); a poll keeps it (the poll service runs no JavaScript and moves no live
object's slots). An in-place add (`addInPlace`) writes within the capacity and keeps it.

The translator does not emit it. `ssa_regions` (section 5.6) inserts one after each
`check.shape` and keyed or cached field site whose expected layout is 1 or 2 and whose object has
no `FACT_INCELL` yet; the hoist pass treats it like `check.shape` (a guard on an invariant
`ref`, hoisted from a block that dominates every latch, in loops where `check.shape` hoists).

### 3.3 Expected layouts

A site expects `LAYOUT_PLAIN` unless its function's recompile record says otherwise. Every hot
object of Richards, DeltaBlue, RayTrace and Splay is a plain object a constructor or a literal
built with a tail of at least its slot count, so the default is right where it matters, and
nothing new is recorded by the interpreter: the inline keys and `SiteShapes` stay as they are.

When a `check.layout` or `check.word` misses because of layout, the miss is a normal guard exit,
and the exit's pc goes to `CompiledEntry.deoptPcs` as today. `jit_recompile.Record` gains
`layouts: List<u64>` (`pc << 8 | observed layout`): the observed layout is written by
`jitLog` into the site's data record (section 4.3) or, for `check.layout`, read by
`jitFrameExit` from the object named by the guard (the exit record names the guarded value, so
it can recompute `layoutOf`). The next compile of the function expects that layout at that pc;
`LAYOUT_SEPARATE` means no proof and the data word path.

### 3.4 Rejected alternatives

- **First N slots in the cell, the rest out of line.** The interpreter would need `i < N` and a
  per-class base on every slot access, or inline keys that encode the location; that is a branch
  per access or a shape identity that includes the layout (below). It also leaves compiled code
  needing a per-object proof of N. The memory it would save (a tail abandoned when an object
  outgrows it) is what the slot plan's sampling already manages.
- **Layout in the shape's identity** (V8's instance size in the map). Interning by prototype,
  records and layout would split today's shapes by the slot plan's decisions: the first 32
  objects of a prototype sample at 8 slots, later ones get a pair or separate storage, so long
  lived early objects and later ones would never share a shape again and every site that sees
  both turns polymorphic. It touches every shape creation path, construct plans, parked shapes
  and transition memos, for the 2% the in-cell proof costs.
- **Layout or log bits visible to the engine in the shape field.** Every one of the 420 reads of
  `object.shape` in 83 files would mask the low bits, about one instruction per property access
  in the interpreter: over the 0.5% budget.
- **A log bit in the object header** (the plan's wording). Measured at 10% over the ideal on
  Richards, 20% with the in-cell proof (section 2).

So `ObjectData`, `ThinList`, the slot plan, `js_object_allocate`, the GC's tracing and
`destroyObject`, `js_heap_snapshot`, `js_binary_object_reader`/`writer`,
`js_copy_data_properties`, `js_vm_leaf`, the runtime extensions that build rows
(`runtime/src/ext/pg_rows.silk`, `runtime/sqlite/src/ext/sqlite_native.silk`,
`runtime/src/ext/immediates.silk`) and every interpreter slot path are unchanged. They were
audited for this design: none of them can run while an object's shape word is tagged (section 4).

## 4. Shape words and regions

### 4.1 Regions

A region is a stretch of one optimized frame's execution between two safepoints (step 1's H2:
every call out of optimized code is a safepoint, except `jitDisplaced`, `jitFrameExit` and the
three region helpers below, none of which reads an object's shape). Inside a region no other
code runs. The engine therefore cannot observe anything the frame does to objects inside a
region, as long as the frame undoes it before the next safepoint, return or exit.

### 4.2 The tag

`ObjectData.shape` holds a pointer to a `ShapeData` cell, which is at least 8-aligned
(`fieldLayout` checks `Layout.of<ShapeData>()` alignment and traps below 8), so its low three
bits are free. Inside a region optimized code may set them:

| Bits | Meaning |
| --- | --- |
| bit 0 (`TAG_LOGGED`) | the object is in the region log: its slots' counts are those of its snapshot |
| bits 1-2 | the object's layout code (3.1), recorded when it was logged |

A tagged word is `S | 1 | L << 1`. An untagged word is `S`. **Invariant R1: whenever engine code
other than the three region helpers and `jitDisplaced` runs, no object's shape word has a tag and
the region log is empty.** The engine asserts the second half (`require(table.regionLog == 0)`
at the start of `reconcile`, `collectCells` and `drainPending`), which catches a missed settle in
every test that frees anything.

### 4.3 Site words

Each `check.word` names a site record in the code block's data area:

```
struct SiteRecord { word: u64, observed: u32, misses: u32 }   // 16 bytes
```

`word` is 0 until filled, then `S | tag(L)` for the shape `S` the site expects (by version) and
the layout it was compiled for. The record holds one count on `S` from the fill until the code is
discarded. Compiled code reads it RIP-relative, so code bytes hold no absolute address (step 6's
persisted code needs that): `CodeMemory.allocateData(bytes)` (new, `jit/src/code_memory.silk`)
maps read-write pages inside the same reserved region as the code, and the `CodeBlock` keeps them
and unmaps them with the code. `Function.siteWords: List<SiteWord { version: u64, layout: u8 }>`
lists what each record expects; the backend lays the records out in that order.

The guard:

```
mov  rax, [rip + record_k.word]
cmp  [r + objectShape], rax
jne  slow_k                       ; out of line
```

`slow_k` saves the live caller-saved registers (as step 1's out-of-line paths do), calls helper
`LOG` with the object, the record, the expected version and layout, restores, and on 0 jumps back
to the compare (which now passes), on 1 jumps to the guard's exit. A cached site with several
pairs (`siteSlot`) and shape dispatch (`knownArms`) compare against one record per pair in turn;
the slow path tries `LOG` against each pair's record by version.

`jitLog(env, object, record, version, layout) -> u32` (`jit/src/jit_regions.silk`, helper
index `LOG = 17` in `jit_helpers.silk`):

```
w = object.shapeWord
if (w & 1) != 0:                                  // logged earlier in this region
  if record.word == 0 && (w & 7) == tag(layout) && version(w & ~7) == version && hashed(w & ~7):
    retain(w & ~7); record.word = w; return 0      // first fill, by an object another site logged
  note(record, w); return 1
if version(w) != version: return 1                 // another shape: an ordinary miss
L = layoutOf(object)                               // 3.1, by comparing the data word
if L != layout: record.observed = L; record.misses += 1; return 1
if !hashed(w): record.observed = LAYOUT_UNHASHED; record.misses += 1; return 1
if log has no room for 16 + 16 * slotCount(object) bytes: env.overflows += 1; return 1
if record.word == 0: retain(w); record.word = w | tag(L)
append { object, slotCount(object), slots[0 .. slotCount) } to the log; table.regionLog += 1
object.shapeWord = w | tag(L)
return 0
```

`record.word` cannot name a different shape with the same version: versions are unique, and the
shape the record holds is never edited in place (4.4).

### 4.4 When a guard may compare the shape pointer

A compare of the shape word against `S` means "this object's records are `S`'s records" only if
(a) `S`'s address cannot be reused while the code compares against it, and (b) `S` is not edited
in place while the code relies on it. Today's code compares versions because neither holds for an
arbitrary shape: freed shapes are reallocated, and section 1 lists the in-place edits.

- (a) holds because the site record holds a count on `S`.
- (b) holds for hashed shapes. Every in-place edit of a shape's records or prototype happens on
  an unhashed shape, or on a hashed shape whose reference count is 1 (`ownShape`'s unlink
  branch, `appendMetadata` for shapes past `SMALL_SHAPE`). A record's count makes it at least 2,
  so those paths clone instead. `jitLog` refuses unhashed shapes, so watched prototypes (which
  have unhashed shapes of their own, `watchHolder`), dictionary-like objects (keyed shapes) and
  intrinsics with unique shapes keep the version form.

The engine makes (b) checked rather than assumed (`engine/src/js_shapes.silk`): `renewVersion`
is split into `freshVersion(runtime, shape)` for a shape just allocated (`allocateShape`'s
callers: `create`, `createUnhashed`, `clone`, `withPrototype`'s copy) and `renewVersion` for an
in-place edit of an existing shape, which gains `require(!data.isHashed || referenceCount(shape)
== 1)`. The callers of `renewVersion` (`ownShape`, `appendMetadata`, `deleteUnshared`,
`js_global_bindings.redefineRaw`, `js_auto_init` twice) are audited in the commit; if an
`js_auto_init` shape turns out to be hashed and shared, that is an engine bug the assertion
found, fixed there by `prepareUpdate` first.

A pointer compare outside regions (an untagged `S`) is not added: with the in-cell proof the model
shows no gain over the version form, and the version form needs no count.

### 4.5 Coalesced counts

**Invariant R2: while an object is tagged, the reference counts of the values its slots hold are
those of its snapshot, not of its current slots.** A store into a tagged object therefore changes
no count:

| Store into `o` | Code |
| --- | --- |
| `o` has `FACT_TAGGED` (a `check.word` proved it and no safepoint since) | `mov [slot], tag; mov [slot + 8], payload` |
| region state may be tagged, no fact (`STORE_TEST`) | `test byte [o + objectShape], 1; jnz plain`; else the counted store |
| region state clean | the counted store (step 1) |

The counted store into an untagged object keeps R2 trivially (its counts are its current slots'),
and a later `check.word` snapshots what the counted store left. Element stores (`put.elem`),
`put.var` and `put.scope` stay counted: the snapshot covers property slots only, and the counts of
elements are independent of it.

`addInPlace` on a tagged object writes the new last slot without a count and the new shape word
as `T | (old & 7)`; the shape counts (+1 target, -1 old) are done as today (shapes are never
coalesced). A later `check.word` for `T` fills its record from the tagged object (the first branch
of `jitLog`).

**Settle** (`jitSettle(env)`, helper `SETTLE = 18`), when `table.regionLog != 0`:

1. For each entry `{o, n, snapshot}`: for each slot `j` below `o`'s current count, with
   `old = j < n ? snapshot[j] : undefined` and `cur` the slot's 16 bytes: if `cur != old` and
   `cur` is a heap value, add one to its count.
2. For each entry again: for each such `j` with `cur != old` and `old` a heap value, subtract one
   from its count; at zero call `js_gc.displaced(runtime, old)` (step 1: queue an Object-family
   cell, defer a string-family value; never drain). Clear `o`'s tag: `o.shape &= ~7`.
3. Reset the log cursor; `table.regionLog = 0`.

All increments come before any decrement, so a value moved between two logged slots never reaches
zero. Slots compiled code did not write compare equal and are skipped, which is what keeps
accessor pairs, lazy slots and var refs (not `ValueBits`) out of the arithmetic: compiled field
stores write only writable data slots, which hold `ValueBits` before and after. A cell whose count
the frame's own adoption dropped to 0 earlier in the region sits on the zero queue; the increment
revives it, and step 1's `drainZeroFrom` lets it leave the queue.

Where settles happen:

- Before every hard safepoint, and before every `return`, whose region state may be tagged: an
  explicit `settle` op inserted by `ssa_regions`, lowered as `cmp qword [r13 + REGION_LOG], 0;
  jne settle_stub` (the stub calls `SETTLE` and comes back). Two instructions per such call; none
  in clean code.
- At every exit: `jitFrameExit` starts with the same test and settles before it writes any cell.
- At a poll's slow path (the poll service is engine code): settle, call the service, then
  re-tag (below).

**Re-tag at polls.** Facts survive a poll today ("a poll changes no shape"), and the hoist pass
relies on it for loop-invariant objects. A settle clears their tags, so the poll's slow path ends
with `RETAG` (helper 19, `jitRetag(env, object, word) -> u32`) for every value whose
`FACT_TAGGED` is live across the poll (the list is the poll's `Function.retags` entry, computed by
`ssa_regions`): it logs the object again and sets the word, or returns 1 when the untagged word is
not `word & ~7`, which the poll service cannot cause (it runs no JavaScript) and which then takes
the poll's exit. The poll's fast path is unchanged.

**Which loops tag.** Logging an object costs about `40 + 6 n` instructions and settling it about
`10 + 8 n`; a counted store costs about 10. Tagging pays when a region stores into its objects
many times, which is a loop that runs many turns between safepoints. `ssa_regions` tags a natural
loop when none of its blocks holds a hard safepoint and its header pc is not in
`Record.untagged`. Two runtime signals put a loop there and ask for a recompile through the
existing path (`js_compiled.rearmHotness`): a log overflow (`jitLog` out of room: the guard exits,
and the exit records the loop header from the site's region), and a poll settle that finds more
log entries than one per 8 iterations since the last settle (the poll knows its loop header and
its counter's reset value). The log is 64 KiB per runtime (`REGION_LOG_BYTES`), enough for 450
objects of 8 slots.

### 4.6 Why the counts come out right

- **No cell is freed inside a region.** Step 1's H1: optimized code frees nothing; `jitDisplaced`
  and settle only queue or defer.
- **Nothing outside the frame sees an imprecise count.** Counts differ from the truth only for
  values in tagged objects' slots (R2). Engine code runs only after a settle (R1), which converts
  every tagged object's contribution from snapshot to current slots. Uniqueness tests that read
  counts (`js_for_in.takeParked`, `js_scopes.ownClosure`, the string `referenceCount == 1`
  fast paths, `js_regexp_intrinsics_exec`) all run in engine code and so see settled counts.
- **The cycle collector** runs inside engine code (after a settle), so its trial counts start
  from precise counts.
- **Each tagged object is in the log once.** A tagged word fails no `check.word` of its own
  shape and layout, so `jitLog` is not called for it again; the poll's settle empties the log
  before its re-tags.
- **Aliases.** Two SSA values may be the same object. A store proves tagged-ness only from the
  object's own state (a `check.word` on that value, whose fact is about the object, or the dynamic
  test), never from the other alias's guard form, so a tagged object never takes a counted store
  and an untagged one never takes an uncounted store.
- **Weak references and finalization** see a decrement up to one region later, which the language
  allows.

### 4.7 Everything that reads a shape word in optimized code

In a region state that may be tagged, every template that loads `objectShape` to follow it
(the version form of `check.shape`, `siteSlot`'s prototype pairs, `knownArms`, `addInPlace`, the
masked chain of shape dispatch) masks it first: `and rax, -8`. A template that compares the whole
word (`check.word`) does not. In a clean state no mask is emitted. Baseline code and the
interpreter only run after a settle, so `baseline.silk` is unchanged.

## 5. SSA and passes

### 5.1 Ops and side tables (`jit/src/ssa.silk`)

| Op | Text | Meaning |
| --- | --- | --- |
| `CheckLayout` | `check.layout r, L exit e` | in-cell proof (3.2) |
| `CheckWord` | `check.word r, n exit e` | `r`'s shape word equals site record `n` (shape, layout, logged); slow path `LOG` |
| `Settle` | `settle` | settle the region log if it is not empty |

`put.field`'s `k` gains `STORE_TAGGED` (2) and `STORE_TEST` (4); without either it is the counted
store. `Function.siteWords` (4.3) and `Function.retags: List<Retag { poll: u32, value: u32, word:
u32 }>`. The printer prints `check.word v3, #2 (v 4711, plain)` and the store flags as
`put.field.tagged` / `put.field.test`.

### 5.2 Facts (`jit/src/ssa_shapes.silk`)

`Shapes.facts` widens from `u8` to `u16` (bits 0 to 7 are taken: object, shape, hedged, known,
and the pair index in 4 to 6). New bits: `FACT_INCELL` (8) with the layout in bit 9
(`plain`/`tail`), and `FACT_TAGGED` (10) with the record index in `Shapes.words` (new list, by
instruction). `FACT_TAGGED` implies `FACT_SHAPE` and `FACT_INCELL` when its layout is 1 or 2.
Kill rules: `FACT_INCELL` with `FACT_SHAPE` (calls, helpers that can run JavaScript); `FACT_TAGGED`
at every hard safepoint and `settle` (a poll keeps it: re-tag). The two walks over loop headers
work as today.

### 5.3 `ssa_regions` (`jit/src/ssa_regions.silk`, new)

Runs after translation and `ssa_simplify`, before hoisting and representation selection (step 1
order: translate, simplify, regions, hoist, repr, verify):

1. **Tagging loops.** Natural loops from `ssa_verify.dominators` and back edges; a loop tags only
   when no block in it has a hard safepoint OR a soft safepoint that can enter engine code
   (`equals`, `FIELD_STEPS`, element slow paths, `SERVICE_ALLOC`), and `Record.untagged` lacks its
   header pc. (Any soft safepoint outside a tagging loop entered in `maybe` state MUST be preceded
   by `settle`, and `equals` kills all shape/layout/tag facts on its slow path.)
2. **Guard forms.** In a tagging loop, every `check.shape` and every keyed or cached field site
   whose object is not proved becomes `check.word` against a site record per expected (version,
   layout) pair; a site whose recompile record says `LAYOUT_UNHASHED` keeps the version form plus
   `check.layout`. Elsewhere, `check.shape` stays and `check.layout` follows it when the expected
   layout is 1 or 2.
3. After hoisting (a second, cheap run of the same pass, `regionStates`): forward dataflow over
   blocks with state `clean` or `maybe` (`check.word` makes it `maybe`; any hard safepoint or
   engine-entering soft safepoint settled into `clean` makes it `clean` after it; joins take
   `maybe`). Then: a `settle` in front of every hard safepoint, every engine-entering soft
   safepoint (non-primitive `equals`, `FIELD_STEPS`, element slow paths, `SERVICE_ALLOC`), and
   every `return` entered in `maybe` (note: primitive-only `equals` / `strict.equals` on known
   `i32`/`ref`/`optref` operands stays inline with no soft safepoint so Richards remains taggable);
   `put.field` flags from the facts (`STORE_TAGGED` with `FACT_TAGGED`, `STORE_TEST` in `maybe`
   without it); `Function.retags` for every poll entered in `maybe`; a flag on every shape-word
   load in `maybe` (4.7).

`--jit-dump` prints `jit: regions loops n tagged n words n settles n`.

### 5.4 Verifier (`jit/src/ssa_verify.silk`)

- every hard safepoint, engine-entering soft safepoint, and `return` reachable from a `check.word`
  without an intervening settled safepoint or `settle` is preceded by `settle`;
- `put.field.tagged` only where `FACT_TAGGED` holds for its object (the verifier reruns the facts
  walk);
- `check.word` only on a `ref`; `n` within `siteWords`;
- every poll in `maybe` has its retag list, and the list names every value with a live
  `FACT_TAGGED` at the poll.

## 6. Backend templates (`jit/src/x64_opt.silk`, step 1's backend)

| Op | Lowering |
| --- | --- |
| `check.layout r, L` | `lea r11, [r + base(L)]; cmp [r + objectSlots], r11; jne exit` |
| `check.word r, n` | 4.3; one record per pair for cached sites and dispatch arms |
| `get.field r` | under `FACT_INCELL(L)` or `FACT_TAGGED(L)`: two loads at `[r + base(L) + 16 i]`; else today's data word path |
| `put.field r, v` | the three store forms of 4.5, at the same addresses |
| in-place add | as `addInPlace` today; in `maybe`, tag-preserving word write and, on a tagged object, no count on the value |
| `settle` | `cmp qword [r13 + REGION_LOG], 0; jne stub`; stub calls `SETTLE` (no map: it is not a safepoint) |
| `poll` in `maybe` | slow path: `SETTLE`, the service (soft safepoint), `RETAG` per entry, a miss to the poll's exit |
| shape loads in `maybe` | `and reg, -8` after the load |

`LOG`, `SETTLE` and `RETAG` are called like `jitDisplaced`: out of line, caller-saved live
registers saved around them, no frame link and no map. They allocate nothing on the JS heap,
run no JavaScript, never drain, and read no shape word except the object's own (masked).

`REGION_LOG` is the offset of `CompiledTable.regionLog` from the runtime header, reported by the
baseline layout probe like step 1's `BaselineLayout.safepoints`.

## 7. Exits and deopt

- `jitFrameExit` settles before it writes any cell, so the interpreter's cells and every object
  they reach have precise counts and untagged words.
- A `check.word` or `check.layout` miss is an ordinary guard exit: the state before its
  instruction, which is also the right state for a shape test. The object's slots are unchanged by
  the miss (`jitLog` changes nothing when it returns 1).
- The exit after a `LOG` overflow leaves through the same path; the loop is untagged on the next
  compile.
- An exit inside an inlined body (`Exit.frames`) settles the same way; bodies share the frame's
  region.
- Throws come back from calls as status codes after the call's settle and unlink; a `throw` op is a
  helper call, so a settle precedes it.
- `--jit-opt-stress` (step 1) fails every Nth guard, `check.word` and `check.layout` included, so
  exits from inside tagged loops are exercised with live tags.

## 8. Engine changes (all off the interpreter's path)

| File | Change |
| --- | --- |
| `engine/src/js_compiled_objects.silk` | `FieldLayout.slotsPlain`, `slotsTail`, `shapeTags` (7); alignment check of `ShapeData` |
| `engine/src/js_object_allocate.silk` | `pub fn plainSlotOffset()` from `PAYLOAD_TAG_BYTES` |
| `engine/src/js_core_types.silk` | `CompiledTable.regionLog: usize`; the doc comment of `ObjectData.shape` states R1 |
| `engine/src/js_gc.silk` | `require(table.regionLog == 0)` in `reconcile`, `collectCells`, `drainPending` |
| `engine/src/js_shapes.silk` | `freshVersion` / `renewVersion` split with the assertion (4.4) |
| `engine/src/js_compiled_inline.silk` | `holdShape(runtime, shape)` and `releaseShape(runtime, shape)` for site records |
| `engine/src/js_baseline.silk` (layout probe) | `BaselineLayout.regionLog` |

The JIT side: `jit/src/jit_regions.silk` (new: `RegionLog`, `jitLog`, `jitSettle`, `jitRetag`,
`layoutOf`, record fill and release), `jit/src/jit_helpers.silk` (`LOG`, `SETTLE`, `RETAG`),
`jit/src/code_memory.silk` (`allocateData`, `CodeBlock.data`), `jit/src/jit_runtime.silk` (the log
allocated at runtime setup when the optimizer is on, site records released when a block is
discarded, stats), `jit/src/jit_recompile.silk` (`Record.layouts`, `Record.untagged`),
`jit/src/x64_frame_exit.silk` (settle first; observed layout of a `check.layout` miss).

## 9. Interpreter budget

No interpreter path changes: no engine slot access, no shape read and no store gains an
instruction. `freshVersion`/`renewVersion` run when shapes are created or edited (one byte test
and one count compare added to `renewVersion` only). The `require`s run in held mode only, which
the plain interpreter never enters. Expected: 0.00% within cachegrind's run-to-run noise on the
eight benchmarks. The plan expected the interpreter to get faster from this step; it does not,
because the speedup comes from proving the layout, which the interpreter's version-keyed caches
cannot do without the shape-identity change rejected in 3.4.

## 10. Tests

- **Golden SSA** (`jit/src/ssa_tests.silk`, uncounted pipeline):
  - a loop of `this.count = this.count + 1; o.link = p` with only a poll: `check.word` for `this`
    hoisted to the preheader, `check.word` for `o` in the body, both stores `put.field.tagged`,
    the poll's retag list names `this`, a `settle` before the call after the loop and before the
    `return`;
  - the same loop with a call in its body: `check.shape` plus `check.layout`, counted stores, no
    `settle`;
  - two values that may be one object, one proved by `check.word`, the other by a version guard
    after the loop: the second's store is `put.field.test`;
  - an in-place add inside a tagged loop;
  - a site with a recompile record of `LAYOUT_SEPARATE` (no proof) and of `LAYOUT_UNHASHED`
    (version form).
- **Region runtime** (`jit/src/jit_regions_tests.silk`): objects built through the engine's test
  support; random programs of stores of objects, strings and ints among 2 to 8 objects, some
  stored only in a tagged slot, with settles at random points, run twice (tagged and counted);
  after the final settle every cell's count must match the counted run, and no tag may remain.
  Also: log overflow returns 1 and changes nothing; an unhashed shape is refused; a record fill
  holds one count, `releaseShape` gives it back; settle skips equal accessor slots.
- **Engine** (`engine/src/js_shapes` tests): `renewVersion` on a shared hashed shape traps (a
  death test, as the existing `require` tests do); `freshVersion` does not.
- **JIT scripts** (`jit/tests/baseline/t60.js` and on, `jit/scripts/baseline_scripts.py`): a
  call-free loop storing objects whose only reference is the tagged slot, then dropping the
  holder after the loop; strings and BigInts stored the same way; a loop that touches 10,000
  distinct objects (overflow, recompile, then counted stores); a property deleted or added inside
  a call between loop turns; `Object.setPrototypeOf` and `Object.defineProperty` in a call between
  turns; a site that sees a plain object, then a function and an array with the same keys (layout
  misses and the observed-layout recompile); records past 8 slots; dictionary objects (keyed
  shapes, version form); a watched prototype stored into after the watch; `WeakRef.deref` and
  `FinalizationRegistry` after a tagged loop dropped the last reference; exits at every guard of a
  tagged loop under `--jit-opt-stress=1`; a poll forced every turn (`--jit-poll-every=1`, new
  shell flag on the dev shell, setting the realm's interrupt counter reset to 1) so every turn
  settles and re-tags.
- **Memcheck**: the new scripts under `valgrind --tool=memcheck` on a dev shell at
  `--jit-opt=2 --jit-threshold=1`.
- **Differential** (`engine/scripts/differential.py`): a new flavour `regions` (loops storing into
  2 to 4 objects, values that are objects, strings and ints, moves between fields, `__poke`-style
  calls at chosen turns that add, delete or redefine properties, aliases of one object under two
  names); configurations `plain,baseline,opt,opt-eager,opt-stress` plus `opt-polls`
  (`--jit-poll-every=1`); 1,500 programs, and 500 each of `fields`, `aliases`, `hoists`,
  `protos`, `regions`.
- **Benchmarks**: the eight with the gate flags print `done`; `--jit-stats` reports
  `regions`, `settles`, `logged`, `overflows`, `layout-misses`, `in-cell` per benchmark, which is
  the check that Richards' hot sites took the tagged form and that layout misses are rare.
- **Interpreter**: cachegrind of the plain engine on the eight benchmarks before and after
  increments 1 and 4 (`engine/scripts/v8bench.py --instructions old new`), within 0.5%.

## 11. Measuring the gate

On a quiet machine (no build or valgrind), release JIT shell, `--jit-opt=20 --jit-threshold=20`,
`taskset -c 1`, as step 1:

- **Richards**: `tools/make_warm.py` from the evidence folder, then 15 interleaved runs of the
  shell and of node on `w-richards.js`. The gate: our median `steady_total` at most 1.05 times
  node's median from the same runs (the plan's 35.3 ms was one session; the host moves by more
  than 5% between sessions, as section 2 shows). Report both fastest and median.
- **The model in the same session**: variants 10, tag and 10rc of `model/richards.c` interleaved
  with the shell runs, so the report says how far the JIT is from its target code.
- **Instructions**: callgrind with `--jit-dump`, `tools/breakdown.py`. Expected in optimized code
  on Richards, 400 runs: count updates under 0.5% (from 4%), heap moves unchanged in number but
  without the data-word loads, at most 480M instructions in optimized code (the tag model is
  436M; step 1's gate expectation was under 650M).
- **After increment 2 alone** (in-cell proof, stores still counted): expect the model's 10rc
  plus the proof, about 47 to 50 ms. This is the intermediate measurement that tells whether
  the register backend is near its model before regions land.

## 12. Increments

Each increment is a commit or a short series that leaves every check green. Step 2 starts when
step 1's increment 5a (field sites on the register backend) has landed; increments 1 and 3 can
start before that.

**0. Evidence.** Copy the model variants (`INLINE=2`, `LOGBIT=1|2`, `TAG=1`) into
`silkjs/docs/jit/2026-11-30-evidence/model/richards.c` and the table of section 2 into the
evidence README. Check: the file builds with every documented flag combination and prints the
same result line.

**1. Engine** (stream E). Section 8 in full except `holdShape` users. Check: engine tests,
`check.py`, `silk test` in `jit`, the JIT scripts and the differential `opt,opt-eager` with the
new `renewVersion` assertion on (it must not fire), interpreter cachegrind within 0.5%.

**2. In-cell proof** (stream R, after step 1's 5a). `Op.CheckLayout`, `FACT_INCELL`, the
`ssa_regions` guard-form part for clean code, the hoist rule, the layout-addressed `get.field` and
`put.field` templates, `Record.layouts` and the observed layout from exits, `--jit-stats`
`in-cell`/`layout-misses`. Check: golden SSA (the call-in-loop and separate-layout cases), all
scripts, differential `fields,aliases,hoists,protos` with `opt-stress`, Richards measured as in
section 11 (the intermediate expectation).

**3. Region runtime** (stream G, parallel with 2). `jit_regions.silk` with `RegionLog`, `jitLog`,
`jitSettle`, `jitRetag`, `layoutOf`; helper indices; `CodeMemory.allocateData` and `CodeBlock.data`;
site records released on discard; the log allocated at setup. Nothing emits calls to them yet.
Check: `jit_regions_tests` (the randomized comparison with counted stores), code memory tests for
data pages (mapped read-write, within 2 GB of the code, unmapped with the block).

**4. Regions** (stream R, after 2 and 3). `Op.CheckWord`, `Op.Settle`, store flags,
`FACT_TAGGED`, the rest of `ssa_regions` (tagging loops, states, settles, retag lists), the
verifier rules, the templates of section 6 including dispatch over records and masked shape loads,
settle in `jitFrameExit`, the overflow and cost policy with `Record.untagged`, `--jit-poll-every`,
the `regions` differential flavour and `opt-polls` configuration, the new scripts. Check: every
test of section 10, memcheck, the eight benchmarks, then the gate (section 11).

**5. Docs.** `docs/jit/regions.md` (sections 3 and 4 of this design, R1 and R2 stated as the
rules engine contributors must keep), `docs/jit/optimizer.md` ("Shape facts" gains the layout and
tagged facts; "Recorded shapes" the site records), `docs/jit/ssa.md` (the three ops and store
flags).

## 13. What is deleted at the end

- In the field templates, the unconditional load of the data word: it remains only for objects
  whose layout is not proved (`LAYOUT_SEPARATE` sites and unproved reads), and `shapedSlots`-style
  helpers that always loaded it go.
- The `u8` facts and their accessors in `ssa_shapes` (replaced by `u16`, not kept beside it).
- Any development switch used to compare with and without regions or the proof
  (`--jit-no-regions` or similar) and its differential configuration: neither may land. The only
  new shell flag that stays is `--jit-poll-every`, which tests use.
- `renewVersion`'s old single form (its callers move to `freshVersion` or the asserted
  `renewVersion`; no third variant).
- Nothing of the plan's header log bit is written, so nothing of it needs deleting.

## 14. Risks

- **The gate's margin.** The tag model runs at 38.7 ms against 37.0 for the ideal in the same
  session and 35.3 for V8 in the evidence session; code alignment alone moves the model by up to
  3 ms. If the JIT lands within 10% of the tag model and still misses the gate by less than 5%,
  the candidates in order: `check.word` against a compile-time immediate (the engine resolving a
  version to its hashed shape at compile time, which removes the record load), hoisting
  `check.word` of objects loaded from invariant fields, and the step 1 candidates (intervals with
  holes, spill placement).
- **A tagged word reaching engine code** would make the engine follow a misaligned shape pointer.
  Defences: R1 asserted at every drain, the verifier's settle rule, the audited list of helpers
  callable inside a region (section 6), `--jit-poll-every=1` and `opt-stress` in the
  differential.
- **Loops over many objects** (Splay, EarleyBoyer list walks) log each object once per region for
  nothing. The overflow and entries-per-iteration policy untags them after one recompile; watch
  `overflows` in `--jit-stats` on all eight.
- **Shapes kept alive by site records** keep their prototypes alive until the code is discarded.
  Bounded by the number of records (one per guarded pair of compiled code); reported in
  `--jit-stats` as `held-shapes`.
- **Later steps.** Per `00-runtime-abi-contract.md`, Step 3's fresh objects are NOT born tagged
  (storing a fresh object into a tagged object uses Step 3's `QUEUE` drop, F4); Step 4's native
  calls settle before the call; Step 6's persisted code relocates `SiteWord.version` via
  `LINK_SHAPE_VERSION` while keeping `SiteRecord.word = 0` on load for lazy fill.
