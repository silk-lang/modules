# Step 1: register backend, uncounted compiled frames, stack maps

> **Reconciled (30 Nov 2026):** Governed by [`00-runtime-abi-contract.md`](00-runtime-abi-contract.md). Key updates applied from Round 1 council review: (1) adopt Step 4's frame layout (safepoint block inside `BaselineFrame`, outgoing area at `[rsp]`) and Step 6's `Emitter.link` table from Increment 1; (2) add `OptRef` (nullable object pointer) so Richards' nullable fields stay in one register; (3) preserve `loopHeaders`/`loopRegion`/`osrMarkers` in `ssa_loops.silk` in Inc 0; (4) measure RA-only separately from uncounted frames; (5) guard all Object-family `rc == 1` uniqueness checks with `table.safepoints == 0`, assert non-reentrant `reconcile`, and keep `require(count == 0)` outside held mode; (6) fix `jitFrameExit` retain-before-drop order below.

Implementation design for step 1 of `silkjs/docs/jit/plan-2026-11-30.md`. Paths are relative to
`silkjs/modules/` in `silk-lang/modules` (the same files are under `modules/` on the lib-silkjs JIT
branch `claude/project-thread-4okpcj` at `d74b8e9`, which is what this design was read against).

Gate of the step, measured on the evidence harness (`silkjs/docs/jit/2026-11-30-evidence/`):

- Richards steady state 66 ms or less (median of 15 interleaved runs; the model of this layout:
  61.6 fastest, 64.3 median).
- Crypto `am3` 3.0 ns or less per inner iteration (`model/kernels.js`).
- Differential and JIT tests pass, with the old slot lowering deleted.

Missing Richards by more than 20% (above 79 ms) stops the plan, as the plan says.

## 1. Where the code is today

Facts the design rests on, read on the JIT branch.

- `jit/src/x64_backend.silk` (4,278 lines) has two modes in one `Emitter`: the compiled-entry
  ABI (`lower`, `lowerIn(on = false)`) and frame mode (`lowerOnFrame`, `lowerIn(on = true)`).
  The optimizer (`--jit-opt`) uses only frame mode, through `x64_lower.lowerOnFrame` from
  `jit_runtime.compileOptimized`. The compiled-entry tier (`--jit`, `--jit-calls`, OSR entries
  through `lowerOsr`) is never used once `--jit-baseline` is on (`jit_runtime.silk`:
  `if jit.options.baseline { compileBaseline ... return }`).
- Every SSA value has a 16-byte slot at `rsp + 16 * v` (`slotOf`). `x64_regalloc.silk` is a
  linear scan over hull intervals, but in frame mode its pool is rbx, r14, r15 (`framePool`), it
  only takes `i32`, `bool` and `f64` values, and anything live across a call or a helper stays in
  its slot. A `value` (16-byte ValueBits) always lives in its slot. Edges are parallel moves
  between places, mostly memory to memory.
- Counts are real: the translator emits the interpreter's counts literally (`retain`, `release`),
  `ssa_ownership.optimize` removes the pairs it can prove, `ssa_opt_borrow` and
  `ssa_ownership.borrowFields` make reads borrow where nothing between could free the source, a
  store crossed by a field borrow is "conservative" (`put.field` k = 0: it exits before taking a
  last count), and the backend has `presets`, `movedInto`, `stored` copies and `fresh` RAX/R9
  values to shave what remains.
- Exits are table driven (`jit_exit_state.silk` format, `x64_exits.silk` records and stubs,
  `x64_frame_exit.jitFrameExit` writes the baseline frame's cells). Entry kinds already include
  integer, bool and double registers; values are only ever read from frame slots.
- The engine frees an Object, FunctionBytecode or Module cell only through the zero queue:
  `js_gc.releaseLast` -> `enqueueZero`, which in phase None drains at once (`drainZeroFrom`), and
  `releaseDeferred` -> `queueIfDead` -> `queueZero`, which never drains. Strings, symbols, ropes
  and BigInts are freed at once when their count reaches zero (`js_string_types.releaseString`,
  `HeapCell.destroyShort<BigInt>`), from paths that have no runtime pointer (`Value` drops).
- The cycle collector (`js_gc.collectCells`) drains the zero queue first and then
  `require(zeroQueueEmpty(runtime))`. It counts only heap-internal edges, so anything referenced
  only from an uncounted frame would look like garbage to it.

The op mix of the two gate kernels, from `--jit-dump` of the release JIT shell (static counts in
the optimized SSA):

- Richards: `inline.frame` 1214, `retain` 645, `get.field` 530, `release` 457, `jump` 249,
  `put.field` 223, `unbox.i32` 187, `branch` 174, `check.tag` 126, `get.var` 123, `tag.is` 110,
  `check.callee` 102, `call.arg` 82, `box.i32` 72, `const.i32` 41, `call` 32, `add.i32` 30,
  `imm` 29, `arg` 29, `or.i32` 26, `poll` 23, `get.elem` 21, `cmp.i32` 39, `return` 15,
  `equals` 14, `this` 12, `is.callee` 12, `check.shape` 12, `and.i32` 12, `sar.i32` 6,
  `put.elem` 4, `sub.i32` 3, `xor.i32` 3, `atom.value` 3, `not.bool` 2, `box.bool` 1.
- `am3` (Crypto, function index 2): `arg`, `this`, `imm`, `check.tag`, `get.field` (hoisted out
  of the loop), `get.elem`, `put.elem`, `unbox.i32`, `box.i32`, `const.i32`, `and`, `sar`,
  `shl`, `add`, `sub`, `mul` (with overflow guards), `cmp.i32 ge`, `branch`, `jump`, `poll`,
  `return`, plus `retain`/`release`. Its loop carries `i`, `j` and `c` as `value` parameters
  (an argument on entry, `box.i32` on the back edge, `unbox.i32` at the top of every turn) and
  the locals `l`, `h`, `m` as `value` parameters that only exits read.

## 2. What changes, in one picture

```
today:      translate -> ownership -> borrow -> hoist -> unboxed -> verify -> x64_backend (slots)
step 1:     translate -> uncount -> simplify -> hoist -> repr -> verify(uncounted) -> x64_opt
                                                                       |
                                     x64_ra (linear scan) -- x64_moves (parallel moves)
                                     x64_safepoints (link, maps, pins) -- x64_exits (registers)
engine:     zero queue in held mode: reconcile = scan maps, hold, drain, unhold
```

During the transition a function takes the new pipeline when the new backend covers every
instruction of its translated SSA, and the old pipeline otherwise (section 8). At the end of
the step the old pipeline is deleted and the translator emits the uncounted form directly
(section 11).

## 3. The uncounted model

### 3.1 What optimized code counts

Optimized code holds every value it uses without a count. It changes a count only at these
points, and nowhere else:

| Where | What | Why |
| --- | --- | --- |
| Heap store (`put.field`, `put.elem`, `put.var`, `put.scope`, in-place adds) | +1 on the stored value if it is a heap reference; -1 on the displaced value | Heap stores stay counted in step 1 (step 2 coalesces them) |
| `return v` | +1 on `v` if heap | The caller receives an owned value |
| Adopting an owned result (a call, a step, a helper that answers an owned value, `new`) | -1 | The frame does not own what it holds |
| Every safepoint: each live `value`-represented (tagged) value that may be heap | +1 before the call, -1 after it | Strings, symbols, ropes and BigInts are freed at once by engine code that has no runtime; see 3.4 |
| Exits and steps (in `jitFrameExit`, C code) | +1 for every heap value written into a baseline cell | The cells own their values, as the interpreter's do |

Every -1 that optimized code does is `dec dword [cell]; jz out_of_line`, with the out-of-line
path calling `jitDisplaced(runtime, tag, payload)` (3.3). Optimized code never frees anything
and never drains.

### 3.2 Invariants

- **H1.** Between two safepoints only the frame's own code runs, and it frees nothing: every
  count it drops to zero goes to `jitDisplaced`, which queues or defers and never destroys.
- **H2.** Every call from optimized code to anything outside the function's own code (a baseline
  stub, a service, a helper, the poll service, a step) is a safepoint: it links the frame
  (3.5) and has a stack map. `jitDisplaced` and the exit helper `jitFrameExit` are the only
  exceptions, and neither drains, collects, runs JavaScript or frees a cell of an Object,
  FunctionBytecode or Module.
- **H3.** At a safepoint, every live value of representation `ref` is in its home slot, and the
  map names that slot; every outgoing call cell the callee may borrow is named too; every live
  tagged value that may be heap has a pin (+1) for the duration of the call.
- **H4.** A cell of an Object, FunctionBytecode or Module is destroyed only by a drain of the
  zero queue or by the cycle collector, and both start with a reconcile that holds (+1) every
  cell the linked frames' maps name, and keep the hold until they are done.
- **H5.** A `ref` is always an Object (tag -1). A string, symbol, rope or BigInt is only ever
  held as a tagged `value`, so H3's pin protects it.
- **H6.** `CompiledTable.safepoints` is 0 exactly when no optimized frame is suspended at a
  safepoint; when the engine runs while it is 0, no optimized frame is on the native stack.

Why no cell a frame holds is freed: an Object-family cell can only die in a drain or a
collection (H4), those happen only inside engine code, so every optimized frame on the stack is
linked (H2, H6) and its maps hold the cell (H3, H4). A string-family cell dies at once when its
count reaches zero; a frame holds one only as a tagged value (H5); between safepoints nothing
but the frame runs and it drops no count to a free (H1); across a safepoint it is pinned (H3).

### 3.3 `jitDisplaced`: a count optimized code dropped reached zero

Engine function `js_gc.displaced(runtime, value)`, exported to compiled code through a
BaselineEnv helper (`baseline_env.DISPLACED`, C ABI `(runtime, tag word, payload)`):

- Object, FunctionBytecode, Module: the cell may still be held by a frame, so it goes on the
  zero queue without a drain: `if markOf(cell) == 0 { queueZero(runtime, cell, true) }`. A cell
  already marked is already queued.
- String, Symbol, Rope, BigInt: the count goes back to 1 and the value is appended to
  `RuntimeState.deferredReleases` (a native `List<ValueBits>`, each entry owning one count).
  When the list passes 4,096 entries, `displaced` sets the realm's interrupt counter to 0 so the
  next poll takes its slow path, where the engine's poll service reconciles (3.6).

It never drains, never destroys and allocates only native memory, so it needs no map (H2).

### 3.4 Why tagged values are pinned and refs are scanned

The plan asks for counts that optimized code does not update, with a drain that scans optimized
frames. That works for every cell the engine frees through the zero queue. It cannot work for
strings, symbols, ropes and BigInts, which the engine frees at once from places with no runtime
(`Value.drop` -> `releaseDeferred` -> `Strings.release`): no scan runs there. A string the frame
holds therefore needs a count whenever engine code runs, which is exactly at safepoints. So:

- `ref` values (proven Objects) are never counted. The scan protects them.
- tagged `value`s that may be heap get +1 at each safepoint they are live across and -1 after
  (through `jitDisplaced` if that reaches zero). In the gate kernels no tagged value is live
  across a safepoint in a hot path: Richards' scheduler loop has no real call left after
  inlining and only polls (whose slow path is the safepoint), `am3` has none.

Representation selection narrows as many values as it can to `ref`, `optref`, `i32`, `f64` and `bool`
(section 5), which is what makes the pins rare. `optref` (nullable object pointer: 1 GPR, `0` = JS
`null`, nonzero = Object cell, strictly `Object | Null`, never `Undefined`, uncounted) is included
in Step 1 so nullable object fields (such as Richards' `link`, `queue`, `v1`, `v2`, `currentTcb`)
stay in a single register without safepoint pins.

### 3.5 Safepoints and stack maps

Per `00-runtime-abi-contract.md`, each optimized frame places its two-word safepoint block
(`site`/`map`, `prev`) **inside `BaselineFrame`** (shared with Step 4's `js_baseline.build`, not
in the spill area). The chain head is `CompiledTable.safepoints` in the engine's `RuntimeState`,
reached from r13 (the runtime header) at `BaselineLayout.safepoints`.

The call sequence at a safepoint (`x64_safepoints.call`), r11 being the backend's scratch
register:

```
  ; live refs and tagged values are in their home slots (hard safepoint: stored at definition;
  ; soft safepoint: stored here by the slow path); tagged pins done (H3)
  lea  r11, [rip + map_k]
  mov  [rbp + BLOCK], r11
  mov  r11, [r13 + SAFEPOINTS]
  mov  [rbp + BLOCK + 8], r11
  lea  r11, [rbp + BLOCK]
  mov  [r13 + SAFEPOINTS], r11
  call target                       ; stub, service or helper
  mov  r11, [rbp + BLOCK + 8]
  mov  [r13 + SAFEPOINTS], r11      ; unlinked before any status test, on every way back
  ; unpins, then adoption of an owned result (3.1)
```

Eight instructions per call, nothing on paths without a call. Errors come back as status codes
(no unwinding through machine frames), so unlinking right after the call covers throws too.

Map record, emitted among the code bytes after the exit tables (RIP-relative, no absolute
address, so code stays relocatable for ahead-of-time use): one u32 entry count, then one u32
per entry, `kind << 30 | (offset & 0x3fffffff)` with a signed 30-bit offset from the safepoint
block. Kinds:

| Kind | At the offset | The scan holds |
| --- | --- | --- |
| `MAP_REF` (1) | an 8-byte non-null object pointer | the cell |
| `MAP_VALUE` (2) | a 16-byte ValueBits (a tagged home slot, an outgoing call cell) | the cell when the tag is Object, FunctionBytecode or Module |
| `MAP_OPTREF` (3) | an 8-byte nullable object pointer (`0` = null, nonzero = Object) | the cell when nonzero |

Equal map records are stored once (hash the words, as `x64_exits.Tables` does for chunks).

The scan is the jit's `export "C" fn jitHeld(runtime: *mut HeapHeader)`
(`jit/src/x64_safepoints.silk`), whose address the jit gives the engine at setup
(`CompiledTable.heldScan`). It walks the chain from `CompiledTable.safepoints` through `prev`,
reads each block's map and calls `js_gc.holdCell(runtime, cell)` for each held cell. It reads
data only; it allocates nothing on the JS heap. The engine never imports the jit: it only calls
the function pointer it was given.

Hard and soft safepoints:

- **Hard**: a call on the main path (`call`, construct, steps, helper calls made on the main
  path such as `get.var` through a helper). Every register is clobbered (baseline stubs keep
  only rbx, and treating rbx as clobbered keeps the rule simple). A value live across a hard
  safepoint has a home slot written once at its definition (values never change, so one store
  is enough), and its interval is split at the call (section 6.4).
- **Soft**: a call on an out-of-line slow path (the poll's engine call, a helper slow path of a
  field or element site). Registers keep their assignment: the slow path stores each live
  register that holds a `ref` or tagged value to its home slot, pins live tagged values, saves
  the caller-saved registers that hold live values, makes the linked call, unpins, and restores.
  The main path pays nothing.

### 3.6 The engine side (`engine/src/js_gc.silk`, `js_core_types.silk`)

New state:

- `CompiledTable.safepoints: usize` (0: none) and `CompiledTable.heldScan: ?*const u8` (the
  embedder's `jitHeld`, null without one).
- `RuntimeState.zeroStackRoom: u16`, default `ZERO_STACK`; `RuntimeState.heldCells:
  List<*mut HeapHeader>` (cells held by the running reconcile); `RuntimeState.deferredReleases:
  List<ValueBits>`.
- `BaselineLayout.safepoints`: the offset of `CompiledTable.safepoints` from the runtime header,
  for r13-relative code.

Held mode. `js_gc.enterHeldMode(runtime, scan)` sets `heldScan` and `zeroStackRoom = 0`. The jit
calls it at runtime setup when the optimizer is on. The interpreter alone never enters held
mode, and that is what keeps its instruction count unchanged: the only edit on its path is
that `enqueueZero`'s room test compares `zeroStackCount` with the field `zeroStackRoom` instead
of the constant `ZERO_STACK` (one `cmp reg, mem` for one `cmp reg, imm`; check it in the
generated code and in cachegrind).

`enqueueZero` in phase None (only the branch for "no room" changes, and in held mode every death
takes it):

```
if !room {
  if markOf(node) != 0 { return }          // already queued: a revived cell that died again
  queueZero(runtime, node, markPending)
  if table.safepoints != 0 && zeroStackCount < ZERO_STACK { return }   // batch while frames are suspended
  reconcile(hooks, runtime)                // drains; scans first when frames are suspended
  return
}
```

`reconcile(hooks, runtime)` (new, phase None):

1. If `table.safepoints != 0` and `heldScan` is set, call it. Each `holdCell(runtime, cell)` adds
   one to the cell's count and appends it to `heldCells`.
2. Set phase Decrement, release every entry of `deferredReleases` (`release(hooks, runtime, v)`:
   deaths of Object-family cells only queue in this phase; strings free at once, which is safe
   because every string a frame still holds is pinned, H3), clear the list, set phase None.
3. `drainZero(hooks, runtime)`.
4. For each cell in `heldCells`: subtract one; if the count is now 0, `queueZero(runtime, cell,
   true)` (it is dead but held: it waits on the queue, marked, for a later reconcile). Clear
   `heldCells`.

`drainZeroFrom`: keeps `require(count(value) == 0)` when `!heldMode` (preserving the engine's
double-queue detector for interpreter/baseline runs); only in held mode does it allow
`if count(value) != 0 { mark(value, 0); continue }` for revived cells. `reconcile` asserts
`phase == None` and a debug `reconciling == false` flag on entry so nested drains cannot clobber
`heldCells`. Every Object-family `referenceCount == 1` uniqueness mutation fast path (`takeParked`,
`ownClosure`, `js_gc` reuse, etc., audited in Inc 1) checks `table.safepoints == 0` unless proven
unreachable from uncounted compiled-frame values (shapes are audited and exempted if frames never
hold Shape cells uncounted).

`drainPending`: calls `reconcile` instead of `drainZero` (the job boundary has no suspended frame,
so this only releases `deferredReleases` and drains).

`collectCells` (the cycle collector): replaces its first `drainPending` with "hold, release
deferred, drain" (steps 1 to 3 of reconcile) and runs step 4 after the collection is done, so
every held cell is counted from outside for the whole collection (trial deletion keeps it, and
`sweepWeak` keeps it too). The `require(zeroQueueEmpty)` stays true: held cells with count 0
are not queued during the collection because the hold made them 1.

The engine poll service (`SERVICE_POLL`) calls `reconcile` when `deferredReleases` is longer than
4,096 entries (3.3).

Audit, part of increment 1: every call of `destroyObject`, `HeapCell.destroy*`, `destroyGc` and
`parkClosure` on an Object, FunctionBytecode or Module cell must be reached only from
`drainZeroFrom`/`drainDeferred` or from the collector. Grep for each and list the result in the
commit message. Anything else (a fast free of a temporary that skips the queue) must go
through the queue in held mode.

Temporaries. In step 1 optimized code allocates nothing itself: `new`, literals, array pushes
and concatenations come back from the engine owned (count 1) and are adopted (-1). A temporary
nobody else references drops to 0 there, goes on the zero queue through `jitDisplaced`, stays
held by the scan while the frame's maps name it, and is freed by the first reconcile after its
last use. Step 3 adds allocation in optimized code; the rule it builds on: a cell allocated by
optimized code starts at count 0 with mark 0 ("fresh", never queued); at the last use of the
value on each path the code frees it when `count == 0 && mark == 0`; a fresh cell stored into the
heap is an ordinary cell from then on; a cell with mark 1 belongs to the queue and is never freed
by compiled code. The maps name fresh cells like any `ref`, so the collector holds them.

What held mode costs the JIT configurations: one mark test per death and, while frames are
suspended, deaths batched up to 256 before a reconcile (whose scan walks only the linked frames'
map entries). Dead cells can wait up to that long, and a `WeakRef` target may stay reachable a
little longer than in the interpreter; both are allowed by the language.

### 3.7 Code dependencies (increment CD; F1 here, F2 after it)

Added 1 December 2026 with increment CD. The guard study's F1 and F2 take a fact about the heap
for granted instead of testing it where it is used: a global binding keeps its value (F1), a
watched prototype keeps its slots (F2). Code that does so has a dependency, and the runtime
must stop it from relying on the fact the moment the fact ends.

**What a dependency is.** A cell the code took a fact from (a binding's VarRef cell for F1, a
watched prototype for F2) and the code's validity byte. Each optimized code with a dependency
gets one byte of its own in `BaselineEnv.invalidated` (`DEPENDENT_CODES`, 4,096, per runtime,
never reused, since a frame of invalidated code may still be running; a compile that finds none
left takes no dependency). 0 means valid. The code reaches the byte at `[r12 + disp32]`, the
displacement relocated through the link table (`LINK_DEPENDENCY`, a `Value32`), so Step 6 can
place the same bytes at a byte of the loading runtime. Each binding is named too, by
`LINK_BINDING` (a: the inline target, b: the variable, c: the constant; the value is the cell),
which no relocation reads: it is the list Step 6 registers again on load, after checking that
the binding still holds the constant (or refuses the cached code). F2 adds its holders the same
way. The slot backend names the byte by a positional symbol, as it names everything.

**Registration.** At compile time, inside `compileOptimized` (a call, where no compiled code
holds a fact about the cell yet): `jit_runtime` offers the translator each owned cell of an
exact inline target (the cells get.var already reads by address, `VAR_OWNED`) that holds an Int
and can be watched; `ssa_consts` folds the reads it can and lists them in
`Function.dependencies`; after lowering, `jit_runtime` sets each cell's watch
(`js_compiled_inline.watchBinding`) and records (cell, byte, function) in its dependency table.
Only global bindings are read by get.var, and only owned cells (cells of a closure the runtime
keeps alive, `keepClosure`) are offered, so a watched cell lives until the runtime goes. The
function whose code took the dependency is kept the same way (`js_compiled_inline.keep`, before
the code is placed; no room left refuses the compile, as for inline targets): its entry in the
table outlives the function's last closure when the function was made by `new Function` or
`eval`, and the invalidation reads its bytecode cell (added by the CD verification, which found
the entry naming a freed cell).

**What invalidates it.** The engine marks a watched binding in its `VarRef.flags`
(`VARREF_WATCHED`; any number of codes may depend on one watch). A write of a global binding's
value goes through `js_var_refs.store`, which ends the watch first (`VARREF_WATCHED` off;
`VARREF_WAS_WATCHED` stays: a binding is watched once in its life, so code that keeps writing it
is not compiled against it again) and calls the embedder's `CompiledTable.watchEnded(runtime,
cell)`. The fast write paths (the interpreter's `put_var`,
baseline and optimized code's `put_var` helpers) test the flags they already test for a const
binding (`VARREF_CONST | VARREF_WATCHED` in one byte test) and decline a watched binding to the
interpreter's slow path, which stores through `store`: the interpreter pays nothing. F2 calls the
same hook where a holder's watch ends (`shapes.noteShapeChange`). The jit's `jitWatchEnded` sets
the byte of every code that depends on the cell, gives a function whose current code it is back
to its baseline code (`relink`, as the exit-burst rule does) and drops the entries.

**How running code stops relying on it.** The memo's "lazy deopt at the next entry or poll" is
not enough: a call made between two polls can write the binding, and the caller's code after the
call would use the stale constant. Three rules:

1. *Entry.* Code with a dependency tests its byte before its prologue, on the call entry and the
   construct entry: `cmp byte [r12 + disp32], 0; jne <baseline entry>` (two instructions per
   entry; the baseline code takes the call with every register as it came). An entry that
   reaches unlinked code (a stale pointer to it) is safe too.
2. *After anything that can run JavaScript.* A call, and an instruction of the function's own
   code that the slot backend may have the interpreter step (`ssa_calls.steppable`: a field read
   that left compiled code before, a field store; the backend's step list uses the same
   predicate). A `put.var` cannot end a watch: its helper declines a watched binding and the
   code leaves first. `ssa_consts` places a guard, `check.deps`, after
   each: at the first instruction with an exit that follows it in its block (the guard takes a
   copy of that exit: failing just before the instruction is what the instruction failing there
   means). When its block has none, the untested state flows on (a forward dataflow over the
   blocks, a join untested when any path into it is), and the guard goes before the first
   instruction with an exit, or folded read, after it. Either way, no folded constant is used
   between such an instruction and a passing test. Polls, the helpers and the other
   instructions run no JavaScript, so between them the fact cannot end. This is the plan's
   validity test on the return of every hard safepoint, as an SSA guard both backends lower the
   same way (two instructions), and it needs nothing from the call templates of 5b: their calls
   are already in the rule. A call on a cold path puts its test on that path, except when its
   block ends before any instruction with an exit: then the test lands at the join, where the
   hot paths pass it too (Richards: 0.62 tests an iteration, `step1/results/cd`). A test on the call's
   own return path, which 5b's call template can give with an exit after the call, removes
   that case.
3. *A failing test exits* through the copied exit (`HOW_DEOPT`): the baseline code runs the
   instruction again and reads the binding as it is.

**Watched prototypes (F2, added with increment F2).** A known method read (`TARGET_KNOWN`)
takes the target's closure by the receiver's shape while every prototype it reads through is
watched (`js_compiled_inline.knownMethod`). The slot backend tests each watch at each read
(`movabs; test [holder + roles], watched; je`). The register backend tests none: each such
prototype is a dependency of the code, named where the read is lowered (`LINK_HOLDER`: a, the
inline target; b, the object's number among its watched objects; the value is the object,
which no relocation reads). After placing the code, `jit_runtime` checks that each one is
still watched (nothing ran since the compile watched them; a compile that finds one not
watched is refused) and records (object, byte, function) in the same dependency table. A
watch ends where the engine clears the bit, `ObjectData.unwatch` (every change to a slot of the
object, to its shape's records or to its prototype goes through it), which now calls
`watchEnded` with the object's cell (`HeapCell.ofPayload`; `fieldLayout` checks that offset at
setup) and the runtime its shape names. A watched prototype is kept alive until its runtime
goes, and `destroyRuntime` drops the hook before anything dies, so the hook never sees a freed
object or a gone embedder. The interpreter pays a branch it already had: the call sits on the
path where the watched bit was set. Running code stops relying on the watches by the rules
above: `ssa_consts.watches` runs after `covers` chose the register backend and marks every
cached read at a (frame, pc) that a callee test of that frame names as the site of a known
target (`Function.watches`); `placements` treats each as it treats a folded read (a
`check.deps` after anything that can end a watch, before the read, with a copy of the read's
exit). What can end a watch is a call, a step, or a store: a `put.field` of an inlined body
steps nothing, but its helper writes into or adds to whatever object it is given, a watched
prototype among them. `watches` runs after `fold`, and a `check.deps` already there counts as
a test: the two passes never place two tests where one reads the same byte. The register
backend then judges every `check.deps` again with its stores' forms known
(`ssa_consts.tests`): a `put.field` by a key or by the shapes its site recorded leaves on a
miss and calls nothing, and cannot reach a watched prototype, since watching gives the
prototype a shape of its own with a new version that no key or recorded shape names
(`watchHolder`); only a store that takes the helper (`WRITE_GENERAL`) ends a watch there.
A `check.deps` with no call, step or such store since the last test on every path to it
lowers to nothing. `ssa_verify` takes a `check.deps` in code with binding dependencies or
`Function.watches`. The code then has a validity byte and its entry tests it. A known method needs a validity byte: a
compile made when none is left marks no target known (`candidates`), for either backend.

`check.deps` is never hoisted or merged with another (it reads no operand, and neither
`ssa_opt_hoist` nor the common-values merge takes an instruction without a result); folded
constants are `const.i32` boxed, which the existing folds turn into the operands of what read them
(`unbox.i32` and the second tag test of `equals` go, F1's 15.5 per iteration).

## 4. SSA changes (`jit/src/ssa.silk`)

Types: `Type { I32, Bool, Value, F64, Ref, OptRef }`. `Ref` prints as `ref`: a proven non-null
Object pointer, one word, never counted. `OptRef` prints as `optref`: a nullable Object pointer
(one word, `0` = JS `null`, nonzero = Object cell, strictly `Object | Null`, never `Undefined`,
never counted). Operations for `OptRef`: `to.optref v` (`tag == OBJECT ? payload : tag == NULL ? 0 : exit`),
`nonnull.ref x` (`test x, x; jz exit`, produces `Ref`), `is.null x` (`test x, x; setz`, fused into
branches), and `box.optref x` (materialized only at tagged uses/exits).

Ownership: `Own { Unboxed, Imm, Held }` at the end of the step. During the transition `Owned`,
`Borrowed` and `RootKind` stay for the old pipeline, and the new pipeline uses only `Unboxed`,
`Imm` and `Held` (the verifier checks it, section 5.6).

Slot modes: `SlotMode { Int, Bool, F64, Ref, OptRef, Imm, Value }` at the end. `Ref`: the exit writes
`ValueBits.Object` with +1. `OptRef`: `ENTRY_OPTREF_REGISTER` / `ENTRY_OPTREF_FRAME` writes
`ValueBits.Null` if 0, else `ValueBits.Object` with +1. `Value`: the exit writes the bits with +1
when heap (an `Imm` value's +1 is no code). During the transition `Move` and `Dup` stay for the old
pipeline.

New operations:

| Op | Text | Meaning |
| --- | --- | --- |
| `ToRef` | `vN: ref = to.ref a exit e` | Guard: exits unless `a`'s tag is Object. The result is the pointer |
| `BoxRef` | `vN: value = box.ref r` | The ValueBits of an Object `r`; no count, no code where a consumer takes the parts |
| `CheckArray` | `check.array r exit e` | Guard: `r` is a fast Array (class and fast flag). No result; `get.elem`, `put.elem` and `get.length` of `r` that it dominates carry `ELEM_ARRAY` in `k` and test neither |

Operations that take an object take a `ref` operand in the new pipeline: `get.field`,
`put.field` (object), `get.elem`, `put.elem`, `get.length` of an Array, `check.shape`,
`check.callee`, `is.callee`, `inline.frame`, and the receiver of `call` when it is known to be
an object. `check.shape r, k` keeps its meaning; its result-less form stays, and shape facts stay
in `ssa_shapes` (an explicit shape-pointer guard op is step 2's).

`Exit.drops` (owned values of an inlined body) is always 0 in the new pipeline and is deleted
at the end.

## 5. Passes before the backend

### 5.1 `ssa_uncount` (`jit/src/ssa_uncount.silk`, transition only)

Input: the translator's counted form. Output: the uncounted form.

- `retain a` -> its uses use `a`; the instruction is removed.
- `release a` -> removed.
- Every `value` that is not `Imm` becomes `Held`; `RootKind` and roots are cleared.
- Exit slots: `Move` and `Dup` -> `Value`; `Exit.drops` slots are removed (the frame owns nothing,
  so an inlined body leaves nothing to release).
- `put.field` k (conservative store flag) -> 1 everywhere: a displaced value never needs an exit,
  it goes to `jitDisplaced`.

Then `ssa_simplify` runs (5.2). The pass is deleted in increment 7, when the translator stops
emitting counts (section 11).

### 5.2 `ssa_simplify` (what remains of `ssa_ownership.silk`)

`ssa_ownership.silk` splits. What is not about counts moves to `jit/src/ssa_simplify.silk`
unchanged: the folds (`unbox.i32 (box.i32 x)`, one `arg n` per argument), trivial parameters,
exit slots of boxes becoming `int`/`bool` slots, dead pure code, parameter unboxing (webs
included), common values (dominating repeats, guards included). What is about counts (argument
webs, `borrowFields`, `fixSlots`, retain/release pair rules, the borrow windows) is deleted with
the old pipeline. `ssa_opt_borrow.silk` is deleted whole: every read is a borrow now.

### 5.3 Hoisting (`jit/src/ssa_opt_hoist.silk`, extended)

The rule "only loads whose result is a borrow" goes: every read is uncounted. Added candidates:
`to.ref` of an invariant operand (a guard, so only from a block that dominates every latch) and
`check.array` of an invariant `ref` in a loop with no call, no step, no `put.field`, no
`put.var`/`put.scope` of unknown targets and no helper that can run JavaScript (a store over an
existing element, which is all `put.elem` does, keeps an Array fast). The new exits on the entry
edge use the existing front-block mechanism (`edgeExit` state at the loop header).

### 5.4 Representation selection (`jit/src/ssa_repr.silk`, new)

Runs after hoisting, on the uncounted form. Linear in instructions plus edges except where
noted.

1. **Narrowing to `ref`.** `check.tag v, -1` becomes `r = to.ref v` with the same exit. Every use
   of `v` dominated by it that accepts a `ref` (the list in section 4) is rewritten to `r`; a
   use that needs a `value` (a store's value operand, a call argument, `equals`, an edge to a
   `value` parameter, `return`) gets `box.ref r` (free in the backend) when that lets `v` die
   earlier, else keeps `v`. Exit slots of `v` after `r` name `r` with mode `Ref` (as built in
   increment 4, exit slots of `v` after `x = unbox.i32 v` or `unbox.bool v` likewise name `x`,
   so the boxed value dies at its unbox). An op that needs a `ref` and has no dominating
   `to.ref` gets one inserted in front of it, with the op's own exit (an object site's exit is
   the state before its instruction, which is also the right state for the tag test). `check.shape`, `check.callee` and the arms of `is.callee` imply an
   object: their operand becomes a `ref` the same way.
2. **Edge unboxing.** A block parameter `p: value` whose uses are all `unbox.i32 p` (or
   `unbox.f64`, `unbox.bool`, `to.ref`), exit slots and edge arguments to parameters of the same
   kind, becomes `p: i32` (`f64`, `bool`, `ref`). As built in increment 2 the rule is wider:
   every unboxing use of the parameters an edge joins must agree on one kind, and any other use
   (a call argument, a store, a comparison) gets a box of the new parameter. A loop variable
   that is also passed to a call keeps its `i32` parameter; an argument of another kind exits
   at the loop header, a speculation like any other (the next compilation lists the header's
   pc and places no guard there). On each incoming edge: an argument
   `box.i32 x` passes `x`; an argument of another kind gets the guard on the edge, in a new block
   with an exit at the target's entry state (the interpreter state at the target pc, mapped
   through the edge's arguments; the same construction as the hoist pass's front block). The
   uses of `p` become uses of the new parameter; the old guards are now on an `i32` and fold.
   In `am3` this makes `i`, `j` and `c` `i32` loop parameters, guarded once on the entry edge.
3. **Dead locals at guard exits.** Using the bytecode liveness of the parked patch
   (`docs/jit/patches/dead-locals.patch` on the JIT branch: `Liveness`, `livenessOf`,
   `localEffect`; untracked above 64 locals and in code with try regions, finally blocks or
   local references), an exit whose resume path is baseline code at a guard (`HOW_DEOPT`,
   `HOW_DECLINED`) names `imm undefined` for a local not live at its pc. Exits that can hand the
   frame to the interpreter (poll exits, call throw exits) keep every local. Parameters that
   then have no reader go (dead parameter elimination in `ssa_simplify`). In `am3` this removes
   the `l`, `h`, `m` parameters. The only visible difference is that a debugger attached later
   may show `undefined` for a local that is dead.
4. **Array checks.** A `get.elem`, `put.elem` or `get.length` whose site's element kind
   (`Function.elementKinds`) is a fast Array gets `check.array r` in front of it unless one
   dominates; the access gets `ELEM_ARRAY` (as built in increment 2, without feedback: see the
   decisions below). `check.array` tests the object, not its operand: anything that can run
   JavaScript, and a binding store, can turn a fast Array into a slow one
   (`js_array_storage.convertFastToSlow`), and an access through a stale check would read
   storage the Array no longer has. So common values (5.2) removes a repeated `check.array` of
   one `ref` only when the earlier one is in the same block with nothing between them that
   `ssa_simplify.changesArrays` (an operation outside `quiet`, a field read that steps, a
   `put.field`, a `put.var` or `put.scope`); `get.length` takes a `check.array` result under the
   same rule; hoisting (run again after this pass, one round) moves a check out of a loop that
   has none of those (5.3). Found by the verification of increment 2.
5. **Box placement.** `box.*` stays an instruction, but the backend gives it no code when the
   consumer takes the parts (5.5, "known tags").

6. **Narrowing to `optref`** (added in increment 2; the rule section 4 left open). A value is
   narrowed to `optref` when it belongs to a set of values connected through edges (reads and
   the block parameters they reach) in which:
   - every read is a `get.field` that does not step (`FIELD_STEPS` clear) or a plain `get.elem`
     (`k` 0), at a pc that is not among the sites earlier code deoptimized at;
   - every block parameter receives only members of the set, `imm null`, or a value on an edge
     into a loop header where a guard can be placed (the header's state is known, the same
     construction as 2);
   - every use of every member is a null test (`tag.is v, k` with the null bit in `k`;
     `equals v, n` or `equals n, v` with `n` an `imm null`, or with `n` an `imm undefined` when
     the equality is `==`), an object use (`check.tag v, -1` or the object operand of an
     operation of section 4), a value use (a store's value, a call's operand, `return`, another
     `equals`), an exit slot, or an edge argument to a member;
   - at least one use in the set is a null test.

   Each read gets `x = to.optref v` right after it, with the read's own exit: that exit resumes
   before the read, and a read that is not a step has no effect, so reading again in the
   interpreter is exact. Parameters become `optref`; `imm null` arguments become an `optref`
   `imm null` (no unit: the constant 0); other arguments get `to.optref` on the edge. Null tests
   become `is.null x`; `check.tag v, -1` becomes `nonnull.ref x` with its exit, and every other
   object use gets one in front of it with its own exit (common values keeps the dominating
   one); value uses get `box.optref x`; exit slots name `x` (`MAP_OPTREF`,
   `ENTRY_OPTREF_*`). In Richards this is the queue walks over `link` and the `currentTcb`,
   `v1` and `v2` fields. A member that turns out `undefined` exits at the read; the recompile
   then lists that pc among its sites and the read stays a `value`.

Decisions taken in increment 2, with their reasons:

- `check.array r` has a result: `a: ref = check.array r exit e`. `put.elem` keeps its index in
  `k`, so a `k` flag cannot mark all three accesses; an access whose object operand is a
  `check.array` result is `ELEM_ARRAY` (no class test, no flag), and dominance holds by SSA.
  Common values merges repeated checks of one `ref` as it merges any repeated guard.
- Part 4 has no element feedback to read: increment 0 deleted `FunctionInput.elementKinds`,
  which only the compiled-entry tier's recording fed. Every plain element access (`get.elem`
  k 0, `put.elem`) is checked through `check.array` unless the function's earlier code left at
  its pc; a miss deoptimizes there and the next compilation keeps that access general (the
  sites list), as for any other speculation. A check hoisted in front of a loop misses at the
  header, whose loop the next compilation then does not hoist from.
- `is.callee`, `inline.frame` and `get.length` take a `ref` when a `to.ref` (or `nonnull.ref`)
  of their operand dominates them, else the `value`: `is.callee` is the tag test of a call's arm
  and has no exit for a guard in front of it, `inline.frame` follows it, and `get.length` also
  reads strings. Every other operation of section 4 takes a `ref` only.
- The pass runs in two halves around the second hoist: `narrow` (parts 6, 1, 2, 4 and 3, in
  that order) before it, `finish` after it. `finish` gives exit slots, the three operations
  above and value uses the dominating `ref`; done before the hoist, exit slots inside a loop
  would name a `to.ref` result defined in the loop, and the hoist could not build the state
  at the header for the guards it moves.
- An exit the hoist (or edge unboxing) builds at a loop header in the uncounted form writes
  `undefined` for a local not live at the header (part 3): it is a guard exit, and the state
  the latch's poll names may hold a value for a dead local that the entry edge cannot give.
- The bytecode liveness of the parked patch, the header state through an edge and the edge
  split live in `jit/src/ssa_state.silk`, shared by the hoist and this pass. Liveness reads the
  translator's own decoding helpers (`ssa_translate.byteAt` and friends, made public, no other
  change to the translator) rather than a copy of them.

The pass reports the counts of each representation in `--jit-dump` (`jit: repr i32 n f64 n bool
n ref n optref n value n`), which is the quickest check that narrowing happened. Increment 2
provides the line (`ssa_repr.report`); increment 3 prints it when `x64_lower` takes the new
pipeline, which is where a function first reaches it outside the tests.

### 5.5 What the backend gets

A compacted, verified function where every value has one of five representations, guards
are explicit, no count instruction exists, every exit slot names the narrowest value that holds
its content, and `ssa_shapes.analyze` has been run on it (facts and keys for field sites, as
today).

### 5.6 Verifier (`jit/src/ssa_verify.silk`)

For the uncounted form (selected by `Function.uncounted: bool`, set by `ssa_uncount` and, at the
end, by the translator; the flag goes when the counted form goes):

- no `retain` or `release`; every value is `Unboxed` (`i32`, `bool`, `f64`, `ref`), `Imm` or
  `Held` (`value`);
- operand representations match each op (`ref` where section 4 says so, `value` elsewhere);
- exit slot modes match representations (`Int`-`i32`, `Bool`-`bool`, `F64`-`f64`, `Ref`-`ref`,
  `Imm`/`Value`-`value`); no `Move` or `Dup`; `drops == 0`;
- structure, dominance and edge rules as today.

The ownership rules (consumed exactly once, predecessors agree, borrow roots) apply only to the
counted form and are deleted with it.

### 5.7 The `am3` analyses (increment 4x)

Added 2 December 2026 with increment 4x. Increment 4 left `am3` at 113.7 instructions per inner
iteration (114.7 after its verification's fix) against the gate's 48.0 and clang's 38.4. Of what
is left, the plan names five analyses. Each runs on the uncounted form after `ssa_repr.finish`
(the values are `i32` and `ref` by then) and before the backend, and each says why it is sound.

**Element load reuse (`ssa_elements`).** A `get.elem a, i` of a fast Array (`ELEM_ARRAY`)
whose block holds an earlier `get.elem a, i` of the same two values, with nothing between that
can change an element, is the earlier one's value: its uses take that value, and the read and
its exit go. What can change an element: a `put.elem` of any array (two arrays may be one), and
anything that can run the program's code or a helper that writes arrays (a call, an
instruction the slot backend may step, `ssa_calls.steppable`, every helper call). The test is a
whitelist: only instructions known to write no element may stand between (arithmetic,
compares, boxes and unboxes, constants, element and field reads, guards). In `am3`,
`this_array[i]` is read twice in a row (`l` and `h`).

**The store's old value (`ssa_elements`).** `put.elem a, v, i` loads the element it replaces
to drop its count. When the block read `a[i]` earlier, the read's value was proven an Int (an
`unbox.i32` of it that has passed), and nothing between can change an element, the replaced
value is that Int: it holds no count, so the store loads nothing and tests nothing about it.
The fact is a side table the backend reads (`Elements.oldInt`), as `ssa_shapes` hands its
facts over. In `am3`, `w_array[j]` is read as an Int and stored at the same index.

**Ranges (`ssa_range`).** An interval for every `i32` value of the function, from constants,
`and.i32` with a non-negative constant (`[0, mask]`), `sar.i32` and `shr` by a constant, `shl`
by a constant when the shifted interval fits, `add`, `sub` and `mul` when the exact result
interval fits; block parameters, unboxes and everything else are the whole range (no
widening, so no fixed point to reach). An `add.i32`, `sub.i32` or `mul.i32` whose exact
interval fits in 32 bits cannot overflow; a `mul.i32` neither of whose operand intervals
reaches below zero, or neither of which contains zero, cannot make -0. Such an instruction
needs no exit: the pass marks it (`I32_PROVEN` in `k`) and drops its exit, which also shortens
what the exit kept alive. The verifier accepts an `add`, `sub` or `mul` without an exit only
when marked so; the templates make no test for it.

**Truncation, not taken.** The plan also names truncation (a product whose every use ignores
-0 needs no -0 test). The products of `am3` that may be -0 (`xh * l`, `h * xl`, `xh * h`) have
only truncating uses in the SSA, but exits name them too, and the baseline code an exit resumes
in may use the value in a way the optimized code pruned (a path the code left at). An exit
would then hand baseline code +0 for a -0. Proving that safe needs the bytecode's own uses after
each exit, which no pass reads today; the -0 tests stay.

**Bounds and the elements pointer, not taken in this increment.** Hoisting the bounds test of
`this_array[i]` and `w_array[j]` needs the loop's induction variables tied to its trip count
(`i` and `j` step by one while `n` counts down to the exit) and the arrays' lengths proven
unchanged by the loop's stores; hoisting the elements pointer needs the same proof for the
elements' storage. Neither exists yet; what they would save is reported with the increment
(`step1/results/4x`).

### 5.8 Counted loops (`jit/src/ssa_counted.silk`, after 4x)

Added 2 December 2026. The bounds and the elements pointer of 5.7, and the overflow tests of
the induction steps, proved once in front of the loop. Runs on the uncounted form at the end of
the register backend's pipeline, after `ssa_thread` and before `ssa_slots`
(`--jit-no-counted` turns it off).

**The loops it takes.** One back edge, and one entry edge from a front block that ends in a
jump to the header. A guard in front of the loop takes a copy of the exit of the front block's
last instruction with an exit, when that instruction only tests or computes (a guard, an
unbox, `add`, `sub` or `mul`): a failing guard then leaves at that instruction's pc, and the
interpreter runs it again, which changes nothing. Nothing after it in the block has an exit,
and in the uncounted form what can run code or store has one. The hoist pass's front blocks
(5.3) are such blocks.

**Induction variables and the counter.** An induction variable is an `i32` header parameter
that the back edge passes `p + 1` or `p - 1`, from an `add.i32` or `sub.i32` of the loop in a
block that dominates the back edge's source: it runs once on every turn that goes on. The
counter is one whose stepped value q' a `cmp` compares with a value defined outside the loop,
in a block of the loop that dominates the back edge's source and branches into the loop on one
edge and out on the other. On turn k a variable of step s holds E + s * k. The loop goes on
after turn k only while q' >= L (step -1) or q' <= U (step +1), so the last turn is
K = E - L or U - E (`>=` and `<=` against the bound itself, `>` and `<` one less). Breaks only
end the loop sooner.

**What goes in front.** `guard K >= 0`. Then for each variable, E + s * K and E + s * (K + 1)
with exits: they prove that every step fits in 32 bits, so the step is marked `I32_PROVEN` and
loses its exit. For each element access of the loop (a plain `get.elem` or a `put.elem`) whose
index is a variable and whose array a `check.array` outside the loop made, `check.index` of E
and of E + s * K: every index the loop uses is below the count the Array has in front of it.

**The storage.** When nothing in the loop can change an Array's storage (no instruction
`ssa_simplify.changesArrays` names, and every `put.elem` of the loop is proved, so none
appends), the count and the storage hold on every turn. Each such access then takes the
`elements` of its Array, made in front of the loop, as its `slots` operand, and tests no index.
A store through it never takes the helper, so it has no soft safepoint. A read through it does
not need its Array, and neither does a store of a `box.i32`, `box.bool` or `box.f64`: the
allocator does not keep the Array alive for them (`x64_ra.readsArray`).

**New operations.** `guard a` (exits unless the bool a), `check.index a, b` (exits unless the
i32 b is below fast Array a's element count, compared unsigned) and `elements a` (the address
of a fast Array's element storage, of type `slots`). The verifier takes them in the uncounted
form only. It takes an `elements` operand only on a plain `get.elem` or a `put.elem` of the
same `check.array` result. As with `I32_PROVEN`, it cannot check the proof itself.

**Not taken.** The variables are not tied into one: `i`, `j` and `n` all appear in exits, so
removing two of them would need exits that compute a value. A loop whose test is on the
parameter rather than its stepped value (a `while` whose test comes first) is left alone.

### 5.9 Products whose sign of zero nothing reads (`jit/src/ssa_zero.silk`, after 4x)

A `mul.i32` exits when its product is -0 (a zero with a negative factor), since an i32 cannot
hold it. The pass runs after `ssa_counted` (`PASS_ZERO`; `--jit-no-zero` turns it off) and drops
that test where nothing that follows can tell -0 from +0.

**Taint.** A product without the test may be +0 where the interpreter would hold -0. The
taint follows the arithmetic: `a + b` is -0 only when both are, so a sum with an untainted i32
(an Int, never -0) is exact; `a - b` is tainted when `a` is; a product with a tainted factor is
tainted. Block parameters take the taint of their edges' arguments.

**Readers.** The bitwise operators and shifts, `cmp.i32`, `imul.i32` and an index (`get.elem`,
`check.index`, `put.elem`'s k) give the same for both zeros and end the taint. Any other use reads
the sign: a box, a conversion to a double, a call. So does an exit that names a tainted value as
a local, a parameter or a slot of an inlined frame, since the interpreter gives a debugger
those, and any slot of an exit that is not a guard's (a poll, a call's throw exit), which can
hand the frame to the interpreter where it stops. On the operand stack of a guard's exit, the
pass follows the bytecode from the exit's pc with an abstract stack (`reads`). Each operand is
tainted, an Int, or unknown, and the walk takes every path until no operand is tainted. The
arithmetic, the stack shuffles, the bitwise operators, comparisons, branches and an index carry or
end the taint. Any other opcode that pops a tainted operand reads it, as does a store to a local
or a parameter. Code with exception handlers or finally blocks is not walked.

**Result.** The products whose taint nothing reads keep only the overflow test
(`MUL_OVERFLOW_ONLY`). One that `ssa_range` proved cannot overflow but kept for -0
(`MUL_ZERO_ONLY`) loses its exit. When a taint is read, every product it came from keeps its test,
and the taint is worked out again until nothing changes.

**In am3.** `xh * h` goes into `c = (l >> 28) + (m >> 14) + xh * h`, a sum with an Int, so
its test goes. `xh * l` and `h * xl` make `m`, a local that the loop's poll and the guard exits
after it name, so theirs stay.

## 6. The register backend

New files:

| File | Holds |
| --- | --- |
| `jit/src/x64_frame.silk` | Extracted from `x64_backend.silk` in increment 3 and shared by both backends during the transition: `FramePlan`, the symbols (`SYMBOL_MOVED` and the rest), the inline prologue and construct entry (`enter`), `frameTails`, the return and leave tails, the poll's engine call, `ownFrame`/`frameInto` (CompiledFrames for helpers), inline frames |
| `jit/src/x64_ra.silk` | Liveness, intervals, constraints, linear scan, home slots, resolution. Replaces `x64_regalloc.silk` |
| `jit/src/x64_moves.silk` | Parallel move resolution over registers, register pairs, home slots and constants |
| `jit/src/x64_safepoints.silk` | The call protocol, pins, map records, `jitHeld` |
| `jit/src/x64_opt.silk` | `lowerOptimized(function, settings, plan, code, shapes) -> Lowering`: the per-op templates over places |

`x64_backend_float.silk` already works on `Place`s (`getF64`, `putF64`, `scalarWith`) and is
ported to the new `Place` with little change. `x64_exits.silk`, `jit_exit_state.silk` and
`x64_frame_exit.silk` gain the new entry kinds (6.7) and lose the old ones at the end.

### 6.1 Registers

- Pinned: rsp, rbp (the baseline frame), r12 (BaselineEnv), r13 (runtime header).
- Scratch, never allocated: r11 and xmm15. The move resolver breaks cycles and does memory to
  memory moves through them; templates use them for one-instruction temporaries.
- Allocatable: rax, rcx, rdx, rbx, rsi, rdi, r8, r9, r10, r14, r15 (11 GPRs) and xmm0 to xmm14
  (15).
- At a hard safepoint every allocatable register is clobbered. Stub calling conventions (which
  register carries what into `STUB_CALL_KEEP` and friends) are set up by the template right
  before the call, when no allocatable register holds a live value, exactly as `callOnFrame`
  does today.

### 6.2 Places and units

A value is allocated as one or two units:

| Representation | Units | Home slot |
| --- | --- | --- |
| `i32`, `bool` | one GPR unit (zero-extended) | 8 bytes |
| `ref` | one GPR unit (the pointer) | 8 bytes |
| `f64` | one XMM unit | 8 bytes |
| `value` with a tag known at compile time (`box.i32`, `box.bool`, `box.f64`, `box.ref`, `imm`) | the payload's unit, shared with the boxed operand (`box.*` emits nothing); `imm` has none | 16 bytes when it needs one |
| `value`, tag unknown | two GPR units: tag word, payload | 16 bytes, the ValueBits layout |

Constants (`const.i32`, `const.f64`, `imm`, symbols of known closures) have no unit: they are
rematerialized as immediates (or a RIP-relative load for doubles) at each use. As built in
increment 4, a `const.f64` has an XMM unit of its own: no SSE instruction takes a 64-bit
immediate and no exit record holds one, so it is materialized once where it is defined (in front
of the code, after `hoistConstants`). `arg k` and
`this` have no unit either when the function cannot write its argument cells other than at an
exit (the translator's `argumentSlots` is 0): their place is the argument cell, read where used.

`Place` (in `x64_ra.silk`) is `Gpr(reg) | Xmm(reg) | Pair(tagReg, payloadReg) | Home(offset) |
HomePair(offset) | Cell(rbp offset) | Const(i32/f64 bits/tag word and payload)`. Templates
read operands through `getI32`, `getRef`, `getF64`, `getTag`, `getPayload` and write results
through the matching `put*` (the same shape as today's `x64_regalloc` helpers), so each template
is written once for any mix of registers and memory.

### 6.3 Positions and liveness

As in `x64_regalloc`: blocks in reverse postorder, instruction i at position `2i + 2` (operands
read), its result written at `2i + 3`, block parameters at `2 * firstInst + 1`. Liveness is the
backward pass over blocks (Wimmer and Franz), a value live into a loop header is live to the end
of the loop's last back edge, and each value gets the hull of its live ranges. Two changes:

- An exit slot of a hard-safepoint instruction (a call's throw exit, a step's exit) is read at
  `2i + 3`, after the call, so the value crosses the call and gets a home.
- The per-safepoint "is v live across" test is done by sorting the safepoint positions once and
  binary-searching each interval, not by a loop over all values per call (today's
  `allocateIn` is O(values x calls) there).

### 6.4 Intervals, splitting and constraints

Each unit's hull is cut at every hard-safepoint position it crosses into segments. Segment 0
starts at the definition; segment k > 0 starts right after the k-th crossed call and is loaded
from the home slot (an eager reload at the call when the segment gets a register, so that the
segment is a plain interval). A value with more than one segment is stored to its home slot once,
right after its definition.

Per-op operand constraints, declared in one table in `x64_opt.silk` (`needs(op, k) -> Needs`):

- which operands must be in registers (`reg`), which may be memory (`regOrMem`, x86 can take one
  memory operand), which may be immediates;
- the result: any register, or "same as operand a" (two-address x86 arithmetic: a hint, not a
  constraint; when `a` lives on, the template copies first);
- temporaries: GPR and XMM counts, allocated as units at `[2i + 2, 2i + 3]`;
- fixed registers: `mod.i32` blocks rax and rdx, a shift by a non-constant count blocks rcx, a
  call result arrives in rax:rdx (a hint). A blocked register is a fixed interval at that
  position; a unit whose interval contains it cannot take that register;
- safepoint kind: none, soft (slow path only) or hard.

### 6.5 Linear scan (`x64_ra.allocate`)

1. Build units and segments; compute weights: each read counts `8^depth` (depth of its block in
   loops, at most 6), as today; exit slots count 1 (they matter for the exit record but are cold).
2. Hints: an edge argument and the parameter it feeds; a two-address result and its first
   operand; a call result and rax/rdx; `box.*` and `to.ref`, `unbox.*` results and the payload
   unit they come from (so narrowing a value just read costs no move).
3. Sort segments by start, temporaries of an instruction before the segments that start there.
4. For each segment: expire the active segments that ended; take the hinted register if it is
   free for the whole segment (no fixed block inside it), else the first free one; if none is
   free, compare the weights per remaining length of the active segments of that class and of
   the new one, and the lightest goes to its home slot for the rest of its segment (a spilled
   segment is read from memory where the template allows `regOrMem`, else through r11 or xmm15).
   A temporary never spills: when no register is free for it, an active segment that is not an
   operand of the same instruction is spilled.
5. Resolution: for every edge, for every value live into the target, if its place at the end of
   the source differs from its place at the start of the target (another segment, another
   register, home), add a move to the edge's parallel move. The home slot is always a valid
   source after the definition.
6. Output `Assignment`: per segment its place; per instruction the places of its operands,
   result and temporaries; per hard safepoint the values live across; the home slot layout; the
   registers used.

Golden text form (`Assignment.print`, used by tests and `--jit-dump`): one line per value,
`v7 ref: rbx [12, 40] home 48` or `v9 value: rax:rdx [5, 9]`, then per safepoint
`sp3 @61 map [ref v7 home 48, value cell +32]` and per exit `e5 [int v12 r14, ref v7 rbx, ...]`.

### 6.6 Parallel moves (`x64_moves.silk`)

Input: a list of `(from Place, to Place)` (edge arguments into parameters, resolution moves, call
result shuffles). Algorithm: drop moves whose source and destination are equal; split a pair
into its two words; emit moves whose destination is no other move's pending source, repeat; a
remaining cycle is broken by moving one source into r11 (xmm15 for XMM), then the chain, then
r11 into the last destination. Memory to memory goes through r11. Constants last (they read
nothing). A `value` with a known tag moving into a pair writes the tag register with the
constant.

Branch edges with moves: the branch jumps to an out-of-line trampoline that does the moves and
jumps to the target; the fall-through edge does its moves inline. Back edges, which have one
successor, do their moves inline before the jump. With the hints of 6.5 a loop's back edge
usually moves nothing.

### 6.7 Guards and exits

A guard compares a register (or a memory operand) with an immediate and jumps to the exit stub:
`unbox.i32` is `cmp tag32, INT; jne exit` and the result is the payload register (hinted to be
the same, so no move); `to.ref` is `cmp tag, OBJECT; jne exit`; overflow guards are `jo exit`,
with the undo stub of today (`undoLabels`) when the result took the first operand's register.

Exit records name places at the exit's position. New entry kinds in `jit_exit_state.silk`
(operands: register numbers are machine register numbers, 0 to 15; frame offsets are from the
spill area base, as today):

| Kind | Operand | Written as |
| --- | --- | --- |
| `ENTRY_INT_REGISTER`, `ENTRY_BOOL_REGISTER`, `ENTRY_F64_REGISTER` | register number | as today |
| `ENTRY_REF_REGISTER` (new) | register number | `ValueBits.Object`, +1 |
| `ENTRY_REF_FRAME` (new) | frame offset | `ValueBits.Object`, +1 |
| `ENTRY_OPTREF_REGISTER`, `ENTRY_OPTREF_FRAME` (new) | register number, frame offset | `ValueBits.Null` for 0, else `ValueBits.Object`, +1 |
| `ENTRY_VALUE_REGISTERS` (new) | `tag | payload << 8` | the ValueBits, +1 when heap |
| `ENTRY_TAGGED_PAYLOAD` (new) | `register | (engine tag + 9) << 8 | constant << 16` | a known tag with the payload in a register (a `box.*` the exit names) or, register field 255, the constant (an `imm`), +1 when heap |
| `ENTRY_ARGUMENT` (new, increment 3) | argument index | the frame's argument cell, +1 when heap: an `arg` read in place |
| `ENTRY_OBJECT` (new, after 4x) | distance in bytes from the operand word to an 8-byte word after the exit tables, filled by an `Absolute64` relocation | `ValueBits.Object`, +1: a `callee` |
| `ENTRY_VALUE_RETAIN` | frame offset | as today (+1 when heap) |
| `ENTRY_INT_CONST`, `ENTRY_INT_FRAME`, `ENTRY_BOOL_FRAME`, `ENTRY_F64_FRAME` | | as today |

A `callee k` (ssa_consts.callees, run after the uncounted pipeline) is the one closure of exact
inline target k in an arm that an `is.callee` of k proved. It replaces the method value in that
arm's `inline.frame` and exit slots, the only readers the verifier allows it. It has no units
(SHAPE_CONSTANT); its place is the Object tag and the closure's symbol (`WORD_SYMBOL`), so
`bodyRecords` writes it with a `movabs` and an exit names it by `ENTRY_OBJECT`. The method value
then lives only through the tests and the general call, and the shape dispatch writes it on an
arm only when the arm's block still reads it (`coversStart`).

`ENTRY_VALUE` (hand over without a count) and `ENTRY_RELEASE` are used only by the old pipeline
and are deleted at the end. The dump the common exit stub writes grows to 16 GPR words (by
register number) and 16 XMM words, and the stub stores every allocatable register (cold code;
26 stores). `jitFrameExit` writes in strict retain-before-drop order: it writes locals, operands, **and all
inlined bodies' activations** with +1 per heap value FIRST, and only THEN drops each parameter
cell's old value with `releaseDeferred` (preventing a string-family cell owned only by an old
parameter from being freed before an inlined body retains it). Nothing is released for the frame,
which owns nothing.

The place of a value at an exit is the place of its segment at the exit's position: a register
while the code has not reached a hard safepoint since the segment began, the home slot for an
exit attached to the safepoint instruction itself (a call's throw exit, a step's exit, 6.3).
No exit runs while the frame is linked: guards run between safepoints, and a call's exit runs
after the unlink (3.5).

Steps (`stepOnFrame`): the step is a hard safepoint. Its state record names home slots (every
live value is in its home at that position). `HOW_STEP` writes the cells with +1 each (the
"lend" mode of today); after the step `HOW_STEPPED` gives the cells' counts back; the step's
first value is adopted (3.1). `HOW_STEP_LEFT` drops nothing now (the frame owned nothing), so
`stepLeft` goes.

Stress (`--jit-opt-stress=N`, new shell flag, `Settings.stress` now allowed on a frame): every
guard first does `sub dword [r12 + STRESS], 1; jle stress_k`, where `stress_k` resets the counter
to N and jumps to the guard's exit. This takes the place of the compiled-entry tier's stress
configurations and exercises every exit with values in registers.

### 6.8 Frame layout

Per `00-runtime-abi-contract.md` §1, the two-word safepoint block (`site`/`map`, `prev`) lives
inside `BaselineFrame` at `[rbp - R, rbp)` (shared with Step 4). Below the baseline frame
(`plan.below`), from rsp up, 16-aligned: the outgoing call area `[rsp, rsp + O)` (shared with
Step 4), the home slots (8 bytes per `i32`/`bool`/`ref`/`optref`/`f64` value that needs one, 16 per
tagged value), the inlined callees' CompiledFrames (`INLINE_FRAME_WORDS` each) and the realm word,
the area for exits that leave inlined bodies (`leaveAt`), and body records (`bodyAt`). Every runtime
identity (shape versions, atoms, targets) is emitted through `Emitter.link(kind, entity)` (`jit/src/link.silk`).

### 6.9 Templates for the gate's op set

Each row names the old code to port from in `x64_backend.silk`.

| Op | Operands, result | New lowering | Port from |
| --- | --- | --- | --- |
| `arg k`, `this` | cell | none: read in place | `Op.Arg`, `Op.This` |
| `const.i32`, `imm`, `const.f64` | constant | none: immediate at use | |
| `unbox.i32 v` | value -> i32 | `cmp tag, INT; jne exit`; result is the payload | `Op.Unbox` |
| `unbox.bool`, `unbox.f64` | value -> bool, f64 | tag compares; f64 converts an Int | `Op.UnboxBool`, `Op.UnboxF64` |
| `box.*`, `box.ref` | -> value | no code (known tag) | |
| `to.ref v` | value -> ref | `cmp tag, OBJECT; jne exit` | `Op.CheckTag` |
| `check.tag v, k` (other tags) | | `cmp tag, k; jne exit` | `Op.CheckTag` |
| `check.shape r, k` | ref | `mov r11, [r + shape]; cmp dword [r11 + version], k; jne exit` (skipped when `ssa_shapes` proved it) | `Op.CheckShape` |
| `check.callee r, k`, `is.callee r, k` | ref | `calleeFlags`, `exact`, `knownOne`, `knownArms` with the callee in a register; `is.callee` fuses into its branch | same |
| `inline.frame` | | none (records the closure for helpers) | same |
| `tag.is v, k` | value -> bool | tag compares, fused into its branch | `Op.TagIs` |
| `add`, `sub`, `mul.i32` | i32 | two-address, `jo exit`, undo when in place; `mul` also checks for -0 | `Op.Add`, `Op.Mul` |
| `cmp.i32` | i32 -> bool | `cmp` fused into the branch when the branch is its only reader (`fusedCompare`), else `setcc` | `Op.Cmp` |
| `and`, `or`, `xor`, `shl`, `sar`, `shr` | i32 | one instruction; constant counts as immediates | `x64_backend_float` (number ops) |
| `not.bool` | bool | fused as an inverted branch, else `xor 1` | |
| `get.field r` | ref -> value | proven shape: `mov r11, [r + slots]; mov tag, [r11 + 16s]; mov payload, [r11 + 16s + 8]`; keyed: the shape test then that; cached sites: `siteSlot`'s pair tests on registers; a miss exits; `FIELD_STEPS` sites call the helper and step on its slow path (soft safepoint, owned result adopted) | `Op.GetField`, `shapedSlots`, `siteSlot`, `cachedFieldSlot`, `knownShapes` |
| `put.field r, v` | ref, value | shape test unless proven; +1 on `v` when heap; load old tag and payload; store; old heap? `dec dword [old]; jz displaced` | `Op.PutField`, `addInPlace` |
| `get.var k` | -> value | owned cells by address (two loads); globals inline as today; else helper (hard safepoint, adopted) | `Op.GetVar` |
| `equals a, b, k` | value -> bool | `equalsInPlace` on registers; the helper on its slow path (soft safepoint) | `equalsInPlace`, `fusedEquals` |
| `get.elem r, i` | ref, i32 -> value | `ELEM_ARRAY`: `mov r11, [r + values]; cmp i, [r + count]; jae exit; shl/lea; load tag and payload`; else today's class tests first | `Op.GetElem`, `elementSlot` |
| `put.elem r, v, i` | ref, value, i32 | as `get.elem`, then the counted store of `put.field` | `Op.PutElem` |
| `call.arg`, `call` | | hard safepoint: arguments written to the outgoing operand cells (named in the map), tagged ones pinned; the call stub; unlink; result from rax:rdx adopted; unpins | `callOnFrame`, `arrayCall`, `callInBody`, `bodyRecords` |
| `poll` | | `mov r11, [rsp + realm]; sub dword [r11 + counter], 1; jle slow`; slow: soft safepoint to the poll service | `Op.Poll` |
| `atom.value k` | -> value | the helper (hard safepoint) and adopt, or the atom's string by symbol when the jit keeps it | `Op.AtomValue` |
| `jump`, `branch` | | parallel moves (6.6); branches on fused flags | `edge`, `edgeThen` |
| `return v` | value | +1 when heap; result to rax:rdx; the inline return or `STUB_LEAVE` as today | `Op.Return` |

What the old backend has that the new one does not need, because nothing is counted: `presets`
and `presetGuard` (a known closure is a symbol constant), `movedInto` and `dropAt`, `stored`
copies (a copy is the same unit), `fresh` RAX/R9 values (the allocator keeps reads in
registers), `OUT_RELEASE`, `OUT_PUT_LAST` (now `jitDisplaced`), `releaseAt`, `retainBits` outside
stores and returns.

What `am3`'s loop becomes (target; registers illustrative): `i`, `j`, `n`, `c`, `xl`, `xh` in
GPRs as `i32`, `this.data` and `w.data` in GPRs as `ref`, `check.array` of both hoisted; per turn
two element reads (values pointer, bounds compare, tag compare, payload load), the arithmetic
with its overflow `jo`s, one counted element store whose old value is an Int (the heap test
skips the count), the `n` compare and the poll's two instructions. No memory traffic for SSA
values, no moves on the back edge.

## 7. How exits and deopt stay correct

- **Exit state is complete.** The exit record lists every local, operand, parameter (when the
  function writes them) and inlined frame value, from the place the value has at the exit's
  position. `x64_ra` gives each exit its places from the segment table, never from a guess.
- **Counts at exits.** The frame owns nothing, so every heap value written to a cell takes +1, and
  the exit releases nothing for the frame. Dead locals written as `undefined` hold nothing.
- **Order.** `jitFrameExit` writes every cell (with its +1) before it drops any old parameter
  value, as today, so a value in both a new cell and an old parameter cell survives.
- **No exit while linked.** Guards run between safepoints; the safepoint protocol unlinks before
  any status test, so a call's throw exit and the steps' left path run unlinked. The exit stub
  does not touch `CompiledTable.safepoints`.
- **In-place arithmetic.** The undo stub restores the operand before the exit reads it.
- **Inlined bodies.** Exits that leave bodies part way through (`Exit.frames`) keep their format;
  their entries now come from registers too. Calls inside bodies are hard safepoints whose maps
  also name the body's held values.
- **Tested** by `--jit-opt-stress`, which fails every Nth guard, and by the differential's
  `opt-stress` configuration (section 9).

## 8. The transition

Selection is per function, never per instruction: a function's counted and uncounted code
cannot be mixed. In `x64_lower.lowerEntry` (frame plan present):

```
let translated = translate(input)
if x64_opt.covers(&translated) {
  pipelineUncounted(&mut f, input, passes, sites)      // uncount, simplify, hoist, repr, hoist, verify
  x64_opt.lowerOptimized(...)
} else {
  ssa_opt.pipeline(...)                                 // the old passes
  x64_backend.lowerOnFrame(...)
}
```

`covers` is one function that lists every op (and `k` variant) the new templates handle; it
grows with each increment and is deleted with the old path. `--jit-stats` reports
`optimized-register` and `optimized-slots` (functions lowered each way), and `--jit-dump` prints
which one each function took.

Why the two coexist safely: old-pipeline frames hold counts for what they keep (as today) and
never link; their releases go through the engine's normal paths. A new frame calling old code,
the interpreter or baseline code is linked and protected by H3/H4. Old code called from a new
frame runs inside that safepoint. Held mode is on for the runtime as soon as the optimizer is on,
which only changes when deaths drain, not what dies.

No flag selects a backend and nothing in the new code knows the old one exists. The old path is
deleted in increment 7, the step's last.

## 9. Tests

- **Golden SSA** (`jit/src/ssa_tests.silk`, `expectPasses` with a pipeline selector for the
  uncounted pipeline): the sum loop; `am3` from `model/kernels.js` (expected: `i`, `j`, `c` as
  `i32` parameters, one `check.array` per array in the preheader, no `l`/`h`/`m` parameters, no
  count instructions); an object pass-through; a method with field reads after a shape test
  (`to.ref` once, `ref` operands); a call with a field read live across it (the read stays
  `value`, is pinned); an inlined call. The counted goldens stay until increment 7 and are then
  replaced.
- **Golden allocation** (`jit/src/x64_ra_tests.silk`, `Assignment.print`): the sum loop and
  `am3`: no spill inside the loop, no move on the back edge, maps empty (no safepoint but the
  poll's slow path).
- **Allocator properties**: random functions from a small generator of SSA shapes (diamonds,
  loops, calls, fixed blocks): no two overlapping segments share a register, no unit takes a
  blocked register, every value live across a hard safepoint has a home and a map entry when it
  is `ref` or `value`, every exit names a place that is valid at its position.
- **Parallel moves** (`jit/src/x64_moves_tests.silk`): random permutations of registers, pairs,
  homes and constants with cycles, executed on a simulated machine state (a pure Silk
  interpreter of the emitted move list) and compared with the expected final state.
- **Engine** (`engine/src/js_gc_tests.silk`): with a test scan hook that holds a given cell: a
  held cell at count 0 survives a drain and dies at the next reconcile without the hold; a queued
  cell revived to count 1 leaves the queue; a held member of a garbage cycle survives
  `collectCells`; deferred strings are released at `drainPending`; held mode off behaves exactly
  as before (the existing suite).
- **JIT scripts** (`jit/tests/baseline/t50.js` and on, run by `jit/scripts/baseline_scripts.py`):
  a field read held across a call that overwrites the field with its last count (object, string,
  BigInt variants); a held object whose cycle is collected during a call; a held object
  displaced by the frame's own store and used after; a string displaced in a loop with no call
  (the `deferredReleases` path and its poll); adopted call results dropped and stored; exits at
  every guard of a loop with values of each representation live; deep recursion with optimized
  frames suspended at many safepoints; `WeakRef` and `FinalizationRegistry` with held targets.
  The existing `t34` (borrowed fields with stores and other owners) and `t35` to `t42` stay.
- **Memory checks**: the new scripts under `valgrind --tool=memcheck` on a dev shell, at
  `--jit-opt=2 --jit-threshold=1`.
- **Differential** (`engine/scripts/differential.py`): configurations `plain,baseline,opt,
  opt-eager,opt-stress` (new: `{jit} --jit-opt=2 --jit-threshold=1 --jit-opt-stress=3`), 1,500
  programs; plus 500 programs of the `aliases` and `hoists` flavours (add `--flavors` to the
  script if it has no way to pick them), which the plan names as the test of deferred counting.
- **Benchmarks**: the eight at fixed work with the gate flags each print `done`; the long Richards
  run; `--jit-stats` shows `optimized-slots 0` on all eight at the end.
- **Interpreter budget** (Julia's rule): cachegrind of the plain engine on the eight benchmarks
  before and after increment 1 (`engine/scripts/v8bench.py --instructions old new`), within
  0.5% (expected: unchanged).
- `silk test` in `jit` and the engine's `scripts/check.py` after engine edits.

## 10. Measuring the gate

On a quiet machine (no build or valgrind running), release JIT shell, gate flags
`--jit-opt=20 --jit-threshold=20`, pinned with `taskset -c 1`:

- **Phase 1a vs 1b measurement split (per `plan-2026-11-30.md` §6 Step 1):** Before turning on
  `ssa_uncount`, measure `x64_opt` with `ssa_uncount` off (using temporary `retain`/`release`
  templates on counted SSA) to isolate register-allocation gains (1a), then enable `ssa_uncount` +
  stack maps + `rc == 1` uniqueness guard and delete the temporary `retain`/`release` templates
  before merge (1b).
- **Richards**: `python3 tools/make_warm.py <fixed dir> <out>` from the evidence folder (clock
  captured before Octane prelude), then 15 interleaved runs of the shell and of V8 (`d8` /
  active-Maglev Node) on `w-richards.js`; gates are governed by `plan-2026-11-30.md` §6 (<= 650M
  opt Ir and <= 1.85x V8 steady-state; 650M to 800M Ir / 1.85x to 2.25x gray zone; > 800M Ir /
  > 2.25x stop).
- **am3**: 15 runs of the shell on `model/kernels.js`; the gate is the median `am3` line at
  3.0 ns or less.
- **Instructions**, for each increment and for diagnosis: `valgrind --tool=callgrind
  --dump-instr=yes` with `--jit-dump`, then `tools/breakdown.py` (optimized code share and its
  split into frame moves, compares, heap moves, register moves, count updates, arithmetic).
  Today's Richards optimized code is 1,445M instructions for 400 runs; model A is 574M. Expect
  roughly 1,000M after increment 5a (registers for the int and object subset), 700M after 5b
  (narrowing, fused guards, no counts) and under 650M at the gate. Frame and spill moves should
  fall from 27% to under 5% of optimized code.
- **Compile cost**: `jit: cost` lines summed (`backend-ns`) on Richards and DeltaBlue, against
  today's; more than 30% slower compiles is a finding to fix in this step.

## 11. Increments

Each increment is a commit (or a short series) that leaves every check green. Streams that can
run in parallel are marked; the order of the numbered list is the order of landing.

**0. Retire the compiled-entry tier** (stream P; best done by the port, by not porting it).
Move `loopHeaders`, `loopRegion` and `osrMarkers` from `ssa_translate.silk` into `jit/src/ssa_loops.silk`
(preserved for Step 2/4 OSR). Delete `--jit`/`--jit-calls` without `--jit-baseline`, `x64_backend.lower`
and `lowerIn(on = false)`, `x64_lower.lowerFunction`/`lowerWithSites`/`lowerInlining`/`lowerOsr`,
`jit_runtime`'s compiled-entry compile and OSR paths (`compileHeader`, OSR entries), the
compiled-entry ABI helpers only it uses, `jitExitState`, `ssa_liveness.savedAcross`, the
engine's compiled-entry hooks (`CompiledEntry` call blocks, activation stack, `fastCall`,
`runActivations`, OSR tables) and the `jit*` differential configurations. Tests that check JS
behaviour through that tier (`jit_engine_tests`, `jit_exception_tests`) move to `--jit-opt`;
tests of its mechanism (entry ABI, OSR entry tables, call words) go. `--jit` then means
`--jit-baseline`. Check: `silk test` in `jit`, baseline scripts, differential
`plain,baseline,opt,opt-eager`, the engine's `check.py`, interpreter cachegrind unchanged.

**1. Engine held mode** (stream E, parallel with 2 and 3). Section 3.6 in full: the state, held
mode, `enqueueZero`, `drainZeroFrom`, `reconcile`, `holdCell`, `displaced`, `drainPending`,
`collectCells`, the poll service's reconcile, `BaselineLayout.safepoints`, the destroy-path
audit. The jit sets held mode when the optimizer is on but nothing links yet, so behaviour only
changes in when deaths drain. Check: engine tests (new ones in 9), `check.py`, interpreter
cachegrind within 0.5%, JIT tests and differential `opt,opt-eager` unchanged.

**2. Uncounted SSA** (stream S). `Type.Ref`, `Own.Held`, `SlotMode.Ref`/`Value`, `ToRef`,
`BoxRef`, `CheckArray`, `ssa_uncount`, the split of `ssa_ownership` into `ssa_simplify`, the
hoist extension, `ssa_repr` (5.4, all five parts), the uncounted verifier, the printer. Nothing
lowers it yet. Check: golden SSA tests for the sum loop, `am3`, the field and call cases; the
verifier's new rejections (a `release` in the uncounted form, a `value` where a `ref` is due, a
`Move` slot).

**3. Backend core on the integer subset** (stream B; can start from hand-built SSA before 2
lands). `x64_frame.silk` extracted (pure move, no behaviour change, its own commit),
`x64_ra.silk`, `x64_moves.silk`, `x64_safepoints.silk` with `jitHeld`, the new exit entry kinds,
the 16-register dump, `x64_opt.lowerOptimized` with templates for `arg`, `this`, `imm`,
`const.i32`, `unbox.i32`, `box.i32`, `add`/`sub`/`mul.i32`, `cmp.i32`, the bitwise ops,
`not.bool`, `branch`, `jump`, `return`, `poll` (soft safepoint), `--jit-opt-stress`, `covers`,
and the per-function selection in `x64_lower`. Check: allocator and move tests, golden
allocation of the sum loop, the integer scripts (`t1` to `t20` range that are integer-only) under
`opt`, `opt-eager` and `opt-stress`, differential `opt,opt-eager,opt-stress` 500 programs,
`optimized-register` nonzero on Crypto.

**4. The `am3` op set** (stream N, after 3; parallel with 5). `get.field` on proven or keyed
shapes (for `this.data`), `to.ref`, `check.array`, `get.elem`/`put.elem` with `ELEM_ARRAY` and
the counted store, `jitDisplaced` from compiled code, edge unboxing and dead locals from 2
exercised end to end, `unbox.f64`/`box.f64` and the f64 arithmetic from `x64_backend_float`
(the kernels' `lin_solve` comes for free). Check: golden SSA and allocation of `am3`; Crypto
and NavierStokes print `done`; `am3` at 3.0 ns or less on `kernels.js` (if not, profile with
callgrind before going on); differential with the `elements`, `intloop`, `numloop` flavours.

**5. The Richards op set** (stream R, after 3; parallel with 4).
5a: `to.ref`, `check.tag`, `check.shape`, `get.field` and `put.field` in all their site forms
(keyed, cached pairs, known reads, in-place adds), `tag.is`, `get.var` (owned cells, globals,
helper), `equals`, `atom.value`, `box.bool`, `unbox.bool`, `check.callee`, `is.callee`,
`inline.frame` and the shape dispatch (`knownArms`, `armEntry`).
5b: `call.arg` and `call` (hard safepoints with maps, pins, adoption, outgoing cells), calls in
inlined bodies (`callInBody`, `bodyRecords`), steps (`stepOnFrame`), `call.result`, exits that
leave inlined bodies from registers.
Check after 5a: scripts `t30` to `t42`; after 5b: all scripts, the new `t50`+ scripts, memcheck,
differential 1,500 with `opt-stress`, the aliases and hoists run, Richards steady state measured
(expect the gate or close to it; if above 79 ms, stop and report, as the plan says).

**6. The rest of the ops** (streams N, R and C in parallel, split by family): typed arrays
(`GetElemF64`, `PutElemF64`, the typed element paths), `get.key`, `get.length` (strings),
`get.scope`/`put.scope`, `put.var`, `truthy`, `typeof`, `instanceof`, `shr`, `mod`, `neg`,
`imul`, `toint32`, `int.f64`, `floor`/`sqrt`/`abs`/`neg.f64`, array push and pop, construct
entry and `new`, generic call steps, concatenation. Check: `optimized-slots 0` on the eight
benchmarks, all scripts and the differential's programs (count it in the differential's
summed counters); full differential; eight benchmarks `done`.

**7. Delete the old path** (one stream, after 6). Delete, then run every check of section 9 and
take the gate measurement of section 10:

- `jit/src/x64_backend.silk` (the slot Emitter and everything in it that `x64_frame.silk` did not
  take), `jit/src/x64_regalloc.silk`, `jit/src/x64_regalloc_tests.silk`, the slot-based parts of
  `x64_backend_tests.silk` and `x64_backend_number_tests.silk` (rewritten against
  `lowerOptimized` where they test arithmetic and exits);
- `jit/src/ssa_opt_borrow.silk`, `jit/src/ssa_opt_unboxed.silk` (exits name narrow values
  through `ssa_repr`), the counted half of `ssa_ownership.silk` (the file goes; `ssa_simplify`
  stays), `jit/src/ssa_uncount.silk`, `ssa_opt.pipeline`'s counted passes and `PASS_BORROW`,
  `PASS_UNBOXED` with their `--jit-no-*` flags and differential configurations;
- in `ssa.silk`: `Op.Retain`, `Op.Release`, `Own.Owned`, `Own.Borrowed`, `RootKind` and
  `ValueInfo.rootKind`/`root`, `SlotMode.Move`/`Dup`, `Slot.root`, `Exit.drops`,
  `Function.uncounted`; the `put.field` conservative flag;
- the translator emits the uncounted form directly: no `retain` for reads of locals and
  arguments, no `release` for drops and overwrites, `to.ref` where it emitted
  `check.tag v, -1`, `Value` slots for every boxed value; the ownership comments in
  `docs/jit/ssa.md` are rewritten;
- the verifier's ownership rules and their tests (`verifierRejectsDoubleRelease`, `Leak`,
  `UseAfterRelease`, `ChecksExitMoves`, the ownership half of `DisagreeingPredecessors`);
- `jit_exit_state.ENTRY_VALUE`, `ENTRY_RELEASE`, the five-register dump; `x64_frame_exit`'s
  `stepLeft` and the release pass for drops;
- `covers`, the selection in `x64_lower`, the `optimized-slots` counter;
- docs: `docs/jit/optimizer.md` (frame mode, copies and borrows, values in registers) and
  `docs/jit/ssa.md` (ownership) rewritten for the uncounted form; a new
  `docs/jit/register-backend.md` from sections 3, 5 and 6 of this design.

## 12. Risks

- **Retiring the compiled-entry tier is large** (engine hooks across many files) and touches the
  port running in parallel. If it cannot land first, increment 7 has to delete the slot lowering
  together with it; keeping the compiled-entry tier would keep the old backend alive, which is
  exactly the shim the step must not leave.
- **A free that skips the zero queue.** An engine path that destroys an Object-family cell
  outside drains and the collector breaks H4. The audit in increment 1 and the memcheck runs
  of the new scripts are the defences.
- **A call that does not link.** Any call out of optimized code that is not made through
  `x64_safepoints.call` breaks H2. Defence by construction: `x64_opt.silk` has no `callSymbol`,
  `callMem` or `call` of its own (a grep in the test suite can assert it), and the slow paths of
  templates call through the same function.
- **Register pressure in large inlined functions** (the Richards scheduler is about 150 KB of
  code today): hull intervals overstate pressure in branchy code. If spills show up in the hot
  loop, the next step is intervals with holes (Wimmer's lifetime holes), not a different
  allocator.
- **Compile time**: liveness is O(values x blocks / 64) as today; the safepoint crossing test is
  made logarithmic. Measure in increments 3 and 5.
- **The gate itself**: the model counts heap stores and keeps slots out of line, as step 1 does,
  so the 66 ms gate leaves 7% for code quality. The candidates if it misses by less than 20%:
  spill placement at the first safepoint instead of at the definition, slots pointers kept in
  registers across reads of one object, intervals with holes.
- **Deaths batched while frames are suspended** delay freeing by up to 256 dead cells (and their
  graphs) and can keep a `WeakRef` target alive slightly longer than the interpreter does.
  Allowed by the language; the scripts that use weak references compare only what the language
  fixes.
