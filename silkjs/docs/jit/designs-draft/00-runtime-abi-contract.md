# 00: Unified Runtime, Lifetime, and ABI Contract (Steps 1 to 6)

Authoritative integration contract produced after the Round 1 council review of `plan-2026-11-30.md` and `designs-draft/step1..step6`. Whenever any individual step draft (`step1` through `step6`) conflicts with this document, **this document wins**.

No permanent compatibility shims are permitted; the engine (`engine/`) never imports `jit/`; interpreter instruction count stays within 0.5% on cachegrind.

---

## 1. Frame Layout, Safepoints, and Calling Convention (Reconciles Steps 1 and 4)

Step 1 MUST adopt Step 4's frame layout and safepoint block placement from Increment 1 so the backend is not rewritten in Step 4.

1. **Frame layout:**
   - The `BaselineFrame` record sits at `[rbp - R, rbp)`.
   - The two-word safepoint block (`site`, `link`) lives **inside `BaselineFrame`** (not in the spill area), so Step 1's safepoint walker and Step 4's `js_baseline.build` share one descriptor and one offset.
   - Spill slots and home slots sit below the baseline cells/scope; the **outgoing call area sits at `[rsp, rsp + O)`** (16-byte aligned at every call).
   - Step 1 calls through existing baseline stubs initially, then Step 4 switches calls to native entries without changing frame offsets, safepoint block location, or stack-map encoding.
2. **Native arguments (`Step 4`):**
   - Arguments and receiver are passed in 16-byte cells in the caller's outgoing area `[rsp + 0]` (receiver), `[rsp + 16]` (optional callee cell), `[rsp + 32 + 16 i]` (args), with closure/scope in `rdi` and `argc` in `edx`.
   - The headline plan's earlier claim of "arguments in registers" is superseded: stack-cell arguments are required so `StackFrame.arguments` can materialize lazily on demand.
3. **Stack-map representation:**
   - Stack maps are **non-relocating** (they *hold* cells via `rc++`, never move pointers). Therefore, any Step 3 fallback bump allocator MUST be **non-moving** (e.g., Immix-style line/block bump allocation), never a copying nursery unless stack maps are redesigned to rewrite registers and home slots.
   - Map entry kinds: `MAP_REF` (8-byte non-null Object pointer), `MAP_OPTREF` (8-byte nullable Object pointer: 0 = null, nonzero = Object cell), `MAP_VALUE` (16-byte `ValueBits`: holds Object, FunctionBytecode, or Module cells).
4. **In-place deopt sentinel safepoint link for native callers (`Step 4` UAF fix):**
   - Because native-to-native calls do not link onto `CompiledTable.safepoints`, an in-place deopt of a native callee into baseline (`FRAME_BARE` / `FRAME_BARE_CONSTRUCT`) would otherwise leave its native caller unscanned and allow `CompiledTable.safepoints` to read `0` while baseline/engine code runs.
   - Rule: when a native frame exits in place into baseline and its caller is a native frame (not `FRAME_BRIDGE` or `FRAME_STOP`), `jitFrameExit` MUST push a sentinel safepoint link (`site = 0, prev = table.safepoints`) in the exiting frame's record onto `CompiledTable.safepoints` and mark the frame state with `FRAME_UNLINK_ON_LEAVE`. `jitHeld` treats `site = 0` as "skip this baseline frame and walk outward from `[rbp]`", and `table.safepoints != 0` remains true for the entire lifetime of the deopted activation. **OSR entry (`TIER_LOOP` and `osr_entry`) MUST decline any frame with `FRAME_UNLINK_ON_LEAVE` set** so the sentinel block can never be reused or self-linked on OSR re-entry. **Every baseline exit/return path** (both the normal leave tail `MARK_LEAVE` and the exception/finish path `finish`) tests `FRAME_UNLINK_ON_LEAVE` and unlinks the sentinel before returning.
5. **Return-address redirection and CET shadow stacks (`Step 4`):**
   - `build` (`js_baseline.silk`) MUST handle the innermost frame (`returnSlot == 0`) explicitly: `jitMaterialize` MUST select `if returnSlot == 0 { s = site(record.site) } else { s = siteAt(realReturn(returnSlot)) }` and MUST NOT dereference `returnSlot` when `returnSlot == 0`. Every engine entry that can call `js_baseline.build(runtime, record)` (services and helpers alike) MUST check `FRAME_BUILT_BIT` on the current record and unbuild it before returning to JIT code.
   - When Intel CET shadow stacks are active (compile-time or runtime feature probe), **native-to-native calls are disabled** (falling back to baseline-stub calls, avoiding both return-address patching and flag-clobbering post-call checks over stubs that return results in CPU flags).

---

## 2. Value Representations and Reference-Count Safety (Reconciles Steps 1, 2, 3, 4)

### 2.1 SSA Types
`Type { I32, Bool, F64, Ref, OptRef, Value }`.
- **`Ref`:** Proven non-null Object pointer (1 GPR, uncounted).
- **`OptRef` (new in Step 1):** Nullable Object pointer (1 GPR, `0` = JS `null`, nonzero = Object pointer; strictly `Object | Null`, never `Undefined`; uncounted). Uses `MAP_OPTREF` in stack maps and `ENTRY_OPTREF_REGISTER` / `ENTRY_OPTREF_FRAME` in exit records (`0 -> ValueBits.Null`, nonzero -> `ValueBits.Object` + retain). Eliminates 2-register `Value` pairs and safepoint pins for nullable object fields such as Richards' `link`, `queue`, `v1`, `v2`, `currentTcb`.
- **`Value`:** 16-byte tagged `ValueBits` only where static type is unknown or may be String/Symbol/Rope/BigInt.
- **Scopes (`Step 4`):** Before widening `Ref` to scope cells, Step 4 must verify every scope-cell destruction path goes through the zero queue in held mode (same audit as Object-family cells).

### 2.2 Object-Family vs String-Family Lifetime Invariants
- **Object, FunctionBytecode, Module cells** are destroyed **only** in `drainZeroFrom` or `collectCells`, both of which start by scanning all active safepoint maps (`heldScan`) and holding (`rc++`) every reachable cell until the drain/collection finishes.
- **String, Symbol, Rope, BigInt cells** can still be freed immediately by `Value.drop` paths without a runtime pointer. Therefore:
  1. Every live-across `Value` at a safepoint that may hold a string-family tag is **pinned** (`+1` before call, `-1` via `jitDisplaced` after call).
  2. **Outgoing call cells (`Step 4` UAF fix):** For any outgoing cell at a native call (the receiver cell `[rsp + 0]`, the callee cell `[rsp + 16]` when written, and every outgoing argument cell `[rsp + 32 + 16 i]`) whose static SSA type is `Value` (not `I32`, `F64`, `Bool`, `Ref`, `OptRef`) and which is not already pinned as live-across, the caller pins it across the call (`+1` if string-family tag before call, `-1` via `jitDisplaced` after call). All unpins MUST run immediately after the call return and **before** the post-call result/exception branch (preserving `rax:rdx`) so throws and deopt exits never leak pins. Calls passing only `I32`/`F64`/`Bool`/`Ref`/`OptRef` (e.g., `fib`, `tree-sum`, Richards, DeltaBlue, RayTrace, Crypto, NavierStokes) pay **zero** instructions.
  3. **Exit ordering (`Step 1` UAF fix):** `jitFrameExit` MUST execute in this strict order: (a) settle regions if active (Section 4), (b) materialize virtual objects (Section 5), (c) retain and write all locals, operands, **and all inlined-body activations**, (d) only *after* step (c) release old parameter cells via `releaseDeferred`, (e) run `Exit.fresh` drops.
- **Uniqueness (`rc == 1`) soundness rule (`Step 1` P0 audit):**
  - Holding cells during drains prevents destruction, **not** invalid in-place mutation of an Object-family cell whose heap `rc == 1` while an uncounted compiled frame also holds a reference to it.
  - Every engine `referenceCount == 1` mutation fast path on Object-family cells (`js_for_in.takeParked`, `js_scopes.ownClosure`, `js_gc` cell reuse, and all sites found by grepping `referenceCount`) MUST check `table.safepoints == 0` (taking the safe clone/slow path while any optimized frame is suspended), OR be statically proven unreachable from uncounted compiled-frame values (Step 1 Inc 1 explicitly audits `js_shapes.ownShape`/`appendMetadata` and exempts shapes if compiled frames never hold Shape cells uncounted, avoiding unnecessary clones).
  - String-family `rc == 1` fast paths remain sound because every live compiled-frame string reference is pinned across safepoints.
- **Reconcile reentrancy & drain assertion:**
  - `reconcile` asserts `phase == None` and a debug `reconciling == false` flag on entry so nested drains can never clobber `heldCells`.
  - Keep `require(count(value) == 0)` in `drainZeroFrom` whenever `!heldMode` (so interpreter/baseline runs keep their double-queue detector); only allow `count != 0` revival skips in held mode.
- **Adopted owned results (`Step 1` perf check):**
  - Measure `jitDisplaced` invocation rate in `--jit-stats` during Step 1. If adopting newly returned owned values (`rc: 1 -> 0`) exceeds 1% of instructions on any benchmark, move native-to-native returns in Step 4 to uncounted Object returns (fresh returns queued with `mark = 1`, no drain, no `rc++`/`rc--`).

---

## 3. Code Relocations and Persistence Seam (Reconciles Steps 1, 2, 3, 4, 6)

- Step 1 MUST introduce `Emitter.link(kind, entity)` and `LinkTable` (`jit/src/link.silk`) from Increment 1. Emitting raw runtime shape versions, raw atom numbers, or positional inline-target symbols (`3k`, `3k+1`, `3k+2`) is forbidden in `x64_opt`.
- **Site records (reconciling Steps 2, 3, 6):**
  - Code data pages (`CodeMemory.allocateData`) hold mutable per-site records (`SiteRecord` for Step 2, `AllocSiteRecord` for Step 3, native call slots for Step 4).
  - On load of persisted code (Step 6), **Step 2 `SiteRecord.word` starts at `0`** (no runtime shape pointer is stored on disk; `SiteWord.version` is relocated via `LINK_SHAPE_VERSION`, and `jitLog` lazily fills and retains `record.word` on first hit).
  - **Step 3 `AllocSiteRecord`** relocates its shape via `LINK_SHAPE_REF` and template via `LINK_TEMPLATE`.
  - **Layout facts do NOT belong to shapes:** Step 2 proves in-cell storage on the object (`check.layout`), not via shape identity. Step 6's `materializeShape` only recreates prototype + property transitions, never layout-specific shapes.
- **Step 1 Inc 0 deletion rule:** When retiring the compiled-entry tier, move `loopHeaders`, `loopRegion`, and `osrMarkers` into `jit/src/ssa_loops.silk` instead of deleting them (required by Step 2/4 OSR).
- **Step 6 cache integrity & keying:**
  - Part A (profile/feedback persistence) ships before Part B (persisted native code).
  - Part B requires: private user-owned cache directory (`0700`, opened with `O_DIRECTORY | O_NOFOLLOW` + `fstat`, cache files opened via `openat(dirfd, name, O_NOFOLLOW)` + `fstat`), SHA-256/BLAKE3 checksum over header+sections, **content-hashed build-ID** embedded in the binary (not executable `stat` mtime/size), `FunctionKey` hashing strictness + function flags + `varRefCount` + `scopeSlots` + all constant payloads (refusing to persist functions with unhashable constants), W^X mapping, fail-closed fallback to compilation, and **per-function warm budget** (only functions present in the cache get `budget = 1`, never global `hotEntryBudget = 1`).

---

## 4. Inline Slots and Conditional Region Coalescing (Reconciles Steps 2 and 3)

1. **No engine object-layout split:** `ObjectData.slotList` + `inlineNode` stay unchanged. Step 2 lands `check.layout` alone first and measures.
2. **Conditional region coalescing (`check.word`):** Only implemented if Richards misses 1.15x V8 after Step 1 + `check.layout` (matching `plan-2026-11-30.md` §6 Step 2). If implemented:
   - **Strict R1 rule (fixing Step 2 soft-safepoint crash):** `ssa_regions` MUST treat **every safepoint (hard AND soft)** that can enter engine code (`equals`, `FIELD_STEPS`, element slow paths, `SERVICE_ALLOC`, `REFILL`) as requiring `settle` (or exclude any loop containing such a soft safepoint from tagging). In particular, `equals` (which may invoke `valueOf`/`toString`) MUST settle and kill all `FACT_SHAPE` / `FACT_INCELL` / `FACT_TAGGED` facts on its slow path.
   - **Fresh-object state machine (reconciling Step 2 §14 and Step 3 §11):** Step 3's rule wins. Fresh objects allocated inline (`new.object`) are **never born tagged** (they have no snapshot to settle). Storing a fresh object into a `FACT_TAGGED` object ends ownership via a **`QUEUE` drop** (F4), so `settle` revives it if still reachable and `drainZero` frees it if overwritten before settle.

---

## 5. Fresh Allocation, Escape Analysis, and Exit Materialization (Reconciles Steps 3 and 5)

1. **`new.object` / `new.array` are soft safepoints (fixing Step 3 double-free):**
   - Because `SERVICE_ALLOC` can invoke `triggerGC -> reconcile` (which sets `mark = 1` on any live fresh object in the stack map), `ssa_fresh` MUST treat `new.object` and `new.array` as safepoints when deciding `tested` and `ALLOC_SHAPE_UNCOUNTED`.
   - Any fresh object live across a subsequent `new.object`/`new.array` MUST use a **`tested` `LOCAL` drop** (`rc == 0 && mark == 0`) and keep its shape counted.
2. **`LOCAL` drop and escape-analysis safety (`Step 3` fixes):**
   - `ssa_escape` AND `ssa_fresh`'s `LOCAL` whitelist allow **`strict.equals` (`===`) only**, never abstract `equals` (`==`, which can run `valueOf`/`toString`, attach a `WeakRef`, or grow `slotList` out of line).
   - When `observeFresh` is active, `SERVICE_ALLOC` MUST exit/deopt to baseline (never returning `2` into `LOCAL`-dropping code, which would violate Invariant A4, leak shape counts, or UAF); compiling under `observeFresh` emits `SERVICE_CONSTRUCT` / `QUEUE` drops instead of inline `LOCAL` drops.
3. **No collection during exit materialization (reconciling Steps 3 and 5):**
   - `jitFrameExit` runs while the exiting frame is unlinked and half-written; **no allocation during `jitFrameExit` may trigger `triggerGC` or `reconcile`**.
   - Step 5's `R8` (`RegExpResult` materialization at an exit) MUST use a dedicated non-collecting `buildResultForExit` (using `takeForExit` / non-GC string+array allocation, sharing the fatal-OOM fallback below) rather than calling ordinary `buildResult`.
4. **Recoverable exit-materialization OOM (fixing Step 3 semantic violation):**
   - `jitFrameExit` MUST NOT overwrite live virtual locals with `undefined` and resume execution in a JS `catch` block.
   - Instead, reserve a per-runtime emergency exit-materialization pool (bounded by `max_virtual_objects_per_exit = 64` cells, allocated with `OWNER_DIRECT` or matched size-class metadata so `destroyObject` frees them safely, replenished at safe points); if even the reserve cannot satisfy materialization, abort the exit as an uncatchable fatal OOM (matching host OOM) rather than fabricating `undefined` for live JS objects.

---

## 6. OSR, RegExp Compiler, and Direct Builtins (Reconciles Steps 4 and 5)

1. **OSR `HOW_STEP` and `HOW_DECLINED` (`Step 4`):**
   - On `FRAME_OSR` (where baseline cells still own entry values), `HOW_STEP` MUST perform a **parallel retain-before-drop transfer** (matching `jitFrameExit` §2.2): snapshot all overwritten cells' prior entry values and all incoming stepped values, **retain ALL incoming heap values FIRST** (skipping cells whose 16-byte bits are unchanged), write all destination cells, and ONLY THEN `releaseDeferred` each changed cell's prior entry value. After the step completes, `HOW_STEPPED` sets each released cell to `Undefined` so baseline's leave tail never double-frees it.
   - `HOW_DECLINED` exits inside OSR loops MUST increment a per-loop backoff counter (cap at 3 declines, then blacklist that OSR header) to prevent infinite enter/exit thrashing.
2. **Step 5 RegExp & builtins:**
   - `loop_split_*` and `loop_check_adv_split_*` templates MUST emit `ensure(5)` *before* `saveChecked` decrements the loop counter so `RUN_GROW` never double-decrements.
   - Every caller template invoking the internal `call saveChecked` subroutine (`set_i32`, `set_char_pos`, `loop r L`) MUST emit `ensure(2)` **before** `call saveChecked`, guaranteeing `saveChecked` itself never jumps to `growExit` with a return address on the native stack.
   - Compiled regex code is packed into shared slab pages in `CodeMemory` (aligned 16-byte chunks, not one 4 KiB page per regex) to stay well within Step 4's 64 MB `rel32` region.
   - `call.builtin` targets Step 1's uncounted `x64_opt` backend (not deleted `x64_backend.silk`), and its declined fallback dispatches to Step 4's `call.direct` when the callee is a JS function.
   - In `R8`, folding `virtual_substring.length` to `e - b` requires a proven participating capture (`b >= 0`, guarded or statically non-optional); when `b < 0`, `result[i]` is `undefined` and `.length` MUST throw `TypeError`.

---

## 7. Shared Verification & Test Numbering

- **Test script numbering (reconciles Step 1 and Step 6 collision):** Step 1 uses `t50..t59`, Step 2 `t60..t69`, Step 3 `t70..t79`, Step 4 `t80..t89`, Step 5 `t90..t99`, Step 6 `t100..t109`.
- **Mandatory safety stress modes:**
  - `--jit-reconcile-every-safepoint`: forces `reconcile` on every safepoint in differential runs to catch missing stack-map entries, unpinned strings, `local untested` double-frees, and `rc == 1` uniqueness violations.
  - `--jit-oom-at-exit=N`: injects allocation failure during `jitFrameExit` materialization.
  - Counted-store oracle comparison (if Step 2 conditional coalescing is enabled): asserts exact heap-edge reference-count equality after every settle.
- **Engine struct budget:** Combined new fields across `CompiledTable`, `RuntimeState`, `BaselineFrame`, and `FunctionBytecode` are audited together against the 0.5% interpreter instruction budget (no per-step drift).
