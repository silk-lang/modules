# Step 4: native calls, on-stack replacement into optimized code, no permanent refusals

> **Reconciled (30 Nov 2026):** Governed by [`00-runtime-abi-contract.md`](00-runtime-abi-contract.md). Key updates applied from Round 1 council review: (1) Step 4's frame layout and safepoint block inside `BaselineFrame` are adopted in **Step 1** from day 1; (2) known local functions, own scopes, and baseline-to-optimized OSR move forward to **Step 2**; (3) **deferred out of this milestone**: generators, async functions, derived class constructors, and mapped `arguments` (0% Octane weight); (4) outgoing arguments whose static SSA type is `Value` (not `I32`/`F64`/`Bool`/`Ref`/`OptRef`) are pinned around native calls so borrowed string-family args cannot UAF; (5) fixed `returnSlot == 0` null-dereference in `jitMaterialize`, `HOW_STEP` cell ownership on `FRAME_OSR`, `HOW_DECLINED` backoff cap, and CET-safe return fallback; (6) `fib` gate corrected to `635,621` source calls (<= 1.15x V8, ~5.5 ns/call) and scope-cell zero-queue audit required before widening `Ref` to scopes.

Implementation design for step 4 of `silkjs/docs/jit/plan-2026-11-30.md`. Paths are relative to
`silkjs/modules/` in `silk-lang/modules` (the same files are under `modules/` on the lib-silkjs JIT
branch `claude/project-thread-4okpcj` at `d74b8e9`, which is what this design was read against).
It builds on the step 1 design (`step1-register-backend.md`: `x64_opt.silk`, `x64_ra.silk`,
`x64_safepoints.silk`, `x64_frame.silk`, uncounted frames, stack maps, held mode, the retired
compiled-entry tier), the step 2 design (code data pages from `CodeMemory.allocateData`) and the
step 3 design (receiver-made calls, fresh objects).

Gate of the step, on the evidence harness (`silkjs/docs/jit/2026-11-30-evidence/`):

- `model/calls.js`: `fib` 4.5 ns per call or less, tree method call 12.0 ns or less.
- NavierStokes: 95% or more of the run's instructions in optimized code (callgrind,
  `tools/breakdown.py`, category `code:opt`), against 0.0% today.
- DeltaBlue, EarleyBoyer and Splay steady state at or under V8's, measured in the same session.
- `optimize-refused 0` and `baseline-refused 0` on the eight benchmarks; differential and JIT
  tests pass; interpreter instructions within 0.5%.

## 0. Decisions in short

1. **Optimized code calls optimized code natively.** Arguments go in the caller's outgoing area at
   the bottom of its frame, the callee closure in rdi, the argument count in edx, and the call is
   one `call [rip + slot]` through the callee's table slot. The callee's prologue is 8
   instructions and its epilogue 2. No stub, no record filled, no count taken.
2. **The interpreter-format frame exists only when someone looks.** A native frame reserves the
   function's whole baseline frame (record, cells, scope) at baseline's own rbp offsets but writes
   only its state word and its function. When the engine walks frames (`js_baseline.build`), the
   jit's materializer fills the record from the call site's record (function, receiver,
   arguments, bytecode position, inlined bodies). When the frame resumes, a return address that
   the materializer redirected takes it off the frame chain again. No check is added to any call
   path for this.
3. **Deopt converts the exiting frame in place.** An exit fills the record, writes the cells and
   jumps into baseline code in the same frame, as today. Callers of that frame do not notice:
   every entry returns `rax:rdx` with the Exception tag for a throw. Nothing is ever deoptimized
   lazily, because optimized code takes no assumption that is not tested where it is used.
4. **Bridges, not shims in the language.** Baseline code reaches optimized code through a generic
   entry that copies its arguments into a native call; optimized code reaches baseline-only
   functions through a per-function native entry in their baseline code. Both are frames the
   walkers know (`FRAME_BRIDGE`).
5. **On-stack replacement from baseline back edges.** A new per-function count of loop turns in
   baseline code calls `TIER_LOOP`, which compiles the function and an OSR artefact for the loop
   header, and baseline code jumps into it on its own frame. The artefact reads the frame's cells
   at entry and leaves them owning their values; it returns through the baseline leave tail.
6. **No refusal is permanent.** Known local functions and functions with their own scope compile
   (NavierStokes, EarleyBoyer and RegExp refuse 50 functions today for this alone); every
   translator refusal becomes a template, a step or an always-taken exit; the functions baseline
   refuses (captured variables, derived constructors, generators and async functions) get
   baseline code and reach optimized code through steps and OSR.

## 1. Where the code is today

Facts the design rests on, read on the JIT branch and measured with `~/bin/sjs-base` (release,
`--jit-opt=20 --jit-threshold=20`).

**Calls.** `x64_backend.callOnFrame` lends the callee, receiver and arguments to the interpreter's
operand cells of the frame and calls `STUB_CALL_KEEP` or `STUB_CALL_METHOD_KEEP`
(`jit/src/baseline.silk`, stub index 31 and 32). The stub publishes the pc, tests that the callee
is a bytecode closure with baseline code, pushes three words and calls
`table[FunctionBytecode.baseline - 1]`. The callee's prologue (`x64_backend.enter`, or
`STUB_PROLOGUE` when it copies its arguments) stores code, state, function (two words), receiver
(two words), argv, argc, argumentsData and the caller's rbx into its `BaselineFrame` record and
writes every local undefined. The return compares the state, restores rbx and pops. Baseline
measured 63 instructions per call this way (`docs/jit/baseline.md`, "Where a call's 63
instructions go"); optimized code adds the lending of its slots. The evidence measured 8.44 ns per
`fib` call against V8's 4.53 and 33.57 ns per method call against 11.76. In EarleyBoyer the
optimized code's `(prologue)`, `call`, `call.arg` and `return` are 26.6% of its 5.58G
instructions, and `vm-calls/frames` is 33.7% of the run (19% of it `baselineConstruct`, step 3's).

**Calls inside inlined bodies.** `x64_backend.callInBody` writes a `FRAME_BARE_INLINED` record per
body around the call (`bodyRecords`: function, receiver, pc, frame pointer word) before every call
and takes them off afterwards (`bodyRecordsOff`). Polls inside bodies do the same.

**Frames.** A baseline frame is `[rbp - R, rbp)` record (`js_baseline.BaselineFrame`, its last word
the state), cells below it, the own scope below the cells. States (`js_baseline.silk`):
`FRAME_STOP 0` (the entry stub's two zero words), `FRAME_BARE 1`, `FRAME_BARE_CONSTRUCT 2`,
`FRAME_BUILT 3`, `FRAME_BUILT_CONSTRUCT 4`, `FRAME_BARE_INLINED 5`, `FRAME_BUILT_INLINED 6`.
`js_baseline.build(runtime, record)` walks from a record outwards through the saved rbp words,
completes each bare frame (its `StackFrame` from the record and cells) and links it, and stops at
the first frame that is not bare. Every `SERVICE_*` request but the light ones (`QUICK`, `CONCAT`,
`ARRAY`, `NEW`, `SCOPE`) builds first (`js_vm.baselineHeavy`). A built frame stays linked until it
returns. Readers of the chain: `js_backtrace` (Error stacks), `js_cpu_profile` and the allocation
profile (sampled through services, which build first), `js_arguments` (the mapped arguments
object), `js_function_intrinsics_support.activeFunction`, the debugger.

**The code table.** `CompiledTable.baseline` has `TABLE_WORDS = 3` words per linked function:
plain entry, construct entry, resume entry. `FunctionBytecode.baseline = 3 index + 1`.
`compileOptimized` relinks words 0 and 1 to optimized code (`js_baseline.relink`). The table is
allocated by the jit (`jit.baselineTable`), not in code memory.

**On-stack replacement.** The interpreter moves a running activation into baseline code at a
back-edge poll (`js_vm.baselineLoop`, the baseline resume entry, `SERVICE_RESUME`). Nothing moves
a baseline activation into optimized code. Baseline back edges of a function count its
`hotness` down to a floor, so a function entered once and looping is optimized at its next
entry (`baseline.silk`, `S_BACK_EDGE`). The compiled-entry tier's OSR (`js_compiled_osr`,
`translateOsr`, `lowerOsr`) is deleted by step 1's increment 0; its bytecode analyses
(`loopHeaders`, `loopRegion`, `osrMarkers` in `ssa_translate.silk`) are what this step reuses.

**Refusals**, from one run of each benchmark (`--jit-dump --jit-stats`):

| Benchmark | Optimized | Refused | Reasons |
| --- | ---: | ---: | --- |
| NavierStokes | 3 | 8 | all "a scope of its own, or a known local function" (`jit_runtime.compileOptimized`: `shape.scoped \|\| shape.known`): `lin_solve`, `set_bnd`, `advect`, `project` and the rest are known local functions of `FluidField` that read `width`, `height`, `rowSize` through the scope chain |
| EarleyBoyer | 34 | 29 | 25 scoped or known; "too many call arguments" (`MAX_ARGUMENTS = 8`); "a fused read of a lazy arguments object: get_loc_el8"; "a borrow used after its root was consumed"; "a boolean operand of arithmetic: strict_neq" |
| RegExp | 16 | 13 | all scoped or known |
| Splay | 44 | 1 | "too many operands for a generic instruction: array_from" |
| RayTrace | 133 | 1 | "% of doubles (fmod): mod" |
| Crypto | 165 | 1 | "% of doubles (fmod): mod" |
| Richards, DeltaBlue | | 0 | |

Baseline refuses none of the functions of the eight benchmarks. In general it refuses functions of
another kind (generators, async functions), functions with captured variables
(`varRefCount != 0`) and derived class constructors (`baseline.compile`, `shape.plain`).

## 2. The native calling convention

### 2.1 Registers and stack at a native call

| What | Where | Who writes it |
| --- | --- | --- |
| The callee's closure (an Object cell); for a known local function the scope it runs in | rdi | caller |
| The argument count passed | edx | caller |
| The receiver | `[rsp + 0]`, 16 bytes, always written in full (a plain call: the canonical undefined, two stores of immediates) | caller |
| The callee value | `[rsp + 16]`, 16 bytes, written only on the caller's general path (2.5) | caller, rarely |
| Argument i, for i below max(argc, the callee's declared count) | `[rsp + 32 + 16 i]` | caller: a direct call pads missing declared arguments with undefined; a dynamic call whose callee declares more than it passes goes through the generic entry instead (2.5) |
| r12 (BaselineEnv), r13 (runtime header), rbp, rsp | preserved | |
| Every other register | clobbered | |
| Result | rax:rdx (tag word, payload); the Exception tag means it threw and the exception is pending | callee |

rsp is 16-aligned at the call, so the callee's rbp is 16-aligned. The caller keeps its outgoing
area unchanged until the call returns and names it in the call site's map (`MAP_VALUE` entries,
step 1), so the callee may borrow the cells for the whole call, including after it deoptimized
into baseline code (baseline borrows its caller's argument cells the same way).

Why arguments on the stack and not in registers: a frame must be materializable at any call it
makes, and `StackFrame.arguments` must point at sixteen-byte cells. The cells are written once by
the caller (two stores per tagged argument, one for a known tag with a constant payload) and read
by the callee at fixed rbp offsets that need no register. V8 passes JavaScript arguments on the
stack for the same reason.

Why edx always: a callee that reads `arguments` or a rest parameter needs the count passed, and the
bridges into baseline code need it for `rdx`. One `mov edx, imm32` per call is cheaper than a
second calling convention.

Why the receiver in full: a baseline function reached through its native entry (5.2) copies the
cell into `StackFrame.thisValue`, which the collector and `sameValueBits` read as a whole. A cell
left unwritten would hand them stack garbage. Two stores of immediates per plain call buy that no
reader ever has to know who wrote the cell.

Native entries never test the argument count: every native call provides at least the callee's
declared number of argument cells (invariant N9 below).

### 2.2 A native frame

```
[rbp + 48 + 16 i]   argument i                      (the caller's outgoing area)
[rbp + 32]          the callee cell                  (caller's general path only)
[rbp + 16]          receiver
[rbp + 8]           return address
[rbp]               the caller's rbp
[rbp - R, rbp)      BaselineFrame record             R = js_baseline.recordBytes()
                      state (last word)              written by the prologue
                      frame.currentFunction          written by the prologue
                      scope                          written by the prologue of a known local function
                      site, link                     the safepoint block (step 1), while calling out
                      resume                         while the frame is built (3.6)
                      everything else                written by the materializer, an exit or a step
[rbp - R - C, rbp - R)   the function's cells: own argument copies, locals, operand stack
                         (C = 16 (arguments + locals + stack), exactly baseline's offsets, Plan.of)
below                 the own scope's header and slots (functions with scopeSlots != 0), as baseline's
below                 step 1's area: home slots, the inline body records area (bodyAt), leaveAt, realm word
[rsp, rsp + O)        outgoing area: receiver, callee cell, arguments (O = 32 + 16 max outgoing count)
```

The record and cells are reserved, not written: reserving them is a larger `sub rsp`. They are
what makes deopt in place possible (section 4). `BaselineFrame` gains three words (engine,
`js_baseline.silk`): `site` and `link` (the safepoint block of step 1, which moves into the record
so it is at one fixed offset in every kind of frame) and `resume` (3.6). Baseline frames do not use
them.

Step 1's frame layout (its section 6.8) changes in two ways: the outgoing area is at the bottom of
the frame, and the safepoint block is the record's `site` and `link`.

### 2.3 Entries and the table

`TABLE_WORDS` becomes 5 (engine, `js_baseline.silk`); `FunctionBytecode.baseline = 5 index + 1`.

| Word | Function with baseline code only | Function with optimized code |
| --- | --- | --- |
| 0 plain (baseline ABI) | baseline code | optimized code's generic entry (5.1) |
| 1 construct (baseline ABI) | baseline construct entry | optimized code's generic construct entry |
| 2 resume | baseline resume entry or null | the same |
| 3 native | the native entry of its baseline code (5.2) | optimized code's native entry |
| 4 native construct | the native construct entry of its baseline code | optimized code's native construct entry |

`js_baseline.link(runtime, bytecode, index, code, construct, resume, native, nativeConstruct)` and
`js_baseline.relink(runtime, baseline, code, construct, native, nativeConstruct)`: every argument
required. Unlinking optimized code (`jit_runtime.noteLeft`) relinks all four to the baseline
code's.

The table moves into code memory (`CodeMemory.allocateData`, step 2's): the region is 64 MB
(`jit_runtime.CODE_BYTES`), so every slot is in reach of a RIP-relative operand and a direct call is
`call [rip + slot_k]`. The slot's address is a symbol of the code (`SYMBOL_NATIVE_SLOT` per call
target, resolved when the code is placed), so code still holds no absolute address (step 6).

### 2.4 Prologue and epilogue

Native entry of a function that is neither known nor scoped:

```
push rbp
mov  rbp, rsp
sub  rsp, F                                ; F: frame bytes; rsp stays 16-aligned
mov  qword [rbp - 8], FRAME_NATIVE         ; state
mov  qword [rbp + CF], OBJECT_TAG          ; record.frame.currentFunction, tag word
mov  [rbp + CF + 8], rdi                   ; and the closure
cmp  rsp, [r13 + STACK_LIMIT]
jb   overflow                              ; 4.4
...
leave                                      ; result in rax:rdx
ret
```

The native construct entry is the same with `FRAME_NATIVE_CONSTRUCT` (`new.target` is the function,
as for baseline's construct entry; the caller applies the result rule, as today).

A known local function stores `FUNCTION_BYTECODE_TAG` and its own bytecode (a code data word,
`mov r11, [rip + self]`) as its function, and rdi into `record.scope`: two instructions more. A
function with its own scope then calls `jitBeginScope(record, edx)` (`jit/src/jit_frames.silk`,
not a safepoint: it fills argv, argc and argumentsData from the native layout and calls the
engine's `js_baseline.beginScope`, which neither runs code nor frees), and before `leave` ends
its scope: releasing the slots inline when `record.scope` is still the frame's own storage,
`SERVICE_SCOPE` (a call out) when a closure moved it to the heap, as baseline's leave tail does.

Why the function is written at entry: services read `record.frame.currentFunction` before they
build (`js_vm.baselineLight` finds the realm with it, `x64_frame.ownFrame` builds a CompiledFrame
for helpers from it, `cellsOf` needs it). Two stores at entry keep every reader as it is.

### 2.5 Calls

Three lowerings of a call, chosen by the translator (6.1):

**Direct** (`call.direct t`: the target bytecode is known and guarded, or is a known local
function). The template:

```
; call.arg values already in [rsp + 32 + 16 i]; receiver in [rsp]
mov  edx, argc
mov  rdi, closure                          ; or the scope for a known local function; often already there
call [rip + slot_t]                        ; word 3 (or 4) of the target
cmp  al, INT_TAG / cmp al, EXCEPTION_TAG   ; the result's test, by the representation wanted
jne/je exit_k
```

It is a hard safepoint (step 1: values live across it are in their home slots, the map names
them and the outgoing cells, tagged values that may be heap are pinned), but it **does not link**:
the frame is found through the return address (section 3). It has a call-site record (3.2).

**Dynamic** (`call` with no target: a megamorphic site, a site that left before):

```
cmp  tag, OBJECT_TAG ; jne general          ; skipped when the callee is a ref
cmp  word [f + CLASS_ID], BYTECODE_FUNCTION ; jne general
mov  r11, [f + CLOSURE_BYTECODE]
mov  eax, [r11 + BASELINE]                  ; 5 index + 1
test eax, eax ; jz general
cmp  word [r11 + ARGUMENT_COUNT], argc ; ja padded   ; the callee declares more than is passed
lea  r10, [rip + table]
mov  rdi, f ; mov edx, argc
call [r10 + rax * 8 + 16]                   ; word 3: 8 (5 index + 1 - 1 + 3) = 8 baseline + 16
```

Native entries of baseline-only functions exist (5.2), so this reaches every function with
baseline code. `general` and `padded` are out of line. `padded` calls word 0 (the generic entry of
optimized code, or baseline code) with baseline's registers (`rsi = rsp + 32`, `rdx = argc`,
`rcx:r8` the receiver, r11, rdi) as a call out with step 1's link, since word 0 may be baseline
code: the generic entry and baseline's prologue both pad by themselves.

**General** (the callee has no baseline code, is a native function, a bound function, a proxy, or
anything else): out of line, a call out through `x64_safepoints.call` (step 1's linking protocol)
to `SERVICE_CALL` with `base` = the outgoing callee cell (written now), `CALL_METHOD` when there is
a receiver, `CALL_NATIVE` for a native function (the frameless native path baseline uses). The
result is the record's `result`. `CALL_RETARGET` (`f.call(x, ...)` of a function with baseline
code) shifts the outgoing arguments one cell down and goes to the dynamic path with `f` and `x`.
Constructs (`SERVICE_CONSTRUCT`, layout `[f][new.target][args]`) copy into a temporary area below
rsp for the service. Step 5 replaces the native function case with direct builtin calls.

Calls out of native code (services, stubs that reach services, helpers, the poll's slow path,
steps, `REFILL` and `jitDisplaced` excepted) keep step 1's protocol unchanged except that the block
is `record.site`/`record.link` and `site` points at the call site's record (3.2), which holds the
map. Nothing is added after the call.

### 2.6 Return and exceptions

Every entry (native, native construct, generic, generic construct, baseline, OSR) returns rax:rdx,
the Exception tag meaning "threw, the exception is pending". A caller's test after a direct call
is the representation check it needs anyway: `cmp al, INT_TAG; jne exit` when it unboxes the
result as an i32 (an exception tag fails it too, and the exit's stub tells the two apart:
`HOW_CALL_THREW` for the Exception tag, `HOW_DEOPT` otherwise), `cmp al, EXCEPTION_TAG; je exit`
for a tagged result. There is no unwinding through machine frames.

### 2.7 What a call costs

| Part | Today (frame mode) | Native |
| --- | ---: | ---: |
| Caller: lend callee, receiver and arguments to operand cells | 6 + 2 per argument | receiver 2, 2 per argument |
| Caller: stub (checks, pc, push, table call, pop, result) | about 25 | `mov edx`, `mov rdi`, `call`: 3 |
| Callee prologue | 17 (more when it copies arguments) | 8 |
| Callee leave | 13 | 2 |
| Caller: result test and store | 4 | 2 |
| Total for one argument | about 70 | about 19 |

`fib(n)`, counted the way `calls.js` counts (per invocation), is estimated at about 32
instructions per invocation without self-inlining (every invocation pays the protocol, the
callee test of the global `fib`, the spills of `n` and of the first result) and about 23 with one
level of self-inlining (6.3), where about half the invocations are inlined bodies. At the
evidence's 2.1 GHz and an IPC near 3 that is 5.1 ns and 3.7 ns. The gate depends on 6.3's choice;
section 11 says how it is measured.

## 3. Frames on demand

### 3.1 States and invariants

New states (`js_baseline.silk`), chosen so that built = bare | `FRAME_BUILT_BIT` (0x10) for the
native kinds:

| State | Value | Meaning |
| --- | ---: | --- |
| `FRAME_BRIDGE` | 7 | A bridge frame (5.1, 5.2): no activation; walks pass over it |
| `FRAME_NATIVE` | 8 | A native frame, record not filled |
| `FRAME_NATIVE_CONSTRUCT` | 9 | The same, entered through the native construct entry |
| `FRAME_OSR` | 10 | A baseline frame running an OSR artefact: record filled but `currentPc` |
| `FRAME_BUILT_NATIVE`, `_CONSTRUCT`, `FRAME_BUILT_OSR` | 0x18, 0x19, 0x1a | Materialized and linked |

`FRAME_BARE_INLINED` (5) goes: inlined bodies' records are only ever materialized, so they are
built at once (`FRAME_BUILT_INLINED`, 6).

Invariants:

- **N1 (identity).** A native frame's state word and function are written before any instruction
  that can call out, exit or be walked.
- **N2 (built only while suspended).** A native or OSR frame is linked into
  `RuntimeState.currentStackFrame` only while it is suspended in a call. Whatever resumes a built
  frame goes through the resume stub first (3.6), which unlinks it.
- **N3 (walkable).** Whenever engine code runs, the innermost native frame of every run of
  adjacent native frames is linked in the safepoint chain (it called out), or the bridge it
  called is (5.2), and every other native frame of the run is reached from it through return
  addresses of native call sites.
- **N4 (call sites).** Every call a native or OSR frame makes, native or out, has a call-site
  record keyed by its return address: map, exit, bytecode position, argument count, kind.
- **N5 (one return convention).** 2.6, for every entry. A frame may change tier while its callers
  are suspended in it.
- **N6 (exit in place).** The reserved area of a native frame is the function's baseline frame at
  baseline's offsets; an exit fills it and continues in baseline code in the same frame.
- **N7 (lent arguments).** The outgoing area of a call is unchanged and named in the call's map
  until the call returns.
- **N8 (no code dependencies).** Optimized code tests every assumption where it uses it (shape and
  callee guards, watch bits, the step 2 site words). No event invalidates a suspended frame's code,
  so no frame is ever deoptimized while suspended.
- **N9 (argument cells).** Every native call provides the receiver cell in full and at least the
  callee's declared number of argument cells; `edx` is the number passed.

### 3.2 Call-site records and the code index

`jit/src/x64_callsites.silk` (new). Each optimized or OSR code body ends (after step 1's exit
tables and maps) with a sorted array of records, one per call it makes:

```
struct CallSite {         // 24 bytes, in the code bytes, RIP-relative offsets only
  ret: u32                // return address - code start
  pc: u32                 // bytecode offset of the call instruction (inlined: the outermost call's)
  exit: u32               // offset of the call's exit record (jit_exit_state): state before the
                          // call, with its ExitFrames for inlined bodies
  map: u32                // offset of the step 1 map record
  argc: u16               // arguments passed (native calls); BRIDGE: read from the bridge frame
  flags: u8               // NATIVE, OUT, BRIDGE (the generic entry's call), CONSTRUCT, METHOD
  rspDelta: u8            // 16-byte units rsp is below rbp - F at this call (a step's dump area,
                          // a construct's temporary area), so the return slot is known
}
```

`CodeInfo { start, end, kind: NATIVE | OSR, bytecode, frameBytes, sites, siteCount }` is appended to
`jit.codeIndex` (sorted by start; code is never freed) when code is placed. `codeAt(address)`
and `siteAt(returnAddress)` are two binary searches. They run only on slow paths (walks, exits,
materialization).

A return address equal to the resume stub (3.6) is translated first: the real one is the
`resume` word of the frame it returns into (`realReturn(slot)`).

Golden text form (`--jit-dump`, tests): `cs3 ret+0x41 pc 27 argc 2 native map [ref home 48]
exit e5 frames 1`.

### 3.3 The walk

`jit/src/jit_frames.silk` (new) holds the one walker that `jitHeld` (step 1's scan) and the
materializer share:

```
fn eachNativeFrame(runtime, visit):
  for block in CompiledTable.safepoints chain (via link):
    fp = the frame pointer of the record that holds the block (the block's address minus the
         record offset of `site`, plus R)
    if block.site != 0: visit(fp, site(block.site))          // the frame that called out
    loop:
      ret = realReturn(fp + 8)
      s = siteAt(ret)
      if s == none or s.flags & BRIDGE: break                // the caller is not native code
      fp = read(fp)                                          // the caller's frame
      visit(fp, s)
```

A bridge's block (5.2) has `site == 0`: the bridge itself is not visited and the walk starts at
its caller. `jitHeld` visits with the map; homes are rbp-relative (`CodeInfo.frameBytes` gives the
spill base).

### 3.4 Materializing a frame

`export "C" fn jitMaterialize(runtime, record, returnSlot, out: *mut [2]usize)`, set at runtime
setup as `CompiledTable.materialize` (engine, `js_core_types.silk`; the engine calls it through
the pointer and never imports the jit). `returnSlot` is the stack address holding the return
address that resumes this frame: for the frame that called out, the address the site gives
(`rbp - F - 16 rspDelta - 8`); for an outer frame, `innerFp + 8`.

1. `s = (returnSlot == 0) ? site(record.site) : siteAt(realReturn(returnSlot))`; `info = codeAt(s)`.
2. Identity, for `FRAME_NATIVE` and `FRAME_NATIVE_CONSTRUCT` (an OSR frame already has it):
   `thisValue` from `[fp + 16]` (an undefined tag is written as `ValueBits.Undefined`), `argv` and
   `argumentsData` `fp + 48`, `argc` from the caller's call site (`siteAt(realReturn(fp + 8)).argc`,
   or the bridge frame's word when that site is a `BRIDGE`), `code` from `info.bytecode`,
   `newTarget` the function for a construct frame, `debuggerId` 0, `asyncOwner` null,
   `arguments.count` argc, `locals` and `stack` counts 0, `varRefs` count 0, `mode`,
   `stackPointer = NO_SP`, as `build`'s inlined branch does.
3. `currentPc = s.pc + 1` (the bytecode offset after the call, as the call stub publishes);
   for an `OUT` site that is not a call (a helper's slow path, a poll), `s.pc`.
4. The inlined bodies of `s.exit` (its `ExitFrame`s, outermost first): a record each in the body
   area (`bodyAt + n (R + 16)`, as `bodyRecords` lays them out today), with the body's closure and
   receiver read from the places the exit record names (home slots: at a call every live value is
   in its home), `currentPc` the body's call + 1 (the innermost: `s`'s call), state
   `FRAME_BUILT_INLINED`, previous links from inner to outer, the outermost body's previous the
   function's record.
5. State `|= FRAME_BUILT_BIT`. Redirect: **only when `returnSlot != 0`**, `record.resume =
   read(returnSlot); write(returnSlot, STUB_RESUME_BUILT)`. When `returnSlot == 0` (the innermost
   frame that entered the engine service or helper calling `build`), `jitMaterialize` writes
   nothing to `returnSlot`; **every** engine entry that can call `js_baseline.build(runtime,
   record)` checks `FRAME_BUILT_BIT` and unbuilds the frame before returning to JIT code. When
   Intel CET shadow stack is active, **native-to-native calls are disabled** (falling back to
   baseline-stub calls so neither return-address patching nor flag-clobbering post-call checks are
   needed).
6. `out[0]` = the innermost record (a body's or the function's), `out[1]` = the function's.

It allocates nothing on the JS heap, takes no counts (the frame holds what it names: `currentFunction`
and `thisValue` are borrowed in every built frame) and runs no code.

### 3.5 `build` (engine, `js_baseline.silk`)

The loop learns three things:

- `FRAME_BRIDGE`: passed over; the walk goes on with its caller and links nothing for it.
- A native bare state (8, 9, 10): `CompiledTable.materialize(runtime, record, returnSlot, &out)`.
  The frame inner to it (the previous iteration's) gets `previous = out[0]`; `out[1]`'s previous is
  set like any completed frame's. For the record `build` was called with, `returnSlot` is 0 and the
  materializer takes the site from `record.site`.
- A native built state: stop, as at any built frame.

`materialize` is required: `build` traps on a native state when it is null (no shim: only a jit
that registered a materializer can have placed native frames).

The walk keeps one more variable, the previous iteration's frame pointer, for `returnSlot =
innerFp + 8`. Baseline-only runs see no change. The interpreter never calls `build`.

### 3.6 Unbuilding: the resume stub

A built native frame is suspended at exactly one return address: the one in `returnSlot`, which
the materializer redirected to `STUB_RESUME_BUILT` (a jit stub, `jit/src/baseline.silk` stub list).
Whatever the frame was suspended in (a native callee, a bridge, a service, a stub) returns there
when it is done, with rbp the frame's (callee-saved or restored by `leave`):

```
STUB_RESUME_BUILT:
  pushfq ; push rax, rcx, rdx, rsi, rdi, r8, r9, r10, r11   ; stubs answer in flags and in ecx
  sub rsp, 24 ; movsd [rsp], xmm0                            ; alignment, and xmm0
  mov rdi, r13 ; mov rsi, rbp
  call jitResumeBuilt                                        ; answers the real return address
  mov r11, rax ; restore xmm0, the registers and the flags
  jmp r11
```

`jitResumeBuilt(runtime, fp)` (`jit_frames.silk`, not a safepoint: it neither frees nor runs code):
`state &= ~FRAME_BUILT_BIT`; `currentStackFrame = record.frame.previous` (the function's own record:
its bodies' records were inner to it); answers and clears `record.resume`. In dev builds it checks
that the chain head was the frame's innermost record.

Why this and not a check after calls: suspended frames keep accurate records (their call site does
not change while they wait), so a later `build` stops at them as it stops at built baseline frames,
and the cost of building stays amortized O(1) per frame, as today. EarleyBoyer makes 530,000 heavy
service requests per run from deep recursion; rebuilding the native run at each would be quadratic.
And no call path gains an instruction: only frames that were built pay, once, on resume.

Steps and exits make the frame a baseline frame for a while (section 4); `jitFrameExit`'s
`HOW_STEPPED` takes it off the chain itself if the step built it and sets `FRAME_NATIVE` again.

### 3.7 What readers of the chain get

| Reader | Gets from a materialized frame |
| --- | --- |
| `Error.stack`, `js_backtrace` | function and `currentPc` of the frame and of every inlined body, in order |
| CPU and allocation profiles | the same, through a service that builds |
| `arguments` objects, `activeFunction` | function, receiver, argv and argc (materializing for a step converts the frame first, section 4) |
| the debugger | function, pc, receiver; locals show no values (count 0), as optimized frames' undefined cells do today. Observation turning on at a poll still exits the polling frame to the interpreter; suspended frames finish in their tier, as baseline and frame-mode frames do today |

## 4. Exits and deopt

### 4.1 Exit in place

`x64_frame_exit.jitFrameExit` gains a first step for a native frame: fill the identity as 3.4 steps
2 and 3 do (no linking, no redirect), set `argumentsData` to the frame's own argument cells when the
function copies its arguments (`!borrowsArguments` or argc below the declared count, as
`STUB_PROLOGUE` decides) and copy the incoming arguments into them with a count each, set
`spare = 0` and the state `FRAME_BARE` (`FRAME_BARE_CONSTRUCT`). The rest is today's: locals,
operands and written parameters from the places the exit record names, inlined bodies' `Inlined`
records and `SERVICE_INLINED`, then the baseline `moved` or `finish` tail with rsp reset to
baseline's frame size. The frame is a baseline frame from then on, with the same rbp, the same
return address and the same incoming area.

For an OSR frame (`FRAME_OSR`) the identity is already there, and the cells still own the values
they held at entry (7.3): each cell an exit writes drops its old value after the new one has its
count (the third pass that today drops old parameter values does it for locals and operands too).
Then the state is `FRAME_BARE`.

### 4.2 The callers of a deoptimized frame

Its caller is suspended at a native call with the frame's return address. The frame now returns
from baseline's leave tail with rax:rdx; the caller tests the result as it would have (N5). Its
leave tail restores rbx from `spare`, which no native caller reads; a generic entry bridge restores
the baseline caller's rbx itself (5.1). The caller's outgoing cells stayed valid and named (N7), so
the baseline frame's borrowed arguments are alive.

### 4.3 Why nothing is deoptimized lazily

N8: every fact optimized code relies on is tested where it is used. Shape facts die at calls (step
1's `ssa_shapes` rule, unchanged), known methods test the holder's watch bit at each read, exact
targets compare the closure, step 2's site words are settled at every safepoint. A frame that
resumes after a call therefore needs nothing re-checked. The rule that keeps it so, stated in
`docs/jit/native-calls.md`: no change may make optimized code depend on a condition it does not
test after the last safepoint before the use. A future code dependency (constant globals, for
instance) needs lazy deopt designed first.

### 4.4 Stack overflow

The native prologue's overflow path pops its frame (`mov rsp, rbp; pop rbp`) and jumps to the
function's native entry in its baseline code (5.2), a bridge that calls the baseline entry, whose
own check reports `SERVICE_OVERFLOW` with the callers built. The RangeError comes back as an
Exception tag. Native frames are larger than baseline frames, so overflow comes at a smaller
depth; the scripts check only that it is a RangeError and that the program recovers.

## 5. Baseline and optimized code calling each other

### 5.1 Baseline to optimized: the generic entry

Words 0 and 1 of an optimized function are entries in its own code that take baseline's ABI (rdi,
r11 bytecode, rsi argv, rdx argc, rcx:r8 receiver; keeps rbx, rbp, r12, r13):

```
push rbp ; mov rbp, rsp ; sub rsp, 32
mov  qword [rbp - 8], FRAME_BRIDGE
mov  [rbp - 16], rbx ; mov [rbp - 24], rdx            ; the caller's rbx; argc for the materializer
n = declared count, or max(rdx, declared) for a function that reads arguments (then sub rsp at run time)
sub  rsp, 32 + 16 n (16-aligned)
mov  [rsp], rcx ; mov [rsp + 8], r8                    ; receiver
copy argument i < min(rdx, n) from [rsi + 16 i]; undefined for i in [rdx, declared)
call native_entry                                      ; a BRIDGE call site; rdi, edx unchanged
mov  rbx, [rbp - 16]
leave ; ret
```

The baseline caller's cells own the copied values for the call. A bridge costs about 12
instructions plus two moves per argument; it matters only while a hot caller is still baseline
code, which this step's coverage work (no refusals, OSR) shortens.

### 5.2 Optimized to baseline: the native entries of baseline code

`baseline.compile` emits two more entries per function (words 3 and 4) that take the native ABI and
call the function's own baseline entry:

```
push rbp ; mov rbp, rsp ; sub rsp, R (16-aligned)       ; a record-sized bridge frame
mov  qword [rbp - 8], FRAME_BRIDGE
mov  qword [rbp + SITE], 0                               ; a bridge's safepoint block
mov  r11, [r13 + SAFEPOINTS] ; mov [rbp + LINK], r11 ; lea r11, [rbp + SITE] ; mov [r13 + SAFEPOINTS], r11
lea  rsi, [rbp + 48]                                     ; argv; edx is argc
mov  rcx, [rbp + 16] ; mov r8, [rbp + 24]                ; receiver
mov  r11, [rdi + CLOSURE_BYTECODE]                       ; a known local function: mov r11, [rip + self]
call entry                                               ; plain or construct entry of this code
mov  r11, [rbp + LINK] ; mov [r13 + SAFEPOINTS], r11
leave ; ret
```

The link makes the caller's run walkable (N3): baseline code can run anything. When the engine
builds the caller while baseline code runs, the materializer redirects this bridge's return
address (3.4 step 5), so the bridge needs no check. The bridge frame's `[rbp + 8]` is a native call
site of the caller (a `NATIVE` site), which is how `jitMaterialize` finds argc and the pc.

## 6. SSA and translation

### 6.1 Calls (`jit/src/ssa.silk`, `jit/src/ssa_calls.silk`, `jit/src/ssa_translate.silk`)

New op `Op.CallDirect`: `vN: value = call.direct f, r, t` after its `call.arg`s, `t` an index into
`Function.callTargets: List<CallTarget>` (the embedder's `CallTarget` with `native: bool` set,
`known: bool`, `construct: bool`, `readsArguments: bool`, `declared: u32`). `f` is the closure
(a `ref`) or, for a known local function, its scope (a `ref` from `scope.level`). Its exit is the
call's state before the call, as `call`'s.

The translator emits `call.direct` where it has a target and does not inline it:

| Source of the target | Guard before `call.direct` |
| --- | --- |
| Exact closure (`TARGET_EXACT`) | `check.callee f, k` by address, as today |
| One bytecode (feedback, site cache) | `check.callee f, k` by class and bytecode, as today |
| Known method (`TARGET_KNOWN`, watched holder) | the known read's own tests; the closure is a constant |
| An arm of a guarded chain whose body was not inlined | the arm's `is.callee` |
| A known local function | `check.callee` of the FunctionBytecode payload (two instructions; hoisted with the read) |
| Recursion (the function calls itself, by any of the above) | the same guard; the target is the function's own slot |

`call` without a target lowers to the dynamic path. `MAX_ARGUMENTS` becomes 255 (the `k & 255`
field): the outgoing area has room for any count, which removes "too many call arguments". The
`METHOD` bit of `k` (calls inside bodies) goes: a call inside a body is an ordinary `call` or
`call.direct` whose exit has frames. `ssa_shapes` treats `call.direct` as `call` (facts die).

Targets for known local functions: `js_feedback` records a call whose callee value is a
FunctionBytecode by that bytecode (`CallTarget.known = true`), and `jit_runtime.candidates` keeps
it. The value is the content of a variable the bytecode compiler proved is only ever that function
(`js_compiler_known`), so the guard is for robustness, not speculation.

### 6.2 Known local functions and own scopes

`jit_runtime.compileOptimized` loses its `shape.scoped || shape.known` refusal. `FunctionInput`
gains `known: bool`, `knownLevel: u32` and `scopeLevel: u32` (the level of the scope the function's
code reads, static per bytecode).

- `scope.level L`: `vN: ref = scope.level L`, the scope of level `L` on the frame's chain
  (`js_scopes.atLevel`): from the frame's base scope (`record.scope` for a known or scoped
  function, the closure's scope otherwise) up `base level - L` parent links, a count known at
  compile time. Pure for the activation: a frame's chain never changes, but the base scope of a
  scoped function does when a closure moves it to the heap, so `scope.level` of a scoped
  function's own scope is not moved across a step, a call or `fclosure`.
- `get.scope` and `put.scope` take the scope as operand `a` (a `ref`) and the slot in `k`:
  `get_scope0` reads `scope.level own`, `get_var_ref` with `SCOPE_OPERAND` reads `scope.level`
  of its hops. The templates are two loads (one for the payload when the representation is
  narrowed); the uninitialized check is a tag compare and an exit, as baseline's.
- Hoisting (`ssa_opt_hoist.silk`): `scope.level` is loop-invariant when its base is; `get.scope s, k`
  is invariant in a loop with no call, step, `fclosure` or `put.scope` of any slot of `s`. In
  `lin_solve` this moves `width`, `height`, `rowSize` and `iterations` out of the inner loops.
- Calls to a known local function pass `scope.level knownLevel` in rdi (its caller's chain holds
  that level, which is what made it known).
- Inlining a known local function without a scope of its own is allowed (`ssa_translate`'s
  candidate filter drops the `closureVars != 0 || scopeSlots != 0` test for those): its scope reads
  use the scope the call would have passed. `set_bnd` inlines into `lin_solve` this way.
- `fclosure` in a scoped function is a step (it may move the scope to the heap and rewrite
  `record.scope`); the scope is re-read after it. "A closure in a function with its own scope"
  goes.

### 6.3 Recursive inlining

Today nothing stops a function from inlining itself, so `fib` and `Node.prototype.sum` inline
themselves until the 64-site limit. With native calls that trades a 19-instruction call for code
size and exits. `MAX_SELF_INLINE` (in `ssa_translate.silk`) bounds how many times a body may
inline its own bytecode on one path. It is set by measurement in increment 6 among 0, 1 and 2 on
`calls.js`, Richards, DeltaBlue and EarleyBoyer (V8 is faster on `fib` without inlining: 2.89 ns
against 4.53). The value chosen goes in the commit with the table.

### 6.4 Verifier (`jit/src/ssa_verify.silk`)

`call.direct` is well formed as `call` is (`ssa_calls.wellFormed`), its target index in range, its
callee a `ref`, `known` targets' callee a `scope.level` result. `scope.level` only in functions
whose frame has a base scope; `osr.in` (7.2) only in the entry block of an OSR function.

## 7. On-stack replacement into optimized code

### 7.1 Trigger

`FunctionBytecode.loopTurns: u32` (engine, `js_core_types.silk`; the interpreter never reads it). A
taken back edge in baseline code of a function the optimizer may take does
`sub dword [rax + LOOP_TURNS], 1; jz loop_tier_k` in place of today's hotness floor test (one
instruction fewer than today's three). `loop_tier_k` (out of line) calls the new helper
`TIER_LOOP(env, bytecode, pc, depth, record)` (`baseline_env.silk`, exported by `jit_runtime` as
`jitLoopTier`) and, when it answers an address, jumps there with the frame as it is; otherwise it
goes on with the loop.

`jitLoopTier`:

1. Not optimized yet (`TIER_NONE`): `compileOptimized` (the normal entry, linked as today).
2. Optimized: the OSR artefact for `(pc, depth)` from `jit.osr` (per function), compiled now if it
   is missing, within `OSR_HEADERS` (8) per function and `OSR_BUDGET_NS` (50 ms) of compiling per
   function.
3. Answer the artefact's entry, or 0. `loopTurns` is reset to `LOOP_TURNS` (1,000) after an entry,
   to `LOOP_TURNS << waits` (capped at 2^24) when there is none or it is waiting after deopts.

`loopTurns` starts at `LOOP_TURNS` when baseline code is linked. After an exit from optimized code
`jitFrameLeft` sets it to `OSR_AFTER_EXIT` (64) so that a long loop goes back into optimized code
after a few turns instead of finishing the activation in baseline code. `hotness` keeps counting
entries only (the prologue), and the "loop turns count toward tier-up" code goes.

**Watches.** `compileOptimized` may start watches only where no optimized frame holds a shape fact
across the point (`docs/jit/optimizer.md`, Shape facts). At a baseline back edge every native frame
is suspended at a hard safepoint (a call), where all facts died, and no baseline back edge runs
inside a poll (polls run no JavaScript). So compiling from `TIER_LOOP` may start watches; compiling
from an optimized poll still may not. This is invariant **O1**, stated in `jit_runtime.silk` where
watches start.

### 7.2 The artefact (`jit/src/ssa_osr.silk`, new)

`translateOsr(input, header, depth) -> Function`: the region is the code reachable from the header
inside the outermost loop around it plus the code after that loop up to the returns, when that is
at most `OSR_REGION_BYTES` (16 KB) of bytecode; otherwise the outermost loop alone, with its exits
as always-taken exits (`HOW_DECLINED`, which increment a per-header decline counter capped at 3 to
prevent infinite OSR enter/exit thrashing). `loopHeaders`, `loopRegion` and
`osrMarkers` move from `ssa_translate.silk` to `jit/src/ssa_loops.silk` for this (step 1 must keep
them).

The entry block defines the header's state with a new op `osr.in k` (`vN: value = osr.in k`, or
`ref` for the closure and scope): `k` names local i, operand i (with the operand markers of
`osrMarkers`: catch offsets and for-of records), argument i, `this`, the closure, the scope, argc.
`arg k` and `this` inside the region are those values (an OSR frame's arguments are where its
record's `argumentsData` says, not at `rbp + 48`). The entry block jumps to the header with them as
arguments. Step 1's `ssa_repr` edge unboxing then narrows header parameters (an i32 loop counter, a
`ref` array) with guards on the entry edge, which replaces the old `osrSpeculation`.

Everything after translation is the normal pipeline (inlining, hoisting, representation, step 2's
regions, step 3's allocation) and the normal backend. The code's `CodeInfo.kind` is `OSR`.

### 7.3 Entry

Baseline code jumps to the entry with the frame complete at the header: rbp the frame, rsp
baseline's, every cell valid, `depth` operands on the stack.

```
osr_entry:
  lea  rsp, [rbp - F]                       ; the artefact's frame size (>= baseline's)
  cmp  qword [rbp - 8], FRAME_BARE ; jne osr_built   ; out of line: a built frame is taken off the
                                                     ; chain (currentStackFrame = previous) first
  mov  qword [rbp - 8], FRAME_OSR
  ; osr.in loads: cells, record fields; the entry edge's guards
  jmp  header
```

The cells keep owning their values while the artefact runs: the entry takes no count and writes
nothing. A guard on the entry edge that fails exits with the frame exactly as baseline left it
(the exit writes the same values over themselves, 4.1). Only plain-call activations of functions
with a resume-style return (baseline's `returnPc`) **and without `FRAME_UNLINK_ON_LEAVE` set** are
entered (`TIER_LOOP` and `osr_entry` decline any frame holding a deopt sentinel so the sentinel
block can never self-link on OSR re-entry).

### 7.4 Running, exits, return

An OSR frame is a native frame for every purpose of section 3 (its own calls out link, its native
calls have call sites, it is materialized and redirected when built). Its exits are 4.1's OSR
case (plus `00-runtime-abi-contract.md` §1.4: any in-place deopt into baseline whose caller is a
native frame pushes a `site = 0` sentinel safepoint link onto `CompiledTable.safepoints` with
`FRAME_UNLINK_ON_LEAVE`, unlinked on **every** baseline return/exit path including both `MARK_LEAVE`
and `finish`, and never re-entered via OSR). On `HOW_STEP` inside a `FRAME_OSR` frame, the step performs a **parallel retain-before-drop
transfer**: snapshot overwritten cells' prior entry values and incoming stepped values, **retain ALL
incoming heap values FIRST** (skipping equal 16-byte bits), write all destinations, and ONLY THEN
`releaseDeferred` each changed cell's prior entry value; `HOW_STEPPED` sets each released cell to
`Undefined` so baseline's leave tail never double-frees it. Its `return` sets `FRAME_BARE` and
jumps to the baseline code's leave tail (a new mark,
`MARK_LEAVE`, resolved as a symbol like `MARK_MOVED`) with rax:rdx: the leave tail releases the
cells (the values they held at entry), the frame's own argument copies, restores the caller's rbx
from `spare` and returns, as for any baseline activation.

A value the frame held only in a cell at entry stays alive until the activation ends or an exit
overwrites the cell. That delay is the only observable difference (finalizers, `WeakRef`), and the
language allows it.

### 7.5 Policy

- Deopts of an OSR artefact are counted per header; after its nth deopt the header waits
  `LOOP_TURNS << n` turns, after six it is not entered again, and its function's next recompile
  (`jit_recompile`, with the widened sites) discards it so it is compiled again with the new
  feedback.
- An artefact is discarded with its function's optimized code when that is unlinked.
- `--jit-stats`: `osr-compiled`, `osr-entries`, `osr-deopts`, `osr-waits`; `--jit-dump` prints the
  header and depth of each artefact and where it last deoptimized.
- `--jit-loop-turns=N` (shell flag, default `LOOP_TURNS`) for tests and the `opt-osr`
  differential configuration.

## 8. No permanent refusals

Every refusal and what replaces it:

| Refusal | Where | Replacement | Increment |
| --- | --- | --- | --- |
| a scope of its own, or a known local function | `jit_runtime.compileOptimized` | 2.4, 6.2 | 7 |
| too many call arguments | `ssa_translate.call` | `MAX_ARGUMENTS` 255 (6.1) | 4 |
| too many operands / results for a generic instruction (`array_from` in Splay) | `ssa_translate.generic` | the step's operand cells are the frame's own cells, which the step's shape describes for any count; the limit becomes the frame's stack size | 9 |
| % of doubles (fmod) | `ssa_translate` arithmetic | `mod.f64`, a call of libc `fmod` (a plain C call: not a safepoint, saves the live caller-saved registers) | 9 |
| a boolean operand of arithmetic, of a bitwise operator, compared with a number | `ssa_translate` arithmetic | `box.bool` and the generic arithmetic step for that instruction | 9 |
| cannot prove whether a lexical slot is initialized; reads or writes it before initialization | `ssa_translate` locals | a tag test of the uninitialized marker and an exit (a step that throws) | 9 |
| a lazy arguments object; a fused read of one (`get_loc_el8`) | `frameAllowed`, `ssa_translate` | `arguments.length` is `argc` (`osr.in argc` or the native entry's edx), `arguments[i]` a bounds test against argc and a load from `argumentsData`; the fused forms read the same way; an escaping use is a step | 9 |
| an instruction that reads a catch offset; finally blocks at different depths; try regions or depths that disagree at a join | `ssa_translate.depths` | an always-taken exit at that instruction (`HOW_DECLINED`): the function compiles up to there, and OSR takes its loops back after it | 9 |
| a borrow used after its root was consumed | `ssa_ownership` | gone with step 1's uncounted SSA | (step 1) |
| import.meta or a source phase import | `frameAllowed` | a step | 9 |
| a mapped arguments object | `frameAllowed` | memory-form parameters (below) | 10 |
| a closure that captures the frame's slots; captured variables (`varRefCount`) | `frameAllowed`, `translate`, `baseline.compile` | memory-form locals and var refs (below) | 10 |
| derived class constructor | `baseline.compile` | below | 11 |
| generator or async function | `translate`, `baseline.compile` | below | 12 |
| jump outside the code, truncated instruction, control falls off the end, bytes that are no instruction | both | malformed bytecode, not a function the compiler produces: these stay refusals and are counted apart (`optimize-malformed`), which must be 0 everywhere | |

Inlining refusals ("a call inside an inlined body", "a loop in an inlined body", the limits) are not
function refusals: the call stays a call, now a native one.

**Memory-form frames (increment 10).** One mechanism serves mapped arguments, closures that capture
frame slots and the functions that read such captures:

- A parameter of a function with a mapped arguments object, and a local some closure captures by
  frame slot (`VarDef.isCaptured` with `CLOSURE_FRAME` closures), lives in its frame cell: the
  native prologue copies the incoming arguments into the own argument cells with a count each and
  sets `argumentsData` to them (as `STUB_PROLOGUE` does for copying frames); reads and writes are
  `get.cell k` and `put.cell v, k` (a counted store, step 1's `put.field` rule). Calls, steps and
  `fclosure` kill what is known of the cells (another function may write them through a var ref
  or the mapped object). Exits write nothing for them: the cells are current.
- The step that makes the closure or the mapped object attaches to those cells, which is why
  they must be the frame's cells.
- At return, a frame whose `varRefs` or mapped object may exist calls out once (`SERVICE_CLOSE`,
  new: the interpreter's close of attached var refs and detach of the mapped arguments object,
  `js_vm_activation`'s frame-exit path) and then releases its own cells.
- A function with `varRefCount != 0` reads a var ref with `get.var` through `closure.varRefs[k]`:
  attached, a load through the pointer to the owner's frame cell; detached, the ref's own value.
  Baseline gets the same template (`baseline.compile` stops refusing `odd & 2`).

**Derived class constructors (increment 11).** `this` starts uninitialized and `super(...)`
initializes it. Baseline compiles them with `this` in the record's `thisValue` (written by
`init_ctor`, a step, and read by `push_this` with the uninitialized test that throws), and
`super(...)` as `SERVICE_CONSTRUCT` with `new.target` the frame's. Optimized code reads `this`
with `get.this.cell` (memory form) after any step or call, and native construct calls of derived
constructors pass `new.target` in a second outgoing cell (`[rsp + 16]`, which the construct
layout already has).

**Generators and async functions (increment 12).** Their code runs between suspensions: entered
from the engine's resume (`vm.resume`) and left at `yield` or `await`. Baseline gets a resume entry
for them: the engine resumes a generator whose bytecode is linked by calling it with the saved
activation (as `js_vm.baselineLoop` moves an interpreter activation into baseline code), and
`yield`, `await` and the generator's initial suspension are steps whose service suspends the
activation into the generator object and answers "ended", so the code leaves by the step tail.
Optimized code reaches them through OSR only: loops inside generator bodies OSR from baseline back
edges; a `yield` inside an OSR artefact is an always-taken exit. This makes generator loops as fast
as any loop without a second frame format. Of all the increments this is the one with the most
engine work (about a week); none of the eight benchmarks uses generators, so it lands after the
performance gates.

## 9. Engine changes and the interpreter budget

All in code the interpreter does not run:

- `js_baseline.silk`: states (3.1), `BaselineFrame.site`, `link`, `resume`, `TABLE_WORDS = 5`,
  `link`/`relink` signatures, `build` (3.5), `BaselineLayout` offsets for the new words,
  `FRAME_BARE_INLINED` removed.
- `js_core_types.silk`: `CompiledTable.materialize`, `FunctionBytecode.loopTurns`.
- `js_vm.silk`: `baselineFinish` and `baselineStep` accept frames that an exit or a step converted
  from native (their state is a baseline state by then: no change expected; the audit is part of
  increment 4); `SERVICE_CLOSE` (increment 10); generator resume into baseline code (increment 12).

The interpreter reaches baseline code only through `entryOf(runtime, baseline, construct)`,
whose arithmetic does not change with `TABLE_WORDS`. Check with cachegrind on the eight benchmarks
after increments 1, 10, 11 and 12 (`engine/scripts/v8bench.py --instructions old new`), within
0.5%, expected unchanged. `FunctionBytecode` grows by 4 bytes; if that moves a hot field across a
cache line in the interpreter's measurements, `loopTurns` goes into existing padding instead.

## 10. Tests

- **Golden SSA** (`jit/src/ssa_tests.silk`): `fib` (one `call.direct` per recursive call with
  `MAX_SELF_INLINE` bodies inlined, the result unboxed with the call's exit); a method call on a
  tree (known read, `call.direct` to its own slot); a megamorphic call (dynamic `call`); a call with
  12 arguments; a `lin_solve`-shaped known local function (`scope.level` and the `get.scope` reads
  in the loop preheader, `set_bnd` inlined); an OSR artefact of the sum loop and of `am3` entered at
  the header (`osr.in` entry, i32 header parameters guarded on the entry edge); a lazy arguments
  read with argc.
- **Call sites and frames** (`jit/src/x64_calls_tests.silk`, new): the bytes of the native prologue,
  epilogue, generic entry and bridge for fixed shapes; the printed call-site records of a function
  with native calls, calls out and calls inside two inlined bodies.
- **Walker and materializer** (`jit/src/jit_frames_tests.silk`, new, driving real code through the
  JIT shell's test runtime as `jit_engine_tests` does): an Error made at depth 6 with native frames,
  inlined bodies, both bridges and an OSR frame in between has the interpreter's stack text; a
  second Error made in the same callee after it resumed has the new line; a frame built twice
  between resumes is materialized once; `jitHeld` visits every native frame of three interleaved
  runs.
- **Engine** (`engine/src/` baseline tests, with a test materializer): `build` passes over bridges,
  calls the materializer for native states, links bodies in order, stops at a built native frame,
  traps on a native state without a materializer.
- **JIT scripts** (`jit/tests/baseline/t80.js` to `t95.js`, run by
  `jit/scripts/baseline_scripts.py`):
  - t80 recursion: `fib`, mutual recursion, recursion to RangeError and recovery, a callee that
    throws through 5 native frames to a catch, a finally on the way;
  - t81 arity: fewer and more arguments than declared, `arguments.length`, `arguments[i]`, rest
    parameters, `f.call` and `f.apply`, bound functions, natives, proxies as callees;
  - t82 stacks: `new Error().stack` and `console.trace`-like prints from inlined bodies, through
    both bridges, before and after the callee resumed, in constructors;
  - t83 deopt: a callee deoptimizes while its caller is native; a caller deoptimizes on a result it
    did not expect; a callee unlinked while frames run its code; a callee recompiled between calls;
  - t84 megamorphic sites, sites that change from one target to many, getters and setters called
    from optimized code;
  - t85 known local functions: the NavierStokes shape (a constructor with nested functions reading
    its variables), a setter of those variables called between loops (the hoisted reads must see
    it), TDZ reads of `let` variables of the outer scope;
  - t86 scoped functions: `fclosure` inside a loop that moves the scope to the heap mid-loop, a
    closure that outlives the frame, a known local function with its own scope;
  - t87 to t89 OSR: a long loop in a function entered once (int, double, object locals, a for-of
    stand-in, a try at the header), OSR then exit then OSR again, OSR into a frame that was built
    (an Error made in the loop before), a loop whose types change after entry, OSR in a known local
    function and in a scoped one;
  - t90 every replaced refusal of section 8 once (fmod, booleans in arithmetic, TDZ, lazy
    arguments, a catch offset read, 12 arguments, `array_from` with many operands);
  - t91 and t92 memory-form frames: mapped arguments written both ways, closures capturing locals
    by frame slot, var refs read after the frame returned;
  - t93 derived constructors; t94 and t95 generators and async functions with hot loops.
- **Memory checks**: the new scripts under `valgrind --tool=memcheck` on a dev shell at
  `--jit-opt=2 --jit-threshold=1 --jit-loop-turns=1`.
- **Differential** (`engine/scripts/differential.py`): new flavours `recursion` (direct, mutual and
  method recursion with throws), `stacks` (prints the function names of `new Error().stack`, parsed
  by a prelude helper; node is excluded for programs of this flavour), `known` (nested function
  declarations called by name, reading and writing outer variables), `osrloops` (one call, long
  loops, types changing mid-loop) and, with increment 12, `generators`. New configuration `opt-osr`:
  `{jit} --jit-opt=2 --jit-threshold=1 --jit-loop-turns=1 --jit-stats={stats} {file}`. The run for
  each increment: `plain,baseline,opt,opt-eager,opt-stress,opt-osr`, 1,500 programs, and 500 of the
  new flavours. The summed counters must show `optimize-refused 0` and `optimize-malformed 0`.
- **Benchmarks**: the eight at fixed work print `done` with the gate flags; the long Richards run;
  `--jit-stats` shows `optimize-refused 0` and `baseline-refused 0`.
- `silk test` in `jit`; the engine's `scripts/check.py` after engine edits.

## 11. Measuring the gates

Quiet machine, release JIT shell, `taskset -c 1`, as in the evidence README:

- **Calls**: 15 interleaved runs of `--jit-opt=20 --jit-threshold=20 model/calls.js` and of node
  on the same file; the gate is the median of each line (`fib` 4.5 ns or less, `tree-sum` 12.0 ns
  or less). Report node's medians from the same runs. Instructions per call from callgrind of the
  same script (optimized code and the whole run divided by the calls the script prints): today
  about 70 per non-inlined call; the design expects about 19 plus 2 per argument.
- **NavierStokes coverage**: `valgrind --tool=callgrind --dump-instr=yes` with `--jit-dump` on
  `x20-navier-stokes.js`, `tools/breakdown.py`: `code:opt` 95% or more of all instructions. If the
  compiler's share (1.9% today, more with 11 functions compiled) keeps it under, the number is
  reported as it is and the compile cost is fixed in this step, not argued away.
- **Steady state** (DeltaBlue, EarleyBoyer, Splay): `tools/make_warm.py` on the fixed benchmarks,
  15 interleaved runs of the shell and node on each `w-*.js`; the gate is our median steady total
  at or under node's median steady total. Report both, and the whole-run CPU times.
- **Refusals**: `--jit-stats` on the eight benchmarks: `optimize-refused 0`, `baseline-refused 0`.
- **Where the instructions went**: callgrind and `tools/breakdown.py` on EarleyBoyer and Splay before
  and after increment 4: `(prologue)`, `call`, `call.arg`, `return` of optimized code and the
  `vm-calls/frames` category should fall by three quarters of what native calls address (EarleyBoyer
  today: 1.48G of optimized code and about 2.8G of `vm-calls/frames` outside `baselineConstruct`).

## 12. Increments

Step 4 starts when step 1's increment 5b (calls as hard safepoints with maps) has landed. Streams:
E (engine), B (baseline), C (calls and frames), K (known and scoped), O (OSR), R (refusals). The
numbered order is the order of landing; streams named on one line can run in parallel.

**1. Engine frame states and table** (stream E). Section 9's `js_baseline` and `js_core_types`
changes: the states, the three record words, `TABLE_WORDS = 5` with `link`/`relink` taking the
native words (baseline-only functions get their own baseline entries in words 3 and 4 for now, as
placeholders that nothing calls), `CompiledTable.materialize`, `build`'s bridge and native cases,
`FunctionBytecode.loopTurns`. Check: engine tests with a test materializer, `check.py`, interpreter
cachegrind within 0.5%, JIT tests and differential `baseline,opt` unchanged.

**2. Native entries of baseline code** (stream B, parallel with 3). 5.2's bridge in
`baseline.compile` for plain and construct entries, words 3 and 4 linked to them,
`STUB_RESUME_BUILT` (the stub; nothing redirects to it yet). Check: a jit test that calls a word-3
entry through a hand-assembled native call from a test frame and gets the baseline result and an
exception back; scripts unchanged.

**3. Call sites, code index, walker, materializer** (stream C, parallel with 2). `x64_callsites.silk`
(records emitted for every call of the step 1 backend, the code index), `jit_frames.silk`
(`eachNativeFrame`, `jitMaterialize`, `jitResumeBuilt`), `jitHeld` rewritten on the walker, the
safepoint block moved into the record, `jitFrameExit`'s identity fill. With no native call emitted
yet the walker sees runs of one frame. Check: golden call-site records; all scripts; differential
`opt,opt-stress`.

**4. Native calls** (stream C, after 1 to 3). `x64_calls.silk`: the native and native construct
entries and prologues, the generic entries (5.1), `call.direct` (6.1) for exact, by-bytecode and
known-method targets and chain arms, the dynamic and general paths, the overflow path, steps on
native frames (`HOW_STEP` fills the identity; `HOW_STEPPED` unlinks and restores `FRAME_NATIVE`),
`MAX_ARGUMENTS = 255`. Optimized code stops calling `STUB_CALL_KEEP` and `STUB_CALL_METHOD_KEEP`;
its frames stop filling the record at entry. Check: t80 to t84, memcheck, differential with
`recursion`, `stacks`, `calls`, `lazyargs`, `frames` flavours, the eight benchmarks `done`, `calls.js`
measured (expect the tree gate here; `fib` after 6).

**5. Calls and polls inside inlined bodies** (stream C, after 4). Calls in bodies are ordinary
native or out calls whose sites carry the exit's frames; polls in bodies likewise; the materializer
builds the body records. `callInBody`, `bodyRecords`, `bodyRecordsOff` and the METHOD bit go.
Check: t35 to t38 and t41, t82, Richards and DeltaBlue instruction counts (each call from a body
loses its record writes).

**6. Recursive inlining and the call gates** (stream C, after 5). `MAX_SELF_INLINE` measured
(6.3); then the `calls.js` gate. If `fib` misses: read the callgrind of one invocation against
2.7's budget before changing anything; the candidates in order are register allocation around
the two calls (the spills of `n` and of the first result), the global read before the callee
test (two loads and two compares), and the result test when the caller only passes the value on.
A constant-global watch (section 15) comes last, because it touches the interpreter.

**7. Known local functions and own scopes** (stream K, after 4; parallel with 8 and 9). 6.2 in full,
`jitBeginScope`, the scoped epilogue, inlining of known bodies, the refusal removed. Check: t85,
t86, golden `lin_solve`, differential `known` and `closures`, NavierStokes, EarleyBoyer and RegExp
`optimize-refused 0`, the coverage gate measured (expect most of it here: the hot functions are
entered thousands of times).

**8. OSR** (stream O, after 3 for the frames; translation can start after step 1's increment 2).
`ssa_loops.silk`, `ssa_osr.silk`, `osr.in`, the entry, OSR exits and return, `loopTurns` and
`TIER_LOOP` in baseline code, `jitLoopTier`, the policy, the flags and counters, `opt-osr`. Check:
t87 to t89, golden OSR artefacts, differential `osrloops` with `opt-osr`, NavierStokes coverage gate,
RegExp's block functions (entered once per run) running optimized.

**9. Translator refusals** (stream R, after 4). Section 8's rows marked 9. Check: t90, every
benchmark `optimize-refused 0`, differential counters.

**10. Memory-form frames** (stream R, after 9). Mapped arguments, frame-slot captures, var refs, in
baseline and optimized code, `SERVICE_CLOSE`. Check: t91, t92, differential `frames`, `closure`,
`closures`, `lazyargs`; interpreter cachegrind.

**11. Derived class constructors** (stream R, after 10). Check: t93, differential `classes`.

**12. Generators and async functions** (stream E and O, after 8). Check: t94, t95, differential
`generators`, interpreter cachegrind.

**13. Steady-state gates and deletion** (after 6 to 9; 10 to 12 may land after the measurement).
Section 13's deletions, then every check of section 10 and the measurements of section 11.

## 13. What is deleted at the end

- `jit/src/baseline.silk`: `STUB_CALL_KEEP`, `STUB_CALL_METHOD_KEEP` and the `keep` branches of the
  call stub; the back-edge hotness floor code (replaced by `loopTurns`).
- `jit/src/x64_frame.silk` (step 1's extraction): the frame-mode prologue that fills the record
  (`enter`), the copying prologue through `STUB_PROLOGUE`, `leaveOwn`, `leaveBuilt`, the overflow
  jump to `SYMBOL_BASELINE` and `SYMBOL_BASELINE_CONSTRUCT`, `callInBody`, `bodyRecords`,
  `bodyRecordsOff`, the poll slow path's body records.
- `jit/src/ssa_calls.silk`: `MAX_ARGUMENTS = 8`, the `METHOD` bit.
- `jit/src/ssa_translate.silk`: every refusal of section 8 but the malformed-bytecode ones,
  `frameAllowed`, the inlining filter's `closureVars`/`scopeSlots` test for known functions;
  `loopHeaders`, `loopRegion`, `osrMarkers` (moved to `ssa_loops.silk`).
- `jit/src/jit_runtime.silk`: the `shape.scoped || shape.known` refusal and `sayOptimizer`'s message
  for it.
- Engine: `FRAME_BARE_INLINED` and `build`'s branch for it; the 3-word table layout.
- Docs: `docs/jit/native-calls.md` (new: sections 2 to 5 of this design and N8's rule),
  `docs/jit/osr.md` rewritten for section 7, `docs/jit/optimizer.md` (frame mode, calls, inlined
  bodies, tier-up, Open) and `docs/jit/baseline.md` (table words, native entries, back edges)
  updated.

## 14. With the other steps

- **Step 1.** Native calls are hard safepoints without a link; its H2 becomes "every call out of
  native code into code that is not native links", and H6 holds with N3's walk. Its safepoint block
  moves into the record (`site`, `link`) and holds a call-site record instead of a map. `jitHeld` is
  rebuilt on the walker. Its frame layout puts the outgoing area at the bottom. Its increment 0 must
  keep `loopHeaders`, `loopRegion` and `osrMarkers` (moved, not deleted). Its `call` template is
  replaced by 2.5's. Its `--jit-opt-stress` exercises exits of native frames.
- **Step 2.** Native calls are safepoints, so regions settle before them; loops with native calls
  use step 2's outside-loop guard form, as with any call. The table and the self-bytecode words use
  `CodeMemory.allocateData`.
- **Step 3.** `RECEIVER_MADE` calls go to the native construct entry (word 4) instead of
  `STUB_CALL_CONSTRUCT` when the target has a word 4 (always, after increment 2). Fresh objects
  passed as arguments are named in the call's map like any `ref`.
- **Step 5.** Direct builtin calls replace the general path's `CALL_NATIVE` case and use the same
  call-site records.
- **Step 6.** Call targets are symbols of native slots by bytecode; OSR artefacts are keyed by
  bytecode hash, header and depth; background compilation applies to `TIER_LOOP`'s compiles (the
  activation goes on in baseline code until the artefact is ready).

## 15. Risks

- **The `fib` gate.** 2.7 puts one invocation at about 32 instructions (5.1 ns) without
  self-inlining and about 23 (3.7 ns) with one level; the estimate assumes an IPC near 3 that
  step 1's code may not reach. V8 runs `fib` with constant-folded global reads (a code dependency
  we do not have, N8). If the cuts in
  increment 6 do not reach 4.5 ns, a constant-global watch (the global cell's watch bit tested at
  the read, like the prototype watch) is the next candidate; it puts a test on the interpreter's
  global store path, which must stay within the 0.5% budget.
- **Return-address redirection** relies on returns being plain `ret`s to the address on the stack.
  A shadow stack (Intel CET) would break it; Silk executables do not enable it today. The stub
  saves every register and the flags, since stubs answer in flags and `ecx`.
- **Larger frames.** A native frame reserves its baseline frame plus homes and the outgoing area, so
  deep recursion reaches the stack limit sooner than in baseline code. Scripts check RangeErrors,
  not depths.
- **Bridges on hot paths.** A baseline caller of an optimized function pays the generic entry's
  copy. DeltaBlue backs 30 functions off to baseline code today; if they stay hot callers after
  steps 1 to 3, the cost shows in DeltaBlue's `vm-calls/frames` and the answer is fewer backoffs,
  not a second body.
- **OSR artefacts' compile time.** Bounded per function (8 headers, 50 ms) and per artefact (16 KB
  region); measured with `jit: cost` lines on NavierStokes and RegExp.
- **Steady-state gates on EarleyBoyer and Splay** depend on steps 1 to 3 as much as on this step,
  and on freeing (11 and 22% of their instructions today). The plan's fallback stands: a
  bump-allocated nursery for objects allocated by optimized code if freeing is what is left.
- **Generators and async functions** carry the most engine work and no benchmark weight; they land
  after the measurement but within the step, because "no permanent refusals" includes them.
