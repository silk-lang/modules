# Step 3: allocation in optimized code, inlined constructors, scalar replacement

> **Reconciled (30 Nov 2026):** Governed by [`00-runtime-abi-contract.md`](00-runtime-abi-contract.md). Key updates applied from Round 1 council review: (1) allocator choice (free-list runs vs non-moving Immix line/block bump) is finalized by Step 0.5's >L2 Splay/EarleyBoyer spike, and gates are calibrated against `alloc.c` `STRAT=3` (176 B layout); (2) `new.object` and `new.array` are treated as soft safepoints for `tested` and `ALLOC_SHAPE_UNCOUNTED` analysis (fixing the `local untested` double-free across a subsequent allocation); (3) `ssa_escape` folds `===` only (never abstract `==`); (4) exit-materialization OOM uses a reserved emergency exit pool (64 cells) and never corrupts live virtual locals to `undefined`; (5) RayTrace whole-benchmark steady-state vs V8 is gated after Step 4.

Implementation design for step 3 of `silkjs/docs/jit/plan-2026-11-30.md`. Paths are relative to
`silkjs/modules/` in `silk-lang/modules` (the same files are under `modules/` on the lib-silkjs JIT
branch `claude/project-thread-4okpcj` at `d74b8e9`, which is what this design was read against).
It builds on the step 1 design (`step1-register-backend.md`: the register backend `x64_opt.silk`,
uncounted frames, safepoints and stack maps, `jitDisplaced`, held mode, `reconcile`) and the step 2
design (`step2-inline-slots.md`: in-cell slot proofs, code data records from
`CodeMemory.allocateData`, tagged regions with `settle`, `u16` facts).

Gate of the step, on the evidence harness (`silkjs/docs/jit/2026-11-30-evidence/`):

- Allocation kernel (`model/alloc.js`): 9.0 ns or less per iteration with inline allocation and
  inlined constructors (increment 4), 3.5 ns or less with scalar replacement (increment 5).
- RayTrace steady state at or under V8's, measured in the same session.
- Differential and JIT tests pass; interpreter instructions within 0.5%.

## 0. Decisions in short

1. **Allocation runs.** The engine keeps, per size class, a list of pooled blocks that are already
   published as GC cells of the runtime (cell bit, young bit, arena on the young list). Compiled
   code pops a block, writes the cell from a template, and pushes a block back when it frees a
   temporary. Accounting (bytes charged, GC threshold) is done when a run is refilled, not per
   object. Anything that walks cells flushes the runs first. This takes publication and
   accounting out of the hot path entirely; inline publication would cost 12 to 14 instructions
   per object and inline accounting about 12 more.
2. **Fresh cells.** An object compiled code allocates starts with count 0 and mark 0 (step 1's
   rule). It is owned by the frame that made it. At its last use on each path the frame either
   gives the block back to the run inline (it never escaped) or queues it on the zero queue when
   its count and mark are still 0 (it may have escaped to engine code). Nothing else is new about
   freeing: an escaped object dies through the zero queue and `destroyObject`, as today.
3. **Constructors inlined from their plans.** `new F(...)` with a known closure allocates `this`
   inline with the prototype's empty shape and inlines F's body with compile-time transitions
   (`add.field`). Forwarding constructors (`Class.create`, `CONSTRUCT_FORWARD`) inline the
   forwarded method directly. Long base constructors get the receiver allocated inline and are
   called through their baseline construct entry. `SERVICE_CONSTRUCT` stays for the rest.
4. **Literals compiled.** Object literals of a cached literal shape and array literals are
   `new.object` and `new.array` with their values, no longer interpreter steps.
5. **Partial escape analysis in SSA** (`ssa_escape`), after Stadler, Wuerthinger and Moessenboeck
   (CGO 2014): allocations are virtual until a use needs the object; field reads of a virtual
   object are its field values; materialization happens only on the paths that escape. Exits
   rebuild virtual objects from records (`SlotMode.Object`), in `jitFrameExit`.
6. **No dev switch lands.** The 9 ns gate is measured at increment 4, before escape analysis
   exists; the 3.5 ns gate after increment 5. There is no `--jit-no-escape`.

## 1. Where the code is today

Read on the JIT branch.

- **`new` from optimized code** is a `call` with `calls.CONSTRUCT` that goes through the engine's
  `SERVICE_CONSTRUCT` (`engine/src/js_vm.silk`, `baselineConstruct`): plan (`constructPlanned`,
  `js_construct_eval.planned` and `plannedFields`), recipe (`constructRecipe`), forwarder
  (`js_constructor_ops.cachedForwardFrom`, `forwardedAtom`), or a frame. Its arguments own a count
  in their cells and are released after the call. Inside an inlined body a `new` refuses the
  inlining (`ssa_translate.call`: `if self.depth != 0 && (construct || ...) refuse "a call inside
  an inlined body"`), so no method that allocates is inlined. RayTrace spends 18% of its
  instructions in `planned`, EarleyBoyer 19% in `baselineConstruct`.
- **Literals** (`OP_object`, `OP_define_field`, `OP_array_from`) are in
  `ssa_translate.genericOpcode`: each is an interpreter step on the frame. Baseline code has
  `SERVICE_QUICK` for them; optimized code does not use it.
- **What the engine knows about constructors**: `ReceiverCacheEntry` (`js_core_types.silk`, filled
  by `js_gc.plannedShape`): per constructor address, the version of the constructor's shape, the
  slot of its `prototype`, the empty shape `empty` of objects with that prototype, the final shape
  a plan reaches, the plan's store count and sources, the prototype chain versions, and for a
  forwarder (`ForwardEntry`) the atom, holder slot and `apply` slot it resolved.
  `ConstructCacheEntry` holds the recipe of a `CONSTRUCT_EVAL` body. `FunctionBytecode.constructForm`
  is `CONSTRUCT_GENERIC`, `CONSTRUCT_STORES`, `CONSTRUCT_FORWARD` or `CONSTRUCT_EVAL`
  (`js_bytecode.silk`). The literal cache (`js_gc.literalShape`, `noteLiteral`) holds the shape
  each object literal site made. `SERVICE_NEW` already allocates the receiver of a base
  constructor with baseline code and no plan and lets baseline code run on it through the
  construct entry.
- **Object allocation in the engine** (`js_object_allocate.freshNodeWith`): `prepareNode` picks the
  tail (records exact up to 24 slots, plans past 8 exact, `planInline` of the prototype's empty
  shape: 8, a pair, or separate, sampled per shape in `samplePlan`), `inlineNode` takes a spare
  cell (`js_gc.takeSpareCell`, bins for 8 and 2 slot tails, plain or not) or calls `triggerGC`
  then `HeapCell.allocateUninitWithTail` (`js_heap.obtainTail`, `Allocator.takeBlock`,
  `runtime_memory.takeOwned`), fills the fields, bumps `CENSUS_OBJECTS_ALLOCATED`, calls
  `js_gc.publishObject` (`join`: header `young = 1`, `memory.addCell`: arena claimed by the
  runtime, cell bit and young bit set, arena put on the young list), and tests `observesFresh`.
- **A cell** is `HeapHeader { referenceCount: i32, mark: u8, kind: HeapKind, owner: u8, young: u8 }`
  then `ObjectData { flags: u8, roles: u8, classBits: u16, weakRefCount: u32, shape, slotList:
  ThinList (data pointer, count: u32, meta: u32), payload }`. A plain object's slots sit over its
  payload after the 8-byte payload tag (`slotsOverPayload`). The object holds a count on its
  shape.
- **`takeOwned`** pops the owner cache of a class and updates `ownerCounts`, `ownerUsed`,
  `ownerAllocations`, the census pair and the peak, then `recordPooled` takes an allocation id.
  `releasePooled` pushes back with the inverse accounting. `triggerGC` compares
  `observer.usedBytes() + size` with `RuntimeState.mallocGcThreshold`.
- **`destroyObject`** (`js_gc.silk`) sets the free mark, bumps the shape epoch for a prototype,
  releases every slot, parks or frees the slot list, releases the shape, runs the class finalizer,
  releases a recorded realm, handles weak references and zombies, leaves the GC heap (`leave`:
  clears the cell bit) and recycles the cell into the spare cells or the pool.
- **Exits** are table driven (`jit/src/jit_exit_state.silk`, `x64_exits.silk`,
  `x64_frame_exit.jitFrameExit`). An exit that leaves inlined bodies writes one
  `js_baseline.Inlined { argc, after, locals, count, stack, sp, pc, inner, method, taken, threw }`
  per body; `js_vm.resumeInlined` and `callInlined` finish them in interpreter frames, calling the
  callee with `newTarget` undefined.

## 2. What the model says

`model/alloc.c` (`STRAT=1`: counted objects from a size-class free list, locals uncounted, a
temporary freed at its last use) runs 7.6 to 9.1 ns per iteration, and 3.3 ns with escape analysis
(`EA=1`). V8 runs 11.8, our optimizer 274.0, our interpreter 231.5. The 9.0 ns gate is the top of
the model's range; 3.5 ns is the model with escape analysis plus 6%.

The model's object initialization is five header stores plus six slot stores. Ours writes more
words (section 3.6), so the instruction budget of the kernel's loop without escape analysis is
about 80 instructions per iteration: two allocations of about 20 instructions each, one inline
free of about 5, one drop test of about 4, arithmetic and the loop about 25, the kept store one
time in eight. Increment 0 adds a `STRAT=3` variant to `alloc.c` that writes exactly our cell
layout, so the budget is measured, not estimated.

## 3. Allocation runs (engine)

New engine file `engine/src/js_compiled_alloc.silk`. It imports `runtime_memory`, `js_heap`,
`js_gc`, `js_shapes`, `js_object_allocate`; nothing in the engine imports the jit.

### 3.1 State

In `RuntimeState` (`engine/src/js_core_types.silk`):

```
runs: [?*mut u8; 64]        // per pooled size class: first block of the run, linked through word 0
runsHeld: u64               // bit c set while run c may be nonempty (flush walks only those)
```

`BaselineLayout` (`engine/src/js_baseline.silk`, the layout probe) gains `runs` (offset of
`RuntimeState.runs` from the runtime header, for `[r13 + runs + 8c]`), `census` (offset of
`census[CENSUS_OBJECTS_ALLOCATED]`) and `freshHeader` (the 64-bit header word of a fresh pooled
object cell: count 0, mark 0, kind Object, owner `OWNER_POOLED`, young 1, computed by writing a
`HeapHeader` and reading it back, so the jit never assumes the field order).

### 3.2 Invariants

- **A1.** A block on run `c` is a pooled block of class `c`, allocated from this runtime's
  provider, charged to the ledger, and published as a GC cell of this runtime: its cell bit and
  young bit are set and its arena is on the runtime's young list. It is not a live cell: its word 0
  links the run, the rest is garbage.
- **A2.** Nothing reads arena cell bitmaps while a run is nonempty. `js_gc.collectCells`,
  and `walkCells` call `flushRuns(runtime)` first (`promoteYoung`, `ageYoung` and `rescanRestore`
  run inside a collection, after it), and so does `destroyRuntime` before it frees the arenas; `firstArena` and `passArena` gain
  `require(state.runsHeld == 0)`, which the engine's own tests exercise on every collection.
- **A3.** Compiled code changes a run only between safepoints (pop at allocation, push at an
  inline free). The engine changes runs only in `refill` (called by compiled code, not a
  safepoint), `flushRuns` (engine code) and `takeForExit` (called by `jitFrameExit`).
- **A4.** `refill` hands out nothing while `observeFresh` is set, and `flushRuns` runs when it is
  set (`js_core_types.refreshObservation` and the two setters of `observeFresh`), so every object
  the debugger or an allocation realm must see is made by the engine.

### 3.3 `refill(runtime, class) -> u32`

C ABI, exported to compiled code as BaselineEnv helper `REFILL`. Not a safepoint: it never runs
JavaScript, never drains, never collects, and allocates only pool blocks.

1. If `observeFresh`, return 0.
2. Spare cells first: if `classBytes(class)` equals the cell size of a spare bin
   (`js_gc.spareCellBytes(bin)`, new), move up to `RUN_REFILL` (32) parked cells of that bin to the
   run. They are already charged; publish each (step 4).
3. Otherwise, if `usedBytes + RUN_REFILL * classBytes(class) > mallocGcThreshold`, return 0 (the
   caller then goes through `SERVICE_ALLOC`, which collects).
4. `runtime_memory.takeRun(provider, class, RUN_REFILL, out)` (new, next to `takeOwned`): pops up
   to that many blocks from the owner cache, claiming shared ones and carving as
   `allocatePooledSlow` does, with the accounting of that many `takeOwned` calls done once (counts,
   `ownerUsed`, `ownerAllocations`, census pair, peak). It returns 0 blocks when records are kept
   (`keepsRecords`) or a sort is due (`nextPooledId` would answer 0): profiling and sorting keep the
   engine's own path.
5. Publish each block: `memory.addCell(block, runtime, &gcArenas, &gcYoungArenas)`, the same call
   `join` makes, and link it into the run. Set the class's bit in `runsHeld`.
6. Return the number of blocks added.

### 3.4 `flushRuns(runtime)`

For each class bit in `runsHeld`: for each block, `memory.removeCell(block)` then
`memory.releasePooled(block)`; clear the head and the bit. Called by the A2 list, by A4, and by
`js_compiled_alloc.teardown` from the jit's runtime teardown.

### 3.5 Accounting and bounds

A block counts as used from refill to flush, as an owner-cached block counts as handed out from
`takeOwned` to `releasePooled`. The run is a client-side free list, like the spare cells.
Consequences, stated in the file's doc comment:

- `RuntimeMemoryStats.usedBytes` overstates live memory by at most the blocks sitting in runs.
  A run only grows by blocks compiled code allocated and freed again, so its length is at most
  `RUN_REFILL` plus the number of fresh objects live in frames when it was last empty.
- The census `allocations` counts blocks handed to runs, not objects compiled code made of them.
  Compiled code adds 1 to `CENSUS_OBJECTS_ALLOCATED` per object (one `add` to memory), so the
  object census stays exact.
- The GC threshold is tested at refill time with the whole refill's bytes, so compiled code never
  goes past the threshold by more than one run of one class.

### 3.6 Templates

`js_compiled_alloc.template(runtime, shape, classId, capacity, extra) -> ?Template`:

```
struct Template {
  cellBytes: u32, sizeClass: u32,        // pooled class of the cell, or none
  slotsAt: u32,                          // offset of slot 0 from the cell (over the payload or the tail)
  elementsAt: u32,                       // fast Array: offset of element 0, else 0
  words: [u64; 8], wordAt: [u32; 8],     // the fixed words of ObjectData after the header, by offset
  selfWords: u8,                         // bit i: words[i] is an offset to add to the cell's address
  wordCount: u8
}
```

It is computed by running the same code `freshNodeWith` runs (`ObjectData.make`, the flag setters,
`initialPayload`, `ThinList.borrowing` over a tail at a fake base) on a stack copy, then reading the
words back and turning the slot and element pointers into offsets. So the jit writes exactly what
the engine writes, and nothing in the jit knows `ObjectData`'s fields. `None` when the cell is not
pooled (over 1,024 bytes), when the class is not `JS_CLASS_OBJECT` or `JS_CLASS_ARRAY`, or when
the slots would be separate (`LAYOUT_SEPARATE` in step 2's terms).

Capacity is chosen at compile time by `allocCapacity(runtime, shape, plan, written)`, which is
`prepareNode`'s decision with sampling turned off: an undecided slot plan (`SLOTS_UNDECIDED`,
`SLOTS_TRIAL`) answers `None`, so compiled code allocates only once the plan is settled and never
skews the sample. Records and plans past 8 slots get their exact count, as in `prepareNode`.

An engine test (`engine/src/js_compiled_alloc_tests.silk`) builds objects both ways for every
template kind (plain with 8, 2 and exact tails; plans past 8 slots; empty Array and array
literals of 1 to 8 values; slots over the payload) and compares the cells byte for byte, the
address words relative to the cell. This is the test that keeps the jit honest when the engine
changes `ObjectData`.

### 3.7 Compile-time queries

Read-only, called by `jit/src/jit_alloc.silk` while compiling (the compile runs in engine context
at tier-up, not at a safepoint of optimized code). Each returns references with a count that the
code then owns in its data records (released when the code is discarded, as step 2's site
records are).

| Function | Answers |
| --- | --- |
| `constructPlanOf(runtime, closure) -> ?ConstructPlan` | from `receiverCache` without touching its epoch: the closure's shape version and `prototype` slot index, the prototype `P`, the empty shape `E`, the plan's final shape and store count (when a plan exists), the forward atom and the forwarded closure (read from `P`'s holder slot) for `CONSTRUCT_FORWARD`, and whether the constructor is a base constructor without instance fields |
| `chainOf(runtime, P) -> List<*mut HeapHeader>` | the prototype chain from `P`, at most 3 objects (`receiverCache` keeps 3 versions), `None` past that or when one is exotic |
| `addTransition(runtime, shape, atom) -> ?Transition` | the shape a plain add of `atom` (flags `JS_PROP_C_W_E`) to `shape` makes, found in the shape hash or the transition memo, with the slot index; `None` when it does not exist yet (compiled code never creates shapes), when the chain has an accessor or a read-only data property of that name (looked up on the chain at compile time and guarded by watches, section 6.3) |
| `literalPlanOf(runtime, site) -> ?shape` | `literalShape` of the site without changing the cache |
| `template(...)`, `allocCapacity(...)` | 3.6 |

### 3.8 `SERVICE_ALLOC`

New baseline service (`js_baseline.SERVICE_ALLOC = 13`), the slow path when `refill` answered 0:
`triggerGC` (which may drain and collect: this is a safepoint, the frame is linked and its maps
name every live object), then `refill` without the threshold test. 0 on success; 1 with an
out-of-memory exception pending, which the code takes as a throw exit of the allocating
instruction. With `observeFresh` set, `SERVICE_ALLOC` returns `2` meaning **exit/deopt to baseline**
(never handing a freshly allocated cell back into `LOCAL`-dropping compiled code, which would
violate Invariant A4, leak shape counts, or UAF); functions compiled while `observeFresh` is active
emit `SERVICE_CONSTRUCT` / `QUEUE` drops instead of inline `new.object` + `LOCAL` drops.

### 3.9 What the interpreter pays

No interpreter path changes. `flushRuns` is one load and branch on `runsHeld` at the start of a
collection, a cell walk and teardown. The `require`s in `firstArena` and `passArena` are one
compare per collection pass. Templates and queries run at compile time. The `Inlined` changes of
section 10 run on exit paths only. Expected: 0.00% within cachegrind's noise on the eight
benchmarks; measured anyway (section 12).

## 4. Fresh objects: who frees them

Terms: a **fresh** object is one this frame allocated (inline, by `SERVICE_ALLOC`, or at an exit
for a materialization that the exit does not hand over). **Owned** SSA values (section 8) are the
values through which the frame is responsible for a fresh object.

### 4.1 Rules

- **F1.** A fresh object starts with count 0, mark 0, its shape counted (except 4.3), young, and
  published. While the frame names it, every safepoint's map names it as a `ref` (step 1), so a
  reconcile or a collection holds it.
- **F2.** On every path, after the last use of an owned value, the frame runs a **drop**: if the
  object's count is 0 and its mark is 0, then either it gives the block back to the run inline
  (`LOCAL`, 4.2) or it queues the object on the zero queue without draining (`QUEUE`, through
  `jitDisplaced`'s queue arm). Otherwise it does nothing: someone counted it, or the queue owns
  it.
- **F3.** Ownership moves, it is not shared: an owned value passed on an edge into an owned block
  parameter is not dropped there; the parameter is (section 8). An owned value passed into a block
  parameter that is not owned (it also receives values the frame does not own) is dropped with
  `QUEUE` on that edge.
- **F4.** A store that gives the value no count (step 2's tagged store into a logged object) is
  a drop with `QUEUE` of the stored value, and ends its ownership. A counted store (`+1`) ends
  ownership with no code: the count is at least 1 there, and whoever takes it back to 0 queues it.
  `return` of an owned value takes `+1` (step 1) and ends ownership.
- **F5.** An exit writes `+1` for each cell that names an object (step 1) and then runs the drops
  of the owned values it does not name (`Exit.fresh`, section 10.1): a frame that ends at an exit
  leaves no fresh object behind.

Why a drop never frees a live object. Count 0 and mark 0 together mean no count was ever taken
since allocation, or the last one taken was given back through the zero queue and the queue let
it go because the count rose again (`drainZeroFrom` unmarks a revived cell) and then fell to 0
through a release, which queues and marks it again. So at count 0 and mark 0 the object is
referenced by no heap slot, no interpreter or baseline cell, no counted engine structure, and no
other optimized frame's owned value (other frames only hold it across a call this frame made, and
the call has returned). The frame's own other values that may be the same object are exactly its
owned aliases, and F3 keeps one owner. Uncounted engine pointers (`SiteShapes` holders, the
debugger's fresh set, weak targets) exist only for objects that reached engine code; F2 sends
those to the queue (`QUEUE`) and `destroyObject` handles them, as for any object.

Why a reconcile cannot free a live fresh object: maps name it while it is live (F1), so the
reconcile's hold makes its count 1 during the drain; at the end, step 1's unhold finds it at 0 and
queues it ("dead but held"). That is why `LOCAL` drops test the mark too when a safepoint lies
between the allocation and the drop: a queued object is left to the queue, which frees it once no
map names it.

### 4.2 The `LOCAL` free

For a value whose object provably never reached engine code, the heap, another object or an exit
(section 8.2), `LOCAL` gives the block back inline:

```
  ; when a safepoint may lie between allocation and drop: count and mark test (else omitted)
  cmp    dword [o], 0                   ; referenceCount
  jne    done
  cmp    byte [o + 4], 0                ; mark
  jne    done
  ; step 2, when a check.word may have logged o: test byte [o + shape], 1; jnz queue
  ; release slots that may hold heap values (none when the pass proved them numbers)
  mov    r11, [rip + rec.shape]         ; or no code when the shape is uncounted (4.3)
  dec    dword [r11]                    ; the record holds a count: never reaches 0
  mov    r11, [r13 + runs + 8c]
  mov    [o], r11
  mov    [r13 + runs + 8c], o
done:
```

A slot release that reaches 0 goes to `jitDisplaced` (step 1): it queues, never frees. Nothing of
`destroyObject` is skipped that could apply: a `LOCAL` object is a plain object
(`JS_CLASS_OBJECT`, no class finalizer), never a prototype (making it one
needs engine code), has no weak references or recorded realm (both need engine code), and its
slots are in its cell (template). Arrays are never `LOCAL`: their drop is `QUEUE`, and
`destroyObject` frees them.

### 4.3 Uncounted shapes

An allocation whose owned value has only `LOCAL` drops, and on no path from allocation to drop
crosses a safepoint, is live at an exit, or is stored, does not count its shape, and its drop does
not uncount it: no engine code can see the object in between, and the code's data record keeps
the shape alive. A value that is stored on one path and dropped `LOCAL` on another counts its
shape at allocation and uncounts it at the `LOCAL` drop. The flag is
`ALLOC_SHAPE_UNCOUNTED` on `new.object` and the matching `drop.fresh`. This saves two
read-modify-writes per temporary, which matter for the 9 ns gate.

## 5. SSA (`jit/src/ssa.silk`)

### 5.1 Operations

| Op | Text | Meaning |
| --- | --- | --- |
| `NewObject` | `vN: ref = new.object s` | A fresh plain object of allocation site `s` (`Function.allocSites`): its template, its shape, every slot `undefined` except those the `init.slot` run right after it writes. `k` holds `ALLOC_SHAPE_UNCOUNTED`. May call `REFILL` and `SERVICE_ALLOC` (a soft safepoint, section 9.2) |
| `NewArray` | `vN: ref = new.array s` | A fresh fast Array of site `s`: its length is the site's element count, its elements follow in the run of `init.elem` |
| `InitSlot` | `init.slot o, v, i` | Slot `i` of fresh `o` takes `v`: no old value, `+1` when `v` may be a heap value. Only in the run right after `new.object` or `add.field` |
| `InitElem` | `init.elem o, v, i` | Element `i` of fresh array `o`, as `init.slot` |
| `AddField` | `add.field o, v, t` | Transition `t` (`Function.transitions`): `o`'s shape goes from `from` to `to`, its slot count to `index + 1`, slot `index` takes `v` with `+1` when heap; `to` counted, `from` uncounted. No guard: only while `FACT_FRESH(o)` holds (5.3) |
| `CheckWatched` | `check.watched h exit e` | Guard: the watched bit of holder `h` (`Function.holders`, kept alive by the code) is set. Hoisted like `check.shape` |
| `CheckProto` | `check.proto f, c exit e` | Guard: constructor `f` (a `ref`) has shape version `ConstructPlans[c].version` and its `prototype` slot holds `ConstructPlans[c].prototype` |
| `DropFresh` | `drop.fresh o, d` | Section 4: `d` indexes `Function.drops` (kind `LOCAL` or `QUEUE`, tested or not, the tag test, the slots to release, the shape counted or not) |

`Call` gains `calls.RECEIVER_MADE` (section 6.4): the receiver operand is a fresh object made for
the call, the callee is entered through its construct entry, and the result is the call's value
when it is an object, else the receiver.

### 5.2 Side tables

```
allocSites:  List<AllocSite { kind: u8 (object, array), shape: u32, classId: u32, capacity: u32,
                               elements: u32, template: u32, pc: u32 }>
shapes:      List<*mut HeapHeader>      // each held by a code data record (step 2's records)
transitions: List<Transition { from: u32, to: u32, index: u32, atom: u32 }>
holders:     List<*mut HeapHeader>      // watched prototypes the code tests and keeps alive
constructPlans: List<ConstructPlanRef { closure: u32, version: u64, slot: u32, prototype: u32 }>
templates:   List<Template>
drops:       List<Drop { kind: u8, tested: bool, tagTest: bool, shapeCounted: bool, heapSlots: u64 }>
objects:     List<ObjectRecord { site: u32, firstField: u32, fieldCount: u32 }>  // exit records
```

`Exit` gains `firstFresh` and `freshCount` into `Function.exitFresh: List<u32>` (owned values the
exit must drop). This is not step 1's deleted `Exit.drops`: those were counted values to release;
these are fresh objects to queue when nobody counted them.

`SlotMode` gains `Object`: the slot's `value` is an index into `Function.objects`, whose fields are
`fieldCount` slots of `Function.slots` from `firstField` (any mode, `Object` included).

### 5.3 Facts (`jit/src/ssa_shapes.silk`)

`FACT_FRESH` (bit 11 of step 2's `u16` facts): the value was defined by `new.object`, `new.array`
or a materialization, and no hard safepoint, soft safepoint taken by a slow path that can run
JavaScript, or store of the value lies between. It implies `FACT_OBJECT`, `FACT_SHAPE` (the
site's shape, then each `add.field`'s `to`), `FACT_INCELL` with the template's layout (step 2), and
that the object is extensible with no roles. Shape facts give `get.field` and `put.field` on a
fresh object constant slots with no test. `FACT_FRESH` dies where `FACT_SHAPE` dies.

### 5.4 Printer

```
v9: ref = new.object @2 (Vector, cap 8, 176 B, class 10)
init.slot v9, v3, 0
add.field v9, v4, t1 (y: #41 -> #42, slot 1)
check.watched h0 (Vector.prototype) exit e2
check.proto v1, c0 exit e3
drop.fresh v9 local untested shape-uncounted
e5: pc 211 [local 0 = obj#1, ...] obj#1 = @2 {f64 v12, f64 v13, f64 v14}
```

### 5.5 Verifier (`jit/src/ssa_verify.silk`)

- `init.slot` and `init.elem` follow their allocation in the same block, in one run, indexes in
  range of the site's capacity or element count, each index once.
- `add.field o` only where `FACT_FRESH(o)` holds and `o`'s shape by facts is `t.from` (the
  verifier reruns the facts walk, as step 2's verifier does).
- Every owned value has exactly one drop or ownership end on every path from its definition to
  each function exit (return, exit, throw); no owned value is used after its drop (rerun of the
  ownership dataflow of section 8).
- `SlotMode.Object` records form a DAG or cycles only through `Object` fields (allowed: two-phase
  materialization), every field slot's mode matches its value's representation.
- No `new.object` of a site whose template is `None`.

## 6. Translation (`jit/src/ssa_translate.silk`, `jit/src/jit_alloc.silk`)

### 6.1 Object literals

`OP_object` followed by a run of `OP_define_field` (value computed before each) whose site has a
literal shape (`literalPlanOf`) with exactly those atoms as plain data properties, in that order,
becomes `new.object s` (site: the literal shape and its capacity) at `OP_object` and, at each
`define_field`, a store into the slot of its atom: `init.slot` while no instruction with an effect
lies between, `put.field` on a constant slot (with `FACT_FRESH`) after. Anything else in the literal
(computed keys, accessors, `__proto__:`, spread, methods, a missing cached shape) keeps today's
steps for the whole literal. An exit in the middle of the literal resumes the interpreter with an
object that already has the final shape and `undefined` in the slots not yet defined; the
interpreter's `define_field` on an existing own writable data property writes the value and keeps
the shape, so the result is the same object the interpreter would have built.

### 6.2 Array literals and `new Array()`

`OP_array_from n` with `n` at most 16 becomes `new.array s` with `init.elem` of the `n` values.
`new Array()` with a callee test for the realm's `Array` constructor (an exact target) becomes
`new.array` with 0 elements. The site's template is the engine's array literal layout (values in
the tail, `FastArrayData` over them, `ctx.arrayShape` with length in slot 0).

### 6.3 `new F(...)` with a known constructor

Targets. `jit_runtime.candidates` stops skipping `call_constructor` sites. `js_feedback` records,
for a constructor site's `TARGET_BYTECODE` target, the closure as well (`Target.closure`,
retained like `function`), so a site with one closure gives an exact target (`TARGET_EXACT`,
`inline.keepClosure`). `CallTarget` gains `construct: bool` and the `ConstructPlan` from
`constructPlanOf`.

Guards, before anything is allocated (the exit is the state of the `call_constructor`
instruction, so an exit there restarts the `new` in baseline code):

1. `check.callee f, k` (exact): the closure.
2. `check.proto f, c`: `f`'s shape version is the one the plan was recorded for, and the
   `prototype` slot holds `P` (tag and payload compared with constants). Hoistable.
3. `check.watched h` for `P` and every object of `chainOf(P)` when the body adds properties
   (an accessor or a read-only property of an added name appearing later on the chain changes
   what the add does) or when a method is resolved through them (forwarders, 6.5). The jit asks
   `inline.watchHolder` for each at compile time, as known methods do. Hoistable.

Base constructors only (`isDerivedClassConstructor` false, no instance fields: `fieldsReference`
255). Derived and field-bearing classes keep `SERVICE_CONSTRUCT`.

Then, by the plan and the body:

| Case | Translation |
| --- | --- |
| Body inlinable (the existing limits: bytes, blocks, depth, sites) | `this = new.object s(E)`, then the body inlined with `this` as receiver and `new.target` the constant `f`; each `this.x = v` that `addTransition` resolves is `add.field`; the body's result rule (6.6) |
| `CONSTRUCT_FORWARD` (`this.initialize.apply(this, arguments)`) whose forwarded method is a closure inlinable as above | `this = new.object s(E)`, `check.watched` for the holder of the method and for `Function.prototype` (the `apply` read), then the forwarded method inlined with `this` and the `new`'s own arguments; the result is always `this` |
| Body not inlinable, base constructor with baseline code | `this = new.object s(E)`, `call f` with `calls.RECEIVER_MADE` through the construct entry (6.4) |
| Anything else | `call` with `calls.CONSTRUCT` (`SERVICE_CONSTRUCT`), as today |

The refusal of `new` inside an inlined body goes: a `new` inside a body is translated by the same
table, at any depth.

### 6.4 Receiver-made calls

`call f, this, k | RECEIVER_MADE`: the call protocol of step 1 (`x64_safepoints.call`) with
`STUB_CALL_CONSTRUCT` (new in `jit/src/baseline.silk`, next to `STUB_CALL_KEEP`): it enters the
callee's construct entry, which baseline code already has for `SERVICE_NEW`'s `NEW_RECEIVER`
answer, with the receiver lent in its cell and `new.target` the callee. The result comes back in
rax:rdx; the template tests its tag and takes `this` (owned by the frame) for a result that is not
an object, else adopts the result (step 1) and drops `this` (F2). `this` is an argument of a call,
so its drop is `QUEUE` (it reached engine code).

### 6.5 Forwarders and `apply`

`CONSTRUCT_FORWARD` is the engine's own recognition (`js_bytecode.constructForm`) of a body that
is exactly `this.<atom>.apply(this, arguments)`. `constructPlanOf` answers the atom and the
closure read from the holder slot `ForwardEntry.holderIndex` of the prototype of version
`holderVersion`. The jit inlines that closure's body directly: no frame for `f`, no `arguments`
object, no `apply`. The guards are 6.3's plus `check.watched` of the holder (so the method is
still that closure) and of `Function.prototype` (so `apply` is still the native the engine
resolved). An exit inside the forwarded body records a forward frame (section 10.3).

### 6.6 Result rule and `this` in inlined constructors

A `return e` in an inlined constructor body: when `e` is known to be an object, the result is `e`
and `this` is dropped (F2); when known not to be, the result is `this`; otherwise a `tag.is`
branch picks one of the two at runtime. A fall off the end or `return` without a value yields
`this`. `new.target` reads the constant `f`.

## 7. Escape analysis (`jit/src/ssa_escape.silk`, new)

Pipeline (step 1 and step 2 order with this step's passes in bold): translate, simplify,
**escape**, simplify, regions, hoist, repr, **fresh**, verify, `x64_opt`.

### 7.1 Model

The analysis keeps, at each program point, a state:

```
VirtualObject { site: u32, shape: u32, fields: List<u32> (SSA values), origin: Bitset (allocation ids) }
State { objects: Map<id, Either<VirtualObject, u32 /* materialized ref */>>, alias: Map<SSA value, id> }
```

An id is created by each `new.object` (and each merge object, 7.4). `alias` maps every SSA value
that denotes a tracked object to its id: the allocation's result, and block parameters that merges
made into ids.

### 7.2 Uses

For an operand `x` with `alias[x] = id` and `objects[id]` virtual:

| Use | Effect |
| --- | --- |
| `init.slot x, v, i`, `put.field x, v` on slot `i`, `add.field x, v, t` | `fields[i] = v` (and `shape = t.to`); instruction removed |
| `get.field x` with slot `i` known by the virtual shape (own data property) | uses of its result become `fields[i]`; removed |
| `get.field x` resolved on the prototype chain at compile time (data property of a watched holder) | a `check.watched` of the holder and the constant read (`TARGET_KNOWN`'s form), no receiver test |
| `check.shape x, k`, `check.tag x`, `to.ref x`, `tag.is x`, `check.layout x`, `check.word x` | folded by the virtual shape and class; a check that would fail becomes an unconditional exit |
| `strict.equals x, y` (`===` only; never abstract `==`) | `true` when `alias[y] == id`; `false` when `y` is no tracked object, or another id whose `origin` is disjoint from `id`'s; otherwise both are materialized |
| exit slot naming `x` | slot becomes `SlotMode.Object` with a record of the current shape and fields (7.6) |
| `drop.fresh` | does not exist yet (the fresh pass runs later) |
| anything else (call argument or receiver, `put.field`/`put.elem`/`put.var`/`put.scope` storing `x` as a value, `return x`, `get.elem`/`put.elem` on `x`, a step, a helper call taking `x`, an inlined frame record at a call in a body that names `x` as receiver, a poll's slow path does not count: it only needs exits) | **materialize** before the instruction: `m = new.object site` with an `init.slot` per field, `objects[id] = m`, the operand replaced by `m` |

A materialized id's uses all read `m` from then on; nothing more is tracked for it. Field values
that are themselves virtual objects are materialized first, depth first (a cycle of virtual
objects: allocate all of the cycle, then `init.slot` all, which `init.slot`'s "right after"
rule allows by placing the allocations together).

### 7.3 Arrays

Arrays are allocated inline (6.2) but never virtual in this step: every use of a `new.array`
result is an escape for the analysis. None of the gate's sites is an array temporary.

### 7.4 Merges

At a block with several predecessors, for each id in any predecessor state:

- Virtual in every predecessor with the same shape: virtual at the block. For each field whose
  values differ, a new block parameter takes them (edge arguments appended). The block parameter
  that received the object itself (if any) aliases the id.
- Materialized in every predecessor: one block parameter of the refs (or the common ref).
- Mixed, or virtual with different shapes: materialized at the end of each predecessor where it is
  virtual (before the terminator; a predecessor with several successors gets an edge block), then
  as above.
- Present in some predecessors only (allocated on one path): it is live at the block only through
  a block parameter. If every argument of that parameter aliases a virtual object, all of one
  shape, the parameter becomes a **merge object**: a new id, virtual, fields from new parameters,
  `origin` the union, provided none of the merged ids is live at the block by any other value (by
  `ssa_liveness`). Otherwise the arguments are materialized in their predecessors and the parameter
  is a ref.

### 7.5 Loops

Blocks in reverse postorder; a loop header first takes the state of its entry edge. At each back
edge the state is compared with the header's: an id materialized at a back edge but virtual at the
header is materialized at the header's entry instead; a field whose value differs between the
entry and a back edge gets a header parameter. The loop is walked again from its header with the
new state, until nothing changes or 8 rounds have passed, after which every id virtual at the
header is materialized on the entry edge. Each round materializes at least one more id or adds at
least one more parameter, so the bound is only a guard against a bug. A loop-carried accumulator
(`acc = acc.add(d)`) is a merge object whose three fields are header parameters: no allocation in
the loop.

### 7.6 Exits

An exit slot naming a virtual object becomes `SlotMode.Object` with an `ObjectRecord` of the
state at the exit: the site of the allocation (for the template and size class), the current shape
(through `transitions`, the shape table index), and one field slot per slot of that shape, each in
the narrowest mode of its value. Records are shared by every slot of one exit that names the same
id (identity survives the exit) and deduplicated across exits with equal content. An exit names at
most 64 objects; past that, the analysis materializes the excess before the exit's instruction.

### 7.7 Rewrite

The analysis records decisions (removed instructions, value replacements, materialization points
by instruction or edge, new block parameters, exit rewrites); one rewrite pass applies them and
compacts. Then `simplify` folds `unbox.f64 (box.f64 x)` and similar pairs, which is where the
fields of a scalar-replaced `Vector` become plain `f64` values.

### 7.8 Limits

At most 256 allocations tracked per function (more are materialized where they are made), at most
64 fields per virtual object (templates past that are rare and stay materialized), at most 8 loop
rounds. Each limit has a counter in `--jit-stats` (`escape-limits`).

## 8. Ownership and drops (`jit/src/ssa_fresh.silk`, new)

Runs last before verification, on the final SSA, so liveness is what the backend will see.

### 8.1 Owned values

Forward dataflow over blocks: a value is owned when it is the result of `new.object`,
`new.array`, or a `call` with `RECEIVER_MADE`'s receiver (the receiver, not the result). A block
parameter is owned when every incoming argument is owned (optimistic at loop headers, iterated to
a fixed point). Ownership ends at: a counted store of the value (F4), `return` (F4), a
`QUEUE`-drop store into a tagged object (F4), an edge into a non-owned parameter (a `QUEUE` drop on
the edge, F3), an edge into an owned parameter (moved), and death (8.3).

### 8.2 Kind of each drop

Per drop, `LOCAL` when on every path from the allocation to that drop (through the owned
parameters that carried it) the object is used only by: field reads and stores of constant slots,
`add.field`, `init.slot` into it, guards, `strict.equals` (`===` only; never abstract `equals`),
and exits that do not name it. Any call argument, receiver, abstract `equals`, store of it as a
value, step or helper taking it makes it `QUEUE`. A drop is **tested** unless the value is `LOCAL` and no safepoint (hard OR soft, explicitly
including any `new.object` or `new.array` whose slow path can call `SERVICE_ALLOC -> triggerGC ->
reconcile`) lies on any path between allocation and drop (only then are count and mark 0 by
construction; the same rule governs `ALLOC_SHAPE_UNCOUNTED`). The **tag test** is added when step 2's region
state is `maybe` at the drop and any `check.word` on the value or its owned aliases exists.
`heapSlots` is the set of slots whose value at the drop may be a heap value, from the fields'
representations (`f64`, `i32`, `bool` slots are not in it).

### 8.3 Placement

Liveness over the final SSA (`ssa_liveness`): for each owned value, a `drop.fresh` after the
instruction of its last use in a block where it dies, and on each edge where it is live out of the
predecessor but not live into the successor (critical edges split). For each exit, the owned values
live at the exit's position and not named by its slots go to `Exit.fresh`. A drop directly after
a counted store of the same value is omitted (F4).

## 9. Backend (`jit/src/x64_opt.silk` templates, `jit/src/x64_alloc.silk` new)

### 9.1 `new.object`

`x64_alloc.allocate(site, result)` with the result in a register `o`, scratch r11:

```
  mov   o, [r13 + runs + 8c]
  test  o, o
  jz    refill_k                      ; out of line
again_k:
  mov   r11, [o]
  mov   [r13 + runs + 8c], r11
  mov   r11, freshHeader              ; count 0, mark 0, Object, pooled, young
  mov   [o], r11
  ; template words: imm32 stores where the word fits, else through r11
  mov   qword [o + 8], flagsWord      ; flags, roles, class, weakRefCount
  mov   r11, [rip + rec.shape]
  mov   [o + shapeAt], r11
  inc   dword [r11]                   ; unless ALLOC_SHAPE_UNCOUNTED
  lea   r11, [o + slotsAt]
  mov   [o + slotListAt], r11
  mov   r11, countAndMeta
  mov   [o + slotListAt + 8], r11
  mov   qword [o + payloadAt], emptyTag
  add   qword [r13 + census], 1
  ; the init.slot run: two stores per slot (tag, payload), +1 for a heap value
  ; slots the run does not write: undefined (two stores each)
```

`refill_k` (out of line): saves the live caller-saved registers, calls `REFILL` (not a safepoint,
like `jitDisplaced`), restores; nonzero: reload the head, jump to `again_k`. Zero: the
`SERVICE_ALLOC` call as a soft safepoint (step 1 protocol: live refs and tagged values to their
homes, map, link, call, unlink); in step 2's `maybe` region state the slow path settles first and
re-tags after, as a poll's slow path does (`Function.retags` gains the instruction); answer 1 jumps
to the instruction's throw exit; answer 2 takes the object from the record result and skips to the
`init.slot` run; answer 0 jumps back to the pop.

### 9.2 Other templates

| Op | Lowering |
| --- | --- |
| `new.array s` | as 9.1 with the array template: the element pointer word and the element count, length 0 + n in slot 0, then the `init.elem` stores |
| `init.slot`, `init.elem` | two stores; `inc dword [v]` first when `v` may be a heap value (a tag test when its representation is `value`) |
| `add.field o, v, t` | `mov r11, [rip + rec.to]; inc dword [r11]; mov [o + shapeAt], r11; mov r11, [rip + rec.from]; dec dword [r11]` (never 0: the record holds it), `mov dword [o + slotCountAt], index + 1`, the slot stores at `slotsAt + 16 index`. The shape counts are skipped when the allocation is `ALLOC_SHAPE_UNCOUNTED` |
| `check.watched h` | `mov r11, [rip + rec.holder]; test byte [r11 + rolesAt], watched; jz exit` |
| `check.proto f, c` | `cmp qword [f + shape], ...` by version (`[[f + shape] + version]`), then the slot's tag and payload against the constants |
| `drop.fresh` | 4.2 for `LOCAL`; for `QUEUE`: the test, then `call jitQueueFresh` out of line (saves caller-saved registers) |
| `call ... RECEIVER_MADE` | 6.4 |

`jitQueueFresh(runtime, cell)` is `jitDisplaced`'s object arm without the decrement: `if markOf ==
0 { queueZero(runtime, cell, true) }`. Not a safepoint (step 1's H2 list gains it).

## 10. Exits and deopt

### 10.1 What `jitFrameExit` does (`jit/src/x64_frame_exit.silk`)

Order, after step 2's settle:

1. **Materialize.** Collect the object records the exit's entries reach (through `ENTRY_OBJECT`
   entries and the fields of records, depth first, each once). For each, allocate a cell with
   `js_compiled_alloc.takeForExit(runtime, site)`: run pop, else `refill` without the threshold
   test, else the provider through `objects.freshNode` without `triggerGC` (an exit must not
   collect: the frame's values are not yet in cells). The cell is fresh (count 0) with its
   record's shape counted and every slot `undefined`.
2. **Fill fields.** Each field entry is read like a cell entry (step 1's kinds) and written into
   the slot with `+1` for a heap value; an `ENTRY_OBJECT` field writes the materialized cell with
   `+1`.
3. **Write cells** as today, `ENTRY_OBJECT` writing `ValueBits.Object` of the materialized cell
   with `+1`. Every materialized object now has count at least 1.
4. **Fresh drops.** For each `ENTRY_DROP_FRESH` entry (the place of an owned value the exit does
   not name): if its count and mark are 0, `queueZero`.

New entry kinds in `jit/src/jit_exit_state.silk`: `ENTRY_OBJECT` (operand: record index in the
exit table's object section) and `ENTRY_DROP_FRESH` (operand: a register or frame place, as
`ENTRY_REF_REGISTER` / `ENTRY_REF_FRAME`). The object section follows the chunk words of the
function's exit tables: per record, a word `site << 8 | fieldCount`, then the shape's table index,
then `fieldCount` entries in the chunk encoding. `x64_exits.silk` writes it; equal records are
stored once.

Out of memory in step 1: `takeForExit` draws from a pre-reserved per-runtime emergency exit pool
(64 cells, matching section 7.6's per-exit cap, replenished at safe points outside exits) when the
run and provider cannot allocate without collecting. If even the reserve cannot satisfy
materialization (for example, nested host OOM), the exit frees what it materialized back to the
appropriate source and aborts as an uncatchable fatal OOM rather than writing `undefined` into live
JS locals and resuming a `catch` handler.

### 10.2 Exits inside inlined constructors

`ssa.ExitFrame` gains `rule: u8` (`RULE_CALL`, `RULE_CONSTRUCT`, `RULE_FORWARD`) and its receiver
slot. `jit_exit_state`'s frame words grow from 5 to 6 (the rule and the receiver's entry index).
`js_baseline.Inlined` gains `rule: u8` and `receiver: ValueBits` (owned). In the engine:

- `js_vm.resumeInlined`: for an inner record with `RULE_CONSTRUCT`, the call at `after` is a
  `call_constructor` (operands: function, new.target, arguments); `callInlined` is made with the
  record's receiver as `this` and `newTarget` the function. For `RULE_FORWARD`, the call at
  `after` is the `apply` of a forwarder frame that was not materialized as a frame of its own: the
  record describes the forwarded method's activation, the function is the record's closure, the
  receiver the record's receiver, and the arguments those of the `call_constructor` in the caller.
- `callInlined`: passes `newTarget` through to `callResuming`; after the call returns, applies the
  rule: `RULE_CONSTRUCT` takes the receiver for a result that is not an object (releasing the
  result), `RULE_FORWARD` always takes the receiver (releasing the forwarded method's result).
  The receiver's count moves to the result or is released.
- `baselineInlined` (the outermost record, `SERVICE_INLINED`): `extra` counts two operands below
  the arguments for a construct call, as `resumeInlined` does for a method call.

An exit before the constructor's allocation (its guards) restarts the `new` in baseline code with
nothing to drop. An exit after the allocation and before the body's first effect still restarts
the call: the object is virtual (nothing to free) or fresh and unnamed (an `Exit.fresh` drop
queues it). After an effect, the frames exit above finishes the body.

### 10.3 Why exits stay correct

- **Completeness.** Every value the interpreter state names is written: scalar-replaced objects
  through records, with the shape and fields they have at that point of the program, identity
  preserved within an exit.
- **Counts.** Materialized objects get exactly one count per cell and per field that names them;
  their fields get one count each, as an engine-built object owns them; owned values the exit
  does not name are queued if nobody counted them. Nothing the frame holds is lost or counted
  twice.
- **No collection while the state is half written.** Materialization never collects (10.1 step 1);
  the frame is unlinked during an exit (step 1), and nothing in the exit runs JavaScript.
- **Regions.** Step 2's settle runs first, so materialized objects and the objects their fields
  name have precise counts.
- **Stress.** `--jit-opt-stress` (step 1) fails every Nth guard, including the constructor guards
  and guards inside inlined constructor bodies with virtual objects live.

## 11. With the other steps

- **Step 1.** H1 becomes: optimized code frees nothing except its own fresh objects through
  `LOCAL` drops, which by 8.2 no other code can reach. H2's list of non-safepoint calls gains
  `REFILL` and `jitQueueFresh`. Maps name fresh objects as `ref`s. The "temporaries" paragraph of
  step 1's section 3.6 is what section 4 implements.
- **Step 2.** Fresh objects are never logged while `FACT_FRESH` holds (their shape is a fact, no
  `check.word` is emitted for them), so their stores are counted stores with a known old value
  (`undefined` for `init.slot` and `add.field`, so no decrement). Step 2's note that inline
  allocation must create objects already tagged is not needed: a fresh object has no snapshot to
  settle, and a store of a fresh value into a tagged object is a `QUEUE` drop (F4). The `LOCAL`
  drop of an object that a `check.word` may have logged tests the tag bit and queues it instead.
- **Step 4.** Native calls pass fresh objects as arguments; the callee does not own them, so
  nothing changes for drops. A callee that returns a fresh object returns it with `+1` (step 1's
  `return`), so ownership never crosses frames.
- **Step 6.** Allocation site records hold shapes and templates in code data pages (step 2's
  `allocateData`); persisted code must resolve them at load as it resolves site records.

## 12. Tests

- **Engine** (`engine/src/js_compiled_alloc_tests.silk`): template equivalence (3.6); refill
  and flush keep `RuntimeMemoryStats` and the pool census consistent (after a flush, stats equal
  those of a runtime that never refilled, minus nothing); a collection with nonempty runs flushes
  them and finds no stale cell; `runsHeld` with `observeFresh` set stays 0; `takeForExit` never
  calls `triggerGC` (a test hook counts calls); `constructPlanOf`, `addTransition` and
  `literalPlanOf` change no cache (snapshots of `receiverCache`, `constructCache`, the transition
  memo and `literalCache` before and after are equal); `resumeInlined` with `RULE_CONSTRUCT` and
  `RULE_FORWARD` records built by hand.
- **Golden SSA** (`jit/src/ssa_tests.silk`, `jit/src/ssa_escape_tests.silk` new):
  - `alloc.js`'s kernel after inlining, before escape analysis: two `new.object` per turn; the
    `scale` result `s` is live across `p`'s `new.object` (a soft safepoint) so it keeps its shape
    counted and is dropped `local tested` after `add`'s reads; the `add` result `p` has no
    safepoint before its drop on the non-store arm, its ownership ends at `put.elem` on the store
    arm, and it takes `local untested` on the non-store arm;
  - the same after escape analysis: no `new.object` in the loop but one in the arm of
    `(i & 7) == 0`, with three `init.slot`s and the `put.elem`;
  - an accumulator loop (`acc = acc.add(d)`): no allocation in the loop, three `f64` header
    parameters, one materialization after the loop;
  - `Sphere.intersect`'s shape: the info object virtual on both arms, different final shapes,
    materialized at the end of each arm before the `return` merge, the first `Color` of
    `initialize` never allocated on the hit arm;
  - exits: a guard inside the loop names a virtual `Vector`: `obj#n` with three `f64` fields;
    two locals naming one virtual object share one record;
  - identity: `a === b` of two allocations folds to `false`, of a merge object and one of its
    inputs live after the merge materializes both;
  - literals: `{x: i, y: i + 1}` in a loop, scalar-replaced; `[a, b]` allocated;
  - constructors: plan form, `CONSTRUCT_EVAL` form, forwarder, a constructor returning an object,
    one returning a primitive, `new.target` read, a long constructor as a `RECEIVER_MADE` call;
  - the verifier's new rejections: `add.field` without `FACT_FRESH`, an owned value dropped twice,
    used after its drop, or not dropped on one path; `init.slot` out of its run.
- **JIT scripts** (`jit/tests/baseline/t70.js` and on, `jit/scripts/baseline_scripts.py`): every
  `t70+` runs under the interpreter, baseline, `opt`, `opt-eager` and `opt-stress`:
  temporaries that escape through a call that stores them, returns them, or drops them; stored
  into globals, arrays, closures' variables and other temporaries; `WeakRef` and
  `FinalizationRegistry` on temporaries; identity comparisons; exits at every guard of a loop with
  virtual objects live (forced by a type change at turn N); a constructor that throws after its
  first store; `F.prototype` replaced, a setter added to `Object.prototype` for an added name, and
  `Vector.prototype.initialize` replaced while a loop allocates; `Object.freeze(this)` inside a
  called function; `Class.create` classes with three to eight fields; object and array literals
  with every unsupported form next to supported ones; deep recursion allocating at every level;
  10 million temporaries in a loop with a poll every turn (`--jit-poll-every=1`, step 2) and a
  collection forced every 1,000 turns (`gc()` in the dev shell).
- **Memcheck**: the new scripts under `valgrind --tool=memcheck` on a dev shell at
  `--jit-opt=2 --jit-threshold=1`, with `CHECK_CELL_BITS` set to true in that build (the debug
  checker of stale cell bits in `runtime_memory.silk`).
- **Differential** (`engine/scripts/differential.py`): a new flavour `alloc` (constructors of the
  four forms, literals, temporaries in loops, escapes into calls, fields, arrays and closures,
  identity tests, prototype changes between turns, throws in constructors, `new.target`), and
  `construct` (forwarders and `RECEIVER_MADE` calls with prototype and method changes); 1,500
  programs over `plain,baseline,opt,opt-eager,opt-stress` plus 500 each of `alloc`, `construct`,
  `fields`, `aliases`, `hoists`, `regions`.
- **Benchmarks**: the eight with the gate flags print `done`; `--jit-stats` reports
  `alloc-inline`, `alloc-refills`, `alloc-slow`, `freed-local`, `queued-fresh`,
  `scalar-replaced`, `materialized`, `exit-materialized`, `escape-limits`, `ctor-inlined`,
  `ctor-receiver-made`, `ctor-service`.
- **Interpreter**: cachegrind of the plain engine on the eight benchmarks before and after
  increment 1, within 0.5% (`engine/scripts/v8bench.py --instructions old new`).
- `silk test` in `jit`, the engine's `scripts/check.py` after engine edits.

## 13. Measuring the gate

On a quiet machine (no build or valgrind running), release JIT shell, `--jit-opt=20
--jit-threshold=20`, `taskset -c 1`, as steps 1 and 2:

- **Allocation kernel.** 15 interleaved runs of the shell and of node on `model/alloc.js`; the
  gate is our median `alloc` line: 9.0 ns or less after increment 4, 3.5 ns or less after
  increment 5. In the same session, `model/alloc.c` built with `-DSTRAT=1 -DEA=0`, `-DSTRAT=1
  -DEA=1` and the new `-DSTRAT=3` (our exact layout), so the report says how far the JIT is from
  its target code.
- **Instructions.** `valgrind --tool=callgrind --dump-instr=yes` of the shell on `alloc.js` with
  `--jit-dump`, then `tools/breakdown.py`: instructions of optimized code per iteration
  (expected about 80 after increment 4, about 30 after increment 5), and the share outside
  optimized code (expected under 2%: refills only). `cachegrind` of the `STRAT=3` model gives the
  target count.
- **RayTrace.** `tools/make_warm.py` from the evidence folder, then 15 interleaved runs of the
  shell and node on `w-raytrace.js`; the gate is our median `steady_total` at most node's median
  in the same runs. Report fastest and median, and callgrind's breakdown: `planned`,
  `baselineConstruct`, `cachedForwardFrom` and `forwardedTarget` should be gone from the top of
  other-engine, and allocation plus freeing under 5% of the run.
- **EarleyBoyer and DeltaBlue** are not gates of this step, but report their `baselineConstruct`
  share and steady state against step 2's, so step 4 starts from known numbers.

## 14. Increments

Each is a commit or a short series that leaves every check green. Streams that can run in
parallel are marked. Step 3 starts when step 1 has landed through its increment 5b (calls,
safepoints, maps) and step 2 through its increment 3 (code data records); increments 0, 1 and the
analysis half of 5 can start before.

**0. Evidence** (any time). `model/alloc.c` gains `STRAT=3`: `STRAT=1` with our cell layout and
initialization (the 8-byte header word, the ObjectData words, 16-byte slots, the shape count and
census add), so the 9 ns gate has its target code. Check: every documented flag combination builds
and prints the same result line; the README's allocation table gains the row.

**1. Engine** (stream E). Section 3 in full: `js_compiled_alloc.silk` (runs, `refill`,
`flushRuns`, `takeForExit`, `adoptFresh`, templates, `allocCapacity`, the four queries),
`runtime_memory.takeRun`, `js_gc.spareCellBytes`, the A2 flushes and `require`s, A4, the
`RuntimeState` fields, `BaselineLayout.runs`/`census`/`freshHeader`, `SERVICE_ALLOC` in the
service dispatch (`js_vm.silk`), `js_feedback`'s constructor closures. Check: the engine tests of
section 12, `check.py`, interpreter cachegrind within 0.5%, JIT tests and differential `opt` and
`opt-eager` unchanged.

**2. Inline allocation of literals** (stream A, after 1 and step 1's 5b). SSA ops `new.object`,
`new.array`, `init.slot`, `init.elem`, `drop.fresh`, `FACT_FRESH`, the tables, the printer, the
verifier rules; `ssa_fresh` (ownership, drop kinds, placement, `Exit.fresh`); translation of
literals (6.1, 6.2); `x64_alloc.silk` with the allocation, refill and `SERVICE_ALLOC` paths and the
drops; `ENTRY_DROP_FRESH`; `jitQueueFresh`. Check: golden SSA of literals in loops; scripts with
literals (`t70` to `t72`); memcheck; differential with the `alloc` flavour (literal programs only
at this point); `alloc-inline` nonzero on DeltaBlue and EarleyBoyer.

**3. Constructors by receiver** (stream A, after 2). Construct targets in `candidates`,
`check.callee` for exact constructor closures, `check.proto`, `check.watched`, `RECEIVER_MADE`
calls and `STUB_CALL_CONSTRUCT`. Check: scripts `t73` and `t74` (prototype changes, constructors
returning objects); EarleyBoyer's and DeltaBlue's `baselineConstruct` share measured (it should
fall: `sc_Pair` is a plan form and goes to inlining in increment 4, but long constructors move
here).

**4. Inlined constructors** (stream A, after 3; the engine half, stream E, in parallel).
`add.field` and `addTransition`; inlined bodies for plan, recipe and generic base constructors;
forwarders (6.5); the result rule; `new` inside inlined bodies; `ExitFrame.rule`, six frame
words, `Inlined.rule` and `receiver`, `resumeInlined`/`callInlined`/`baselineInlined`; field reads
on fresh objects through facts (no tests). Check: all scripts, memcheck, differential `alloc` and
`construct` with `opt-stress`; then **the first gate: allocation kernel at 9.0 ns or less**
(section 13). If it misses, the callgrind breakdown of the kernel names the instructions over the
`STRAT=3` model's, and they are cut here before going on.

**5. Escape analysis** (stream S; its analysis and golden tests can start after increment 2 on
hand-built SSA). `ssa_escape.silk` (7.1 to 7.8), `SlotMode.Object`, `Function.objects`,
`ENTRY_OBJECT` and the exit object section, materialization in `jitFrameExit` (10.1), the
out-of-memory path, `ALLOC_SHAPE_UNCOUNTED`. Check: every test of section 12; then **the second
gate: allocation kernel at 3.5 ns or less, RayTrace steady state at or under V8's** (section 13).

**6. Docs and deletions.** Section 15, then every check of section 12 again.

## 15. What is deleted at the end

- In `ssa_translate.silk`: the refusal of `new` inside inlined bodies; `OP_object`,
  `OP_define_field` and `OP_array_from` leave `genericOpcode` and are stepped only through the
  translator's explicit fallback for unsupported literal forms (one function, `literalFallback`,
  that emits the step), so the generic list no longer claims them.
- In `jit_runtime.candidates`: the `site.opcode == op.OP_call_constructor` skip.
- In the backend: the `new` path of step 1's call template that adopted the engine's owned object
  for sites with a known constructor (only `SERVICE_CONSTRUCT` for unknown or derived targets
  remains, through the general call).
- `docs/jit/optimizer.md`: "`new` goes through the engine's `SERVICE_CONSTRUCT`", the literal
  steps in "Steps" and open item 7 (`SERVICE_QUICK` for literals) are rewritten or removed;
  `docs/jit/inlining.md` gains constructors; a new `docs/jit/allocation.md` from sections 3, 4, 7
  and 10 of this design, with A1 to A4 and F1 to F5 stated as rules for engine contributors.
- No switch lands: no `--jit-no-escape`, no `--jit-no-inline-alloc`, and no differential
  configuration for them. The comparison with and without escape analysis is the pair of gate
  measurements at increments 4 and 5.
- Nothing in the engine is deleted: the interpreter and baseline code keep `planned`, recipes,
  forwarders, `SERVICE_CONSTRUCT`, `SERVICE_NEW` and `SERVICE_QUICK`.

## 16. Risks

- **RayTrace may still be call-bound.** The plan puts 21 to 34% of RayTrace in calls and frames.
  With constructors and `Vector`/`Color` methods inlined (they no longer refuse for containing
  `new`), the remaining real calls are the polymorphic `material.getColor`, `shape.intersect` over
  the scene's shapes, and `rayTrace`'s recursion. If the gate misses only by those calls (the
  breakdown shows it), the RayTrace half of the gate moves to step 4 and is reported as such; the
  allocation kernel half must hold here.
- **A walker that skips `flushRuns`** would read a free run block as a cell. Defences: the
  `require`s in `firstArena` and `passArena`, the memcheck runs with `CHECK_CELL_BITS`, and the
  forced collections in the scripts.
- **A drop on a live object** would be a use after free that tests may not catch. Defences: the
  verifier's ownership rules, memcheck, the `aliases` and `alloc` flavours, and the argument of
  section 4.1 written into `docs/jit/allocation.md` with the engine paths that must queue (the
  same audit list as step 1's H4).
- **Register pressure** from scalar-replaced fields (three `f64` per `Vector`, several live) in
  large inlined bodies. Step 1's allocator spills by weight; if spills appear in hot loops the
  candidate is materializing low-weight objects instead of splitting their fields.
- **Compile time.** The loop rounds of 7.5 and the merge objects on functions as large as
  Richards' scheduler (150 KB of code): measure `jit: cost` on the eight benchmarks at increment 5;
  more than 20% over increment 4 is a finding to fix in this step.
- **Memory held in runs** is bounded (3.5), but a run per class used means up to 32 blocks of each
  of the classes compiled code allocates. Reported as `held-run-bytes` in `--jit-stats`.
- **Exit out of memory** changes what a same-function handler reads (10.1). V8 aborts the process
  in that case; the engine's soft out-of-memory policy makes the exception the closer match.
- **Prototype watches** give each constructor's prototype chain (`Object.prototype` included) a new
  shape version once, which invalidates caches keyed by the old version one time per object. Known
  methods already do this; `--jit-stats` reports `watched` so a program that watches many
  prototypes is visible.
