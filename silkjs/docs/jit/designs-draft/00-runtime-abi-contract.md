# 00: Unified Runtime, Lifetime, and ABI Contract (Steps 1 to 6)

Frozen at the end of Step 0.5, 30 November 2026 (America/Sao_Paulo), against `silk-lang/modules` at `774432d`. Changes from the reviewed draft are listed under Errata at the end; the choices still open are in [`../step05/memo.md`](../step05/memo.md) ("For Julia").

Authoritative integration contract produced after the Round 1 council review of `plan-2026-11-30.md` and `designs-draft/step1..step6`. Whenever any individual step draft (`step1` through `step6`) conflicts with this document, **this document wins**. Paths below are relative to `silkjs/modules/`.

No permanent compatibility shims are permitted; the engine (`engine/`) never imports `jit/`; interpreter instruction count stays within 0.5% on cachegrind, cumulative over the plan, measured with `engine/scripts/v8bench.py --instructions` and `SILKJS_PREPARSE_THREADS=0` against the one-unit release engine of the reference commit Julia names (memo, "For Julia").

---

## 1. Frame Layout, Safepoints, and Calling Convention (Reconciles Steps 1 and 4)

Step 1 MUST adopt Step 4's frame layout and safepoint block placement from Increment 1 so the backend is not rewritten in Step 4.

1. **Frame layout:**
   - The `BaselineFrame` record sits at `[rbp - R, rbp)`.
   - The two-word safepoint block (`site`, `link`) lives **inside `BaselineFrame`** (not in the spill area), so Step 1's safepoint walker and Step 4's `js_baseline.build` share one descriptor and one offset. Both words are new fields (`BaselineFrame` is `engine/src/js_baseline.silk:179`; `state` stays the record's last word). `site` holds the address of the current call-site record, whose `map` names the stack map (0 for the sentinel of 1.4); `link` holds the previous block (the `CompiledTable.safepoints` chain).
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
   - Rule: when a native frame exits in place into baseline and its caller is a native frame (not `FRAME_BRIDGE` or `FRAME_STOP`), `jitFrameExit` MUST push a sentinel safepoint link (`site = 0, link = table.safepoints`) in the exiting frame's record onto `CompiledTable.safepoints` and mark the frame state with `FRAME_UNLINK_ON_LEAVE`. `FRAME_UNLINK_ON_LEAVE` has no encoding yet (memo, "For Julia"); whatever it gets, the exact state compares keep their meaning: `js_baseline.bare` (`js_baseline.silk:174`), the construct-entry checks (`jit/src/baseline.silk:1591`, `jit/src/x64_backend.silk:953`) and `osr_entry` compare `state` with the flag masked off if it is a bit of `state`. `jitHeld` treats `site = 0` as "skip this baseline frame and walk outward from `[rbp]`", and `table.safepoints != 0` remains true for the entire lifetime of the deopted activation. **OSR entry (`TIER_LOOP` and `osr_entry`) MUST decline any frame with `FRAME_UNLINK_ON_LEAVE` set** so the sentinel block can never be reused or self-linked on OSR re-entry. **Every baseline exit/return path** (both the normal leave tail `MARK_LEAVE` and the exception/finish path `finish`, which exist today: `jit/src/baseline.silk:103` and :622) tests `FRAME_UNLINK_ON_LEAVE` and unlinks the sentinel before returning.
5. **Return-address redirection and CET shadow stacks (`Step 4`):**
   - `build` (`js_baseline.silk`) MUST handle the innermost frame (`returnSlot == 0`) explicitly: `jitMaterialize` MUST select `if returnSlot == 0 { s = site(record.site) } else { s = siteAt(realReturn(returnSlot)) }` and MUST NOT dereference `returnSlot` when `returnSlot == 0`. Every engine entry that can call `js_baseline.build(runtime, record)` (services and helpers alike) MUST check `FRAME_BUILT_BIT` on the current record and unbuild it before returning to JIT code. `FRAME_BUILT_BIT` (0x10) marks only Step 4's native and OSR states; baseline's `FRAME_BUILT`, `FRAME_BUILT_CONSTRUCT` and `FRAME_BUILT_INLINED` (3, 4, 6, `js_baseline.silk:162-172`) carry no bit and are never unbuilt. Engine callers of `build` today: `engine/src/js_vm.silk:1017, 1072, 1119, 1132, 1199, 1455`.
   - When Intel CET shadow stacks are active (compile-time or runtime feature probe), **native-to-native calls are disabled** (falling back to baseline-stub calls, avoiding both return-address patching and flag-clobbering post-call checks over stubs that return results in CPU flags).

---

## 2. Value Representations and Reference-Count Safety (Reconciles Steps 1, 2, 3, 4)

### 2.1 SSA Types
`Type { I32, Bool, F64, Ref, OptRef, Value }`. Today's type is `enum Type { I32, Bool, Value, F64 }` (`jit/src/ssa.silk:35`).
- **`Ref` (new in Step 1):** Proven non-null Object pointer (1 GPR, uncounted).
- **`OptRef` (new in Step 1):** Nullable Object pointer (1 GPR, `0` = JS `null`, nonzero = Object pointer; strictly `Object | Null`, never `Undefined`; uncounted). Uses `MAP_OPTREF` in stack maps and `ENTRY_OPTREF_REGISTER` / `ENTRY_OPTREF_FRAME` in exit records (new kinds, numbered after the existing kinds 0 to 10 in `jit/src/jit_exit_state.silk:46-63`, never reused) (`0 -> ValueBits.Null`, nonzero -> `ValueBits.Object` + retain). Eliminates 2-register `Value` pairs and safepoint pins for nullable object fields such as Richards' `link`, `queue`, `v1`, `v2`, `currentTcb`.
- **`Value`:** 16-byte tagged `ValueBits` only where static type is unknown or may be String/Symbol/Rope/BigInt.
- **Scopes (`Step 4`):** Before widening `Ref` to scope cells, Step 4 must verify every scope-cell destruction path goes through the zero queue in held mode (same audit as Object-family cells).

### 2.2 Object-Family vs String-Family Lifetime Invariants
- **Object, FunctionBytecode, Module cells** are destroyed **only** in `drainZeroFrom` or `collectCells` (`engine/src/js_gc.silk:1776`, :2080) **while in held mode**, both of which start by scanning all active safepoint maps (`heldScan`) and holding (`rc++`) every reachable cell until the drain/collection finishes. The ported engine also frees Objects at once outside any drain: `js_gc.releaseLastObject` (:823, reached from every last `releaseLast` of an Object, :761), `releaseLeafCandidate` -> `destroyLeaf` (:3573, :3512), `releaseOwnClosure` -> `parkClosure` (:1886, :1976), and `dropFrameClosures` (:4243) relies on that immediate destroy. In held mode each of these queues the cell instead (Step 1 Inc 1 destroy-path audit; none of them but `releaseOwnClosure` exists at `d74b8e9`, so step 1's facts paragraph predates them). `AsyncFunction` cells are queued like the Object family; Shape, VarRef, Scope and Context cells are freed at once by `releaseLast` (:771-774) and are never held uncounted. Count-zero tests that assume "count 0 means dead" get one line each in that audit: `js_async_functions.silk:71`, `js_heap_snapshot.silk:265, 530`, `js_gc.silk:5018` (`releaseWeak`).
- **String, Symbol, Rope, BigInt cells** can still be freed immediately by `Value.drop` paths without a runtime pointer. Therefore:
  1. Every live-across `Value` at a safepoint that may hold a string-family tag is **pinned** (`+1` before call, `-1` via `jitDisplaced` after call).
  2. **Outgoing call cells (`Step 4` UAF fix):** For any outgoing cell at a native call (the receiver cell `[rsp + 0]`, the callee cell `[rsp + 16]` when written, and every outgoing argument cell `[rsp + 32 + 16 i]`) whose static SSA type is `Value` (not `I32`, `F64`, `Bool`, `Ref`, `OptRef`) and which is not already pinned as live-across, the caller pins it across the call (`+1` if string-family tag before call, `-1` via `jitDisplaced` after call). All unpins MUST run immediately after the call return and **before** the post-call result/exception branch (preserving `rax:rdx`) so throws and deopt exits never leak pins. Calls passing only `I32`/`F64`/`Bool`/`Ref`/`OptRef` (e.g., `fib`, `tree-sum`, Richards, DeltaBlue, RayTrace, Crypto, NavierStokes) pay **zero** instructions.
  3. **Exit ordering (`Step 1` UAF fix):** `jitFrameExit` MUST execute in this strict order: (a) settle regions if active (Section 4), (b) materialize virtual objects (Section 5), (c) retain and write all locals, operands, **and all inlined-body activations**, (d) only *after* step (c) release old parameter cells via `releaseDeferred`, (e) run `Exit.fresh` drops.
- **Uniqueness (`rc == 1`) soundness rule (`Step 1` P0 audit):**
  - Holding cells during drains prevents destruction, **not** invalid in-place mutation of an Object-family cell whose heap `rc == 1` while an uncounted compiled frame also holds a reference to it.
  - Every engine `referenceCount == 1` mutation fast path on Object-family cells MUST check `table.safepoints == 0` (taking the safe clone/slow path while any optimized frame is suspended), OR be statically proven unreachable from uncounted compiled-frame values (Step 1 Inc 1 explicitly audits `js_shapes.ownShape`/`appendMetadata` and exempts shapes if compiled frames never hold Shape cells uncounted, avoiding unnecessary clones). The Step 0.5 audit (69 reads of the count at `774432d`) found these sites:
    - Guard needed (7): `js_for_in.takeParked`, `dropDirtyParked`, `quickStart` (`engine/src/js_for_in.silk:343, 361, 584`); `js_scopes.ownClosure` (`js_scopes.silk:302`, via `releaseScope` and `releaseOwnClosures`); `js_gc.soleClosureOf` (`js_gc.silk:4284`, via `dropFrameClosures`); `js_gc.releaseLeafCandidate` (:3573); `js_regexp_intrinsics_exec.refillResult` (:1549). These sit on interpreter paths and count against the interpreter budget.
    - Sound once every held-mode drain starts with `reconcile` (2): `js_gc.releaseDraining` and `releaseDrainingCold` (:3467, :3586).
    - Shape (9), the exemption to prove: `js_shapes` `trade` (:99), `prototypeCopyable` (:604, two reads; the second reads the prototype Object's count but mutates nothing), `ownShape` (:925, renews the version), `addKeyedProperty` (:1668, grows a keyed shape in place through `appendMetadata` without a new version: the proof must show no compiled guard proves a property absent under a keyed shape's version), `addUntransitionedAs` (:1682, two reads), and the "shared shape" tests in `js_constructor_ops.silk:201` and `js_construct_eval.silk:867`.
    - Other (6): VarRef (`js_property_mutations.silk:342`), Scope (`js_scopes.silk:262`, matters once `Ref` covers scope cells, 2.1), Context (`js_runtime_jobs.silk:137`), the collector's trial deletion (`js_gc.silk:141, 158`, covered by the hold in `collectCells`), runtime teardown (`js_gc.silk:5314`).
    - Not uniqueness (29 lines): decrement-if-above-one fast paths; sound exactly when their slow path `releaseLast` is held-mode aware (the first bullet of 2.2).
  - String-family `rc == 1` fast paths remain sound because every live compiled-frame string reference is pinned across safepoints (14 sites in `js_strings.silk` and the BigInt in-place paths `js_binary_operators.silk:178, 232`).
- **Reconcile reentrancy & drain assertion:**
  - `reconcile` asserts `phase == None` and a debug `reconciling == false` flag on entry so nested drains can never clobber `heldCells`.
  - Keep `require(count(value) == 0)` in `drainZeroFrom` and `drainDeferred` (`js_gc.silk:1846`) whenever not in held mode (so interpreter/baseline runs keep their double-queue detector); only allow `count != 0` revival skips in held mode. Held mode means `CompiledTable.heldScan` is set (step 1's `enterHeldMode`); there is no `heldMode` field.
- **Adopted owned results (`Step 1` perf check):**
  - Measure `jitDisplaced` invocation rate in `--jit-stats` during Step 1. If adopting newly returned owned values (`rc: 1 -> 0`) exceeds 1% of instructions on any benchmark, move native-to-native returns in Step 4 to uncounted Object returns (fresh returns queued with `mark = 1`, no drain, no `rc++`/`rc--`).

---

## 3. Code Relocations and Persistence Seam (Reconciles Steps 1, 2, 3, 4, 6)

- Step 1 MUST introduce `Emitter.link(kind, entity)` and `LinkTable` (`jit/src/link.silk`) from Increment 1. Emitting raw runtime shape versions, raw atom numbers, or positional inline-target symbols (`3k`, `3k+1`, `3k+2`) is forbidden in `x64_opt`.
- **Site records (reconciling Steps 2, 3, 6):**
  - Code data pages (`CodeMemory.allocateData`) hold mutable per-site records (`SiteRecord` for Step 2, the allocation site record `AllocSite` in `Function.allocSites` for Step 3, native call slots for Step 4).
  - On load of persisted code (Step 6), **Step 2 `SiteRecord.word` starts at `0`** (no runtime shape pointer is stored on disk; `SiteWord.version` is relocated via `LINK_SHAPE_VERSION`, and `jitLog` lazily fills and retains `record.word` on first hit).
  - **Step 3 `AllocSite`** relocates its shape via `LINK_SHAPE_REF` and template via `LINK_TEMPLATE`.
  - **Layout facts do NOT belong to shapes:** Step 2 proves in-cell storage on the object (`check.layout`), not via shape identity. Step 6's `materializeShape` only recreates prototype + property transitions, never layout-specific shapes.
- **Step 1 Inc 0 deletion rule:** When retiring the compiled-entry tier, move `loopHeaders`, `loopRegion`, and `osrMarkers` (`jit/src/ssa_translate.silk:3378, 3324, 572`) into `jit/src/ssa_loops.silk` instead of deleting them (required by Step 2/4 OSR). The tier's tests go with it: `AotCase` and `compiledCodeLoadsIntoAnotherRuntime` (`jit/src/jit_engine_tests.silk:598-677`).
- **Step 6 cache integrity & keying:**
  - Part A (profile/feedback persistence) ships before Part B (persisted native code).
  - Part B requires: private user-owned cache directory (`0700`, opened with `O_DIRECTORY | O_NOFOLLOW` + `fstat`, cache files opened via `openat(dirfd, name, O_NOFOLLOW)` + `fstat`), SHA-256/BLAKE3 checksum over header+sections, **content-hashed build-ID** embedded in the binary (not executable `stat` mtime/size), `FunctionKey` hashing strictness + function flags + `varRefCount` + `scopeSlots` + all constant payloads (refusing to persist functions with unhashable constants), W^X mapping, fail-closed fallback to compilation, and **per-function warm budget** (only functions present in the cache get `budget = 1`, never global `hotEntryBudget = 1`).

---

## 4. Inline Slots and Conditional Region Coalescing (Reconciles Steps 2 and 3)

1. **No engine object-layout split:** `ObjectData.slotList` + `inlineNode` stay unchanged. Step 2 lands `check.layout` alone first and measures.
2. **Conditional region coalescing (`check.word`):** Only implemented if Richards misses 1.15x V8 after Step 1 + `check.layout` (matching `plan-2026-11-30.md` §6 Step 2). If implemented:
   - **Strict R1 rule (fixing Step 2 soft-safepoint crash):** `ssa_regions` MUST treat **every safepoint (hard AND soft)** that can enter engine code (`equals`, `FIELD_STEPS`, element slow paths, `SERVICE_ALLOC`, `REFILL`) as requiring `settle` (or exclude any loop containing such a soft safepoint from tagging). In particular, `equals` (a helper call that may reach engine code; today's op exits rather than coerce, but the rule holds for any helper call) MUST settle and kill all `FACT_SHAPE` / `FACT_INCELL` / `FACT_TAGGED` facts on its slow path.
   - **Fresh-object state machine (reconciling Step 2 §14 and Step 3 §11):** Step 3's rule wins. Fresh objects allocated inline (`new.object`) are **never born tagged** (they have no snapshot to settle). Storing a fresh object into a `FACT_TAGGED` object ends ownership via a **`QUEUE` drop** (F4), so `settle` revives it if still reachable and `drainZero` frees it if overwritten before settle.

---

## 5. Fresh Allocation, Escape Analysis, and Exit Materialization (Reconciles Steps 3 and 5)

1. **`new.object` / `new.array` are soft safepoints (fixing Step 3 double-free):**
   - Because `SERVICE_ALLOC` can invoke `triggerGC -> reconcile` (which sets `mark = 1` on any live fresh object in the stack map), `ssa_fresh` MUST treat `new.object` and `new.array` as safepoints when deciding `tested` and `ALLOC_SHAPE_UNCOUNTED`.
   - Any fresh object live across a subsequent `new.object`/`new.array` MUST use a **`tested` `LOCAL` drop** (`rc == 0 && mark == 0`) and keep its shape counted.
2. **`LOCAL` drop and escape-analysis safety (`Step 3` fixes):**
   - `ssa_escape` AND `ssa_fresh`'s `LOCAL` whitelist allow **`equals` with k = 1 (`===`) only** (`jit/src/ssa.silk:145-147`), never abstract `equals` (`==`, a helper call that can reach engine code, attach a `WeakRef`, or grow `slotList` out of line).
   - When `observeFresh` is active, `SERVICE_ALLOC` MUST exit/deopt to baseline (never returning `2` into `LOCAL`-dropping code, which would violate Invariant A4, leak shape counts, or UAF); compiling under `observeFresh` emits `SERVICE_CONSTRUCT` / `QUEUE` drops instead of inline `LOCAL` drops.
3. **No collection during exit materialization (reconciling Steps 3 and 5):**
   - `jitFrameExit` runs while the exiting frame is unlinked and half-written; **no allocation during `jitFrameExit` may trigger `triggerGC` or `reconcile`**.
   - Step 5's `R8` (`RegExpResult` materialization at an exit) MUST use a dedicated non-collecting `buildResultForExit` (using `takeForExit` / non-GC string+array allocation, sharing the fatal-OOM fallback below) rather than calling ordinary `buildResult`.
4. **Recoverable exit-materialization OOM (fixing Step 3 semantic violation):**
   - `jitFrameExit` MUST NOT overwrite live virtual locals with `undefined` and resume execution in a JS `catch` block.
   - Instead, reserve a per-runtime emergency exit-materialization pool (bounded by `max_virtual_objects_per_exit = 64` cells, allocated with an owner kind `destroyObject` already frees (today `OWNER_POOLED` or `OWNER_UNPOOLED`, `engine/src/js_heap.silk:72-73`) or matched size-class metadata so `destroyObject` (`js_gc.silk:3705`) frees them safely, replenished at safe points); if even the reserve cannot satisfy materialization, abort the exit as an uncatchable fatal OOM (matching host OOM) rather than fabricating `undefined` for live JS objects.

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
- **Hand-written offsets (G1):** `engine/src/js_compiled.silk:93-143` hard-codes `DIRECT_*` byte offsets, checked only by `js_vm.directLayoutHolds` (`js_vm.silk:7680`). `DIRECT_RUNTIME_*` (byte 32 and bytes 4160 to 4200 into `RuntimeState`) serve only the compiled-entry tier's `directCall`; a field added to `RuntimeState` or `CompiledTable` ahead of them moves them silently. Step 1 Inc 0 deletes them before any such field is added. `DIRECT_OBJECT_CLASS` and `DIRECT_CLOSURE_*` are also read by frame-mode templates in `jit/src/x64_backend.silk` and duplicate `BaselineLayout` fields; `x64_opt` reads `BaselineLayout` only.

---

## 8. Facts about the ported code (Step 0.5)

Measured or read at `774432d` (release shell built from `ece792f`); evidence in `docs/jit/step05/`.

- **`polyFields` miss path (G2):** no JIT code probes `RuntimeState.polyFields` (`engine/src/js_core_types.silk:848`); a cached field site that misses calls `jitGetField` (`jit/src/jit_helpers.silk:207`). On DeltaBlue that is 1,038M instructions (15% of the run), 776M of them from `Plan.execute`'s `c.execute` read, which the recompile after two deopts left general. DeltaBlue's optimizer went from 561 to 787 ms whole-process CPU in the port. No gate owns this yet (memo, "For Julia").
- **Compiled-entry tier:** still fully present (`x64_lower.lowerFunction`, `lowerInlining`, `lowerOsr`; `jit_runtime.compileHeader` :1322; `ssa_translate.translateOsr` :2982; `ssa_liveness.savedAcross`; `CompiledTable.entries` to `handedOff`, `js_core_types.silk:2701-2715`; `engine/src/js_compiled_osr.silk`; shell flags `--jit`, `--jit-calls`). Step 1 Inc 0 deletes it under section 3's rule.
- **Richards:** 1,511M instructions in optimized code on the port against 1,445M on the branch (+4.6%). The Step 1 gate (650M) is absolute and does not move.
- **Code region:** `jit_runtime.CODE_BYTES` = 64 MB (`jit/src/jit_runtime.silk:83`), the `rel32` region of 6.2.
- **Names that exist today:** `HOW_STEP` 5, `HOW_STEPPED` 6 (already writes `undefined` back), `HOW_DECLINED` 1 (`jit/src/x64_frame_exit.silk`); `jitFrameExit` (:67); `FRAME_STOP` 0, `FRAME_BARE` 1, `FRAME_BARE_CONSTRUCT` 2; `SERVICE_CONSTRUCT` 4 (services end at `SERVICE_NEW` 12); `observeFresh` (`js_core_types.silk:604`); `hotEntryBudget` (:812); `drainZero` (`js_gc.silk:1769`); `triggerGC` (`js_runtime.silk:623`); `FACT_SHAPE` (`jit/src/ssa_shapes.silk:32`, facts are `u8`). Everything else this contract names is new work.

---

## Errata (Step 0.5 freeze, 30 November 2026)

Applied from the Step 0.5 contract audit (corrections of fact and renames to real symbols; no decision changed):

1. Header: the interpreter budget names its method (`v8bench.py --instructions`, `SILKJS_PREPARSE_THREADS=0`, cumulative, one-unit release engine); the reference commit is left to Julia.
2. 1.1: `site` and `link` are new `BaselineFrame` fields; what each holds.
3. 1.4: `prev` renamed `link`; `FRAME_UNLINK_ON_LEAVE` must not break the exact state compares (listed); `MARK_LEAVE` and `finish` exist already.
4. 1.5: `FRAME_BUILT_BIT` covers Step 4's native and OSR states only; the six engine callers of `build`.
5. 2.1: `Ref` is new too, not only `OptRef`; today's `Type`; where the `ENTRY_OPTREF_*` numbers go.
6. 2.2, first bullet: the ported engine's immediate Object frees outside the zero queue, which held mode must route through the queue; the other cell kinds; the count-zero assumptions.
7. 2.2, uniqueness: the audited site list replaces the example list.
8. 2.2, reconcile: `drainDeferred` keeps the same `require`; held mode defined as `heldScan` set.
9. 3: `AllocSiteRecord` renamed to step 3's `AllocSite`.
10. 3, Inc 0 rule: file pointers, and the AOT tests that go with the tier.
11. 4.2 and 5.2: `strict.equals` is `equals` with k = 1; why `equals` is a safepoint, stated for today's op.
12. 5.4: `OWNER_DIRECT` replaced by the owner kinds `destroyObject` frees today.
13. 7: the hand-written `DIRECT_*` offsets and the order that keeps them safe (G1).
14. 8 (new): facts about the ported code, including the `polyFields` miss path (G2).

Not applied, because each would change a decision rather than correct a fact (memo, "For Julia"): the interpreter budget's reference commit; the script number ranges of section 7; moving the OSR rules of 6.1 and the scope-cell audit of 2.1 from Step 4 to Step 2 with OSR; a slot in the exit order of 2.2.3 for a native frame's identity fill and widening (d) to every overwritten cell of an OSR frame; the encoding of `FRAME_UNLINK_ON_LEAVE`; rbp-relative stack-map offsets.

Corrected when the Step 0.5 memo was verified (pointers only): `BaselineFrame` is at `js_baseline.silk:179`, `bare` at :174 and the built states at :162-172 (each was one line late); the AOT tests run to `jit_engine_tests.silk:677`; `DIRECT_RUNTIME_OBSERVE` (byte 32) is one of the `DIRECT_RUNTIME_*` offsets of section 7.
