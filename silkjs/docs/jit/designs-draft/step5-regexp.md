# Step 5: regexp compiler and direct builtin calls

> **Reconciled (30 Nov 2026):** Governed by [`00-runtime-abi-contract.md`](00-runtime-abi-contract.md). Key updates applied from Round 1 council review: (1) tracked as an independent milestone with an honest **1.00 to 1.15x V8** target band (~605 to 760 ms on current reference); (2) `loop_split_*` emits `ensure(5)` *before* `saveChecked` so `RUN_GROW` never double-decrements the loop counter; (3) compiled regex code is slab-packed in shared `CodeMemory` pages (not one 4 KiB page per regex); (4) `call.builtin` targets Step 1's `x64_opt` backend and falls back to Step 4's `call.direct` for JS methods; (5) in R8, `virtual_substring.length` folding requires a proven participating capture (`b >= 0`; unmatched `undefined` must throw `TypeError`) and `jitFrameExit` materializes `RegExpResult` through a dedicated non-collecting `buildResultForExit` (never triggering GC while the frame is unlinked).

Implementation design, 30 November 2026. Plan: `silkjs/docs/jit/plan-2026-11-30.md`, step 5. Gate:
the RegExp benchmark (fixed work x20) under V8 in CPU time on the evidence harness.

Paths are relative to `silkjs/modules/` in `silk-lang/modules` (the JIT arrives there with the
phase 0 port; the code it describes is the JIT branch of `lib-silkjs` at `d74b8e9`). `engine/` never
imports `jit/`; everything the engine needs from the JIT is a function pointer or storage the JIT
host lends it, as `js_baseline.setEntry`, `setService` and `setTable` do today.

## 0. Decisions in short

1. **The regexp compiler translates our regexp bytecode to x86-64, one template per opcode, on the
   interpreter's own machine model** (the undo log with frames of `regexp_exec.Machine`). Same
   operations in the same order, minus dispatch, operand decoding and per-exec hint parsing, with
   positions in registers, character classes as byte tables, literal runs compared a word at a time
   and the search prefix as a native loop with SSE2 skipping. Identical results by construction,
   which is what makes differential testing against the interpreter exact.
2. **Native regexp code is a leaf.** It calls nothing. Everything that needs the engine (growing the
   backtrack stack, polling the interrupt handler, a case the code does not handle) is an exit with a
   status: `POLL` and `GROW` are resumable (the run block holds the whole continuation), `BAIL` means
   "run this exec in the interpreter from the start". No JavaScript and no collection can run while
   regexp code is on the stack.
3. **Code belongs to the program, not to the RegExp object.** A per-runtime table keyed by the
   program's string cell (which the table retains) maps it to code for Latin-1 and for UTF-16
   subjects. Every tier (interpreter, baseline, optimized) runs the code when it exists: the lookup is
   in the one place every exec goes through, a new `Matcher` that replaces the three entry helpers
   of `js_regexp_intrinsics_exec.silk`.
4. **Tier-up:** a program is compiled on its second exec, or on its first when the subject is long
   (counting one per exec plus one per 256 subject units). The compile hook is called synchronously
   from the exec; compiling a regexp takes tens of microseconds.
5. **Direct builtin calls** replace the generic native path for the natives RegExp and string code
   calls in hot loops (`exec`, `test`, `replace`, `match`, `split`, `search`) and absorb the existing
   push/pop special case: a native function carries a `direct` id; baseline code tests it in its call
   stub and asks the engine for `SERVICE_DIRECT` (which replaces `SERVICE_ARRAY`); optimized code
   gets an SSA op `call.builtin` (which replaces `calls.NATIVE_PUSH` and `NATIVE_POP`).
6. **Optimized code, after step 3 lands:** `re.exec(s)` on a proven RegExp becomes `regexp.exec`,
   and its result array becomes a virtual object whose elements are virtual substrings, so that
   `array.length`, `array[i]` and `array[i].length` fold to arithmetic on capture offsets and nothing
   is allocated unless the result escapes. This is increment R8; the gate projection says it is
   needed for a margin, not for parity.

## 1. Where RegExp's time goes today

Callgrind of the gate configuration (`--jit-opt=20 --jit-threshold=20`, `x20-regexp.js`, 14.50G
instructions, release shell at `d74b8e9`). Self is exclusive; per call is self divided by calls.

| What | Calls | Self | Per call | Inclusive |
| --- | ---: | ---: | ---: | ---: |
| `regexp_exec.execute` (the matcher) | 4.85M (2.92M from exec, 1.93M from `latinReplace`) | 2.30G | 473 | 3.53G |
| matcher helpers: `greedyRun`, `skipToSet`, `literalSearch`, `literalPositions8`, `skipAhead`, `literalHint`, `growUndo` | | 1.66G | | |
| `regexp_validate.validateCaptures` | 0.96M | 0.15G | 154 | |
| `js_vm.baselineCallNative` (with `baselineNative`, `quickExec`, `answer` inlined) | 5.02M | 1.94G | 387 | 9.82G |
| `silkjsLibcBaselineService` (service entry) | 5.57M | 0.14G | 26 | |
| `buildResult` | 1.40M | 0.66G | 474 | 1.96G |
| `resultArray` | 1.40M | 0.35G | 253 | 1.10G (0.74G of it a collection its allocation triggers) |
| `latinReplace` (global replace with a string) | 1.49M | 0.63G | 423 | 2.67G |
| match, split and function replaces through `callPlain`, `genericFamilies`, `js_string_intrinsics_regexp.call` | 0.13M | | | 1.09G |
| the benchmark's `Exec` function, baseline code | 2.94M | 0.98G | 334 | |
| baseline code in all | | 2.91G | | |
| freeing (`rc/free` category plus `drainZeroFrom`'s own work) | | about 1.1G | | |
| optimized code | | 0.02G | | |

So matching is about 28% of the run, the native call path about 14%, result construction about
8%, replace loops about 6%, and the JavaScript around them 20% (baseline code, because the
benchmark's `runBlockN` loops never enter optimized code: no OSR into optimized code yet).

### 1.1 Projection

Instruction counts in G, today's time per instruction (110 ms per G on this benchmark). Estimates,
not measurements; each increment's check (section 10) measures its own line.

| Part | Today | After R1 to R7 | After steps 1 to 4 and R8 |
| --- | ---: | ---: | ---: |
| Matching (matcher, helpers, validation) | 4.1 | 1.0 to 1.3 | 1.0 to 1.3 |
| Native call path (stub, service, `baselineCallNative` self) | 2.1 | 0.6 to 0.8 | 0.4 to 0.6 |
| Result construction (`buildResult`, `resultArray`, substrings) | 1.2 | 0.8 to 1.0 | 0.3 to 0.5 |
| Replace, split and match loops (self) | 1.0 | 0.7 | 0.7 |
| JavaScript (baseline code today) | 2.9 | 2.9 | 0.8 to 1.2 |
| Freeing | 1.1 | 1.0 | 0.5 to 0.8 |
| Compiler (step 6 removes it with persisted code) | 0.4 | 0.4 | 0.4 |
| Other | 1.7 | 1.6 | 1.4 |
| **Total** | **14.5** | **9.0 to 9.7** | **5.5 to 6.9** |
| **Time** | **1,590 ms** | **990 to 1,070 ms** | **605 to 760 ms** |

V8 is 645 ms on the same harness. Step 5 alone does not reach the gate; with steps 1 to 4 and R8 the
range straddles it. The gate is measured once steps 1 to 4 have landed (section 9), and section 12
lists what to take next if it misses.

## 2. Architecture

```
            interpreter / baseline / optimized code
                     |  exec, test, replace, split, match (direct entries, section 7)
                     v
  js_regexp_intrinsics_exec / _symbols  ---->  Matcher (engine/src/js_regexp_matcher.silk)
                                                 |  codeFor(program, wide, length)  (lookup, count, tier-up)
                                                 |-- code? --> run loop: call code(run) -> HIT/MISS/POLL/GROW/BAIL
                                                 |                POLL: interrupted()?  GROW: double the stack
                                                 |                BAIL: fall through to the interpreter
                                                 `-- else / BAIL --> literal fast paths, RegExpExecutor.match8/16
  RegExpNativeTable (CompiledTable.regexp)  <---- link / refuse ---- jit/src/jit_regexp.silk (host)
        compile hook (extern "C") ------------------------------->  jit/src/regexp_x64.silk (compiler)
```

## 3. Engine: the ABI of regexp code (`engine/src/regexp_native.silk`, new)

The file imports nothing from `js_*` (like `regexp_exec.silk`), so `js_core_types` can hold its
table type.

### 3.1 The run block

```
pub struct RegExpRun {
  pub input: *const u8,        // the subject's first unit: Latin-1 bytes, or UTF-16 units
  pub length: usize,           // units
  pub start: usize,            // where the exec starts (lastIndex or 0)
  pub registers: *mut i64,     // capture slots (2 per capture, group 0 first), then loop registers
  pub stack: *mut i64,         // backtrack stack, `capacity` words
  pub capacity: usize,
  pub top: usize,              // words in use
  pub base: usize,             // word index just above the innermost frame, 0 without one
  pub position: usize,         // the current position at an exit
  pub budget: u32,             // poll events left before the next POLL exit
  pub resume: ?*const u8,      // null for a fresh run; the code address an exit continues at
  pub program: *const u8,      // the program's bytecode (the host's check mode reads it)
}
pub type RegExpCode = extern "C" fn(*mut RegExpRun) -> u32
pub const RUN_MISS: u32 = 0
pub const RUN_HIT: u32 = 1      // registers[0, 2 * captureCount) hold the match, -1 when unset
pub const RUN_POLL: u32 = 2     // budget ran out: poll the interrupt handler, then call again
pub const RUN_GROW: u32 = 3     // the stack needs more than capacity words: grow it, then call again
pub const RUN_BAIL: u32 = 4     // run this exec in the interpreter; the run block is garbage
pub struct RunLayout { pub input: u32, pub length: u32, pub start: u32, pub registers: u32,
  pub stack: u32, pub capacity: u32, pub top: u32, pub base: u32, pub position: u32,
  pub budget: u32, pub resume: u32 }
pub fn runLayout() -> RunLayout   // offsets measured with Pointer.address, as js_baseline.layout does
```

Contract (also written in the file's doc comment):

- **A1.** The code is called with `resume == null` and `top == base == 0` for a new run. It
  initializes `registers[0, liveRegisters)` to -1 itself.
- **A2.** It returns `RUN_POLL` or `RUN_GROW` only after storing `position`, `top`, `base`, `budget`
  and `resume`. Calling it again with the block as it left it (after `stack`, `capacity` and `budget`
  were updated by the caller, the stack's first `top` words copied) continues the same run.
- **A3.** It reads `input[i]` only for `i < length`, writes `registers[i]` only for
  `i < liveRegisters` (2 captures + the header's register count), and `stack[i]` only for
  `i < capacity`.
- **A4.** It calls no function, takes no lock and touches no memory besides the block, the
  registers, the stack, the subject and its own code and data.
- **A5.** `RUN_HIT` and `RUN_MISS` are the interpreter's answers for the same program, subject and
  start: `RUN_HIT` with the same capture offsets.

### 3.2 The program table

```
pub struct RegExpNativeEntry {
  pub program: ?*mut HeapHeader,   // the program's string cell, one count held; null: empty slot
  pub code: [?*const u8; 2],       // [0] Latin-1 subjects, [1] UTF-16 subjects
  pub state: [u8; 2],              // CODE_NONE (compile on next run of that width), CODE_LINKED, CODE_REFUSED
  pub bails: [u16; 2],
  pub runs: u64                    // for --jit-stats
}
pub struct RegExpNativeTable {
  pub entries: ?*mut RegExpNativeEntry, pub mask: usize,      // lent by the host, a power of two
  pub counters: ?*mut u16, pub counterMask: usize,            // tier-up counts, by hashed program address
  pub threshold: u32,
  pub compile: ?*const u8,                                    // RegExpCompile below
  pub opaque: ?*mut u8,
  pub linked: u32                                             // entries in use
}
pub type RegExpCompile = extern "C" fn(opaque: ?*mut u8, runtime: *mut HeapHeader, program: *mut HeapHeader, wide: u32) -> ()
pub const BAIL_LIMIT: u16 = 16
pub const LOAD_LIMIT_PERCENT: u32 = 75
```

`CompiledTable` (`engine/src/js_core_types.silk`) gains `regexp: RegExpNativeTable`, all null
without a host. The operations live in `engine/src/js_regexp_native.silk` (new):

- `pub unsafe fn setCompiler(runtime, entries, capacity, counters, counterSlots, threshold, compile, opaque)`:
  lends the storage (all entries empty, counters zero) and the hook. Called once by the host.
- `@inlineAlways pub unsafe fn codeFor(runtime, program: *mut HeapHeader, wide: bool, length: usize) -> ?*const u8`:
  1. `entries` null: return null (the whole cost without a JIT: one load and a branch).
  2. Probe `hash(program) & mask` linearly (at most 8 probes; the table stays under 75% full). A hit
     with `state[w] == CODE_LINKED`: `runs += 1`, return `code[w]`. A hit with `CODE_REFUSED`: null.
     A hit with `CODE_NONE`: the program is hot already, call the hook for this width, probe again.
  3. No entry: `counters[hash & counterMask] += 1 + min(length / 256, threshold)`, saturating. When it
     reaches `threshold`, call the hook and probe again. If the program now has an entry (linked or
     refused), the counter goes back to 0 for whichever program shares its slot; if it has none (the
     table is full), the counter is set to `0xffff`, so a full table is not asked again for it.

  `hash(p) = ((address(p) >> 4) * 0x9E3779B97F4A7C15) >> 32`. Counters are a hint: a collision
  compiles a program a little early, a reused address inherits a count. Neither changes a result.
- `pub unsafe fn link(runtime, program, wide: bool, code: *const u8) -> bool`: the hook's success.
  Finds or makes the entry (retaining `program` when it makes one), stores the code, `CODE_LINKED`.
  False, with nothing changed, when making an entry would pass 75%.
- `pub unsafe fn refuse(runtime, program, wide: bool)`: `CODE_REFUSED` for that width (making the
  entry if there is room; with no room the counter saturation above is what stops retries).
- `pub unsafe fn noteBail(runtime, program, wide: bool)`: `bails[w] += 1`; at `BAIL_LIMIT` the width
  becomes `CODE_REFUSED` (its code stays published until the runtime goes; the host frees it then).
- `pub unsafe fn releaseAll<H: HeapHooks>(hooks, runtime)`: releases every retained program; called
  from `destroyRuntime` next to `js_compiled_inline.releaseKept`.

Retained programs are bounded by the host's capacity (4,096 entries, at most 75% used). A program
string never dies while it has an entry, so its cell address cannot be reused under the key.

### 3.3 The matcher (`engine/src/js_regexp_matcher.silk`, new)

Today three helpers enter the interpreter, each with its own interrupt closure and validation
(`executeInto`, `narrowInto`, `executeFlat` in `js_regexp_intrinsics_exec.silk`), and callers that
loop over matches (`latinReplace`, `optimizedCallbackReplace`, `optimizedMatch`, `searchSplit`)
re-enter one of them per match, re-reading the program header every time. They become one type:

```
pub struct Matcher {
  program: *mut HeapHeader, bytecode: [*]const u8, bytecodeLength: usize, captureCount: usize,
  input: *const u8, length: usize, wide: bool,
  code: ?*const u8,                      // from codeFor, resolved once per Matcher
  literal: u8                            // the LITERAL_* kind when the program is a whole literal
}
impl Matcher {
  @inlineAlways pub unsafe fn make<'a>(realm: Realm<'a>, program: ValueBits, input: ValueBits) -> Matcher
  /// The match at or after start into out (unchanged without one); RegExpTimeout, OOM and
  /// RegExpValidationError as the interpreter fails today.
  @inlineAlways pub effect fn find<'a, H: InterruptHooks>(self: &mut Self, hooks: &mut H, realm: Realm<'a>, start: usize, out: &mut Captures) -> bool
    ! OutOfMemoryError | RegExpTimeout | RegExpValidationError ? &mut Allocator
}
```

`find`:

1. `start > length` or `length > i32.MAX`: `RegExpValidationError` (as today).
2. `code` non-null: `runNative` (below). `RUN_HIT`: copy the registers into `out` (`placeInline`
   or a spill list, exactly as `REOP_match` does in `regexp_exec.execute`), validate with
   `validateCaptures`, return true. `RUN_MISS`: false. `RUN_BAIL`: `noteBail`, go on to 3.
3. The literal fast paths (`literalInto8/16`) for a whole-literal program, then
   `RegExpExecutor.match8` or `match16` with the one interrupt closure, then validation. This is
   today's code moved, not changed.

`runNative` keeps the run block, 32 registers and `UNDO_INLINE` (256) stack words on the native
stack (`Intrinsic.stackAllocate`), a spill list for more than 32 registers (`spillRegisters`'s
rule), and a heap list for a stack that grows:

```
loop {
  status = call code(&mut run)
  RUN_POLL: if interrupted() { fail RegExpTimeout }  run.budget = INTERRUPT_COUNTER_INIT
  RUN_GROW: grow: the first growth copies the inline words into a heap list of 2 * capacity;
            later ones double the list (List.appendRepeated). run.stack, run.capacity updated.
  RUN_HIT, RUN_MISS, RUN_BAIL: return status
}
```

`INTERRUPT_COUNTER_INIT` and `UNDO_INLINE` move from `regexp_exec.silk` to `regexp_native.silk`
(both the interpreter and this loop use them).

Callers after the change:

| Caller (`engine/src/`) | Today | After |
| --- | --- | --- |
| `js_regexp_intrinsics_exec.execute` | `executeFlat` | `Matcher.make`, `find`, `RegExpMatch` from `out` |
| `js_regexp_intrinsics_exec.matchInto` | `executeInto` | `Matcher.make`, `find` |
| `js_regexp_intrinsics_exec.matchLatin1` | `narrowInto` | deleted; `latinReplace` holds a `Matcher` |
| `js_regexp_intrinsics_exec.answer` | `literalInto8/16`, then `executeInto` | `Matcher.make`, `find` (the matcher does the literal path when there is no code) |
| `js_regexp_intrinsics_symbols.latinReplace` | `literalSpots8`/`literalMatches8`/`findLiteral8` for literals, else `matchLatin1` per match | literal paths unchanged when `matcher.code` is null; one `Matcher` for the whole replace otherwise |
| `optimizedReplace`, `optimizedCallbackReplace`, `optimizedMatch`, `searchSplit` | `matchInto` per match | one `Matcher` per call, `find` per match |

`executeInto`, `narrowInto` and `executeFlat` are deleted. The Matcher is also where the literal
check moves behind the code check, so a compiled program never pays `literalHint`.

### 3.4 What the interpreter pays

Without a JIT host the only additions on an exec are `codeFor`'s null test (the runtime is at hand
from the realm) and the `Matcher` struct, which stays in registers (`@inlineAlways`). The refactor
must keep the interpreter within 0.5% in cachegrind instructions on all eight benchmarks
(`engine/scripts/v8bench.py --instructions old new`); RegExp is the one to watch, and the
refactor removes per-match header reads in the replace loops, so it should drop.

## 4. JIT: the regexp compiler

Files (`jit/src/`):

| File | Contents |
| --- | --- |
| `regexp_x64.silk` (new) | `compile(bytecode: &[u8], wide: bool) -> Compiled ! OutOfMemoryError | UnboundLabelError` where `Compiled` is `Code` or a `Refusal`. Decode, support check, per-opcode templates, shared routines |
| `regexp_x64_search.silk` (new) | The search loop: prefix, hints, skips (SSE2 and byte tables) |
| `regexp_x64_tables.silk` (new) | Byte tables built at compile time: class membership, case folds, `\s`, `\w`, line terminators |
| `regexp_x64_tests.silk` (new) | In-process differential tests (section 8.1) |
| `jit_regexp.silk` (new) | The host: storage lent to the engine, the compile hook, publishing, check mode, stats, dump |
| `asm_x64.silk` | New instructions (4.8) |

### 4.1 Decode and refusal

`decode(bytecode)` walks `[RE_HEADER_LEN, RE_HEADER_LEN + bytecodeLength)` with
`regexp_opcodes.opcodeSize` (and the variable sizes of `REOP_range*`, `REOP_CLASS*`,
`REOP_back_reference*`, as `regexp_exec.execute` computes them), recording each instruction's start
and every jump target, and reads the trailer (`FLAG_HINT`: kind, literal run, pivot, first-unit
bitmap, run bytes or units, skip plan). It recognizes the search prefix: when the sticky flag is
clear, `split_goto_first`, `any`, `goto` at the program's start (11 bytes); the body starts after it.

`Refusal` (each a `--jit-stats` counter, `regexp-refused-<reason>`):

| Reason | When | Until |
| --- | --- | --- |
| `wide-unicode` | `wide` and the u or v flag | R5b |
| `wide-fold` | (never refused: units above 255 in a case-insensitive step bail at run time, 4.5) | |
| `size` | bytecode longer than 16 KiB, or code over 256 KiB | permanent |
| `memory` | code memory exhausted | permanent |

Everything else compiles. Before R4 lands, the opcodes of R4 are refusals too (`unsupported-<op>`),
so the stats show what is missing.

### 4.2 The machine in registers

The code uses the interpreter's model (`regexp_exec.Machine`): a register file of i64, and one
stack of words holding undo entries (`[index, old value]`) and frames. It owns the frame format
(the engine never reads the stack's words):

| Frame | Words | Layout |
| --- | ---: | --- |
| split, lookahead, negative lookahead | 3 | `[resume address, position, base << 2 | kind]` |
| star (greedy one-unit loop) | 4 | `[floor, resume address, position, base << 2 | 3]` |

Kinds as in `regexp_exec`: 0 split, 1 lookahead, 2 negative lookahead, 3 star. Links are word
indices, not addresses, so a stack that moves (`RUN_GROW`) stays valid.

| Register | Holds |
| --- | --- |
| `rdi` | the run block |
| `r8` | subject base |
| `r9` | subject length |
| `r10` | position |
| `r11` | `top` |
| `r12` | stack base address (reloaded after an exit) |
| `rbx` | `capacity` (reloaded after an exit) |
| `r13` | `base` |
| `r14` | registers base |
| `r15d` | poll budget |
| `rax`, `rcx`, `rdx`, `rsi`, `rbp` | scratch (`rbp` saved and restored) |

Prologue: push `rbx`, `rbp`, `r12` to `r15`; load the subject, length, stack, capacity, registers;
if `resume` is set, load `r10`, `r11`, `r13`, `r15d` and `jmp [resume]`; else `r10 = start`,
`r11 = r13 = 0`, `r15d = budget`, registers `[0, live)` set to -1 (16-byte stores of
`pcmpeqd`-made all-ones for counts above 4), then the search (4.4).

Exit: `exitWith(status, resumeLabelInRax)` is one shared tail: store `r10`, `r11`, `r13`, `r15d`
and `rax` into the block, pop, `mov eax, status`, `ret`. `RUN_HIT` and `RUN_MISS` share it without
the stores.

### 4.3 Templates

`fail` below is the shared backtrack routine (4.5). `ensure(n)` is `lea rdx, [r11 + n]; cmp rdx,
rbx; ja grow_here`, where `grow_here` is an out-of-line `lea rax, [rip + site]; jmp growExit` and
`site` is the first instruction of the template that contains the `ensure`: after the stack grows
the whole template runs again from its start, reading its inputs again (only `r10`, `r11`, `r13`
and `r15d` survive an exit). A STAR template therefore scans again; that is rare and harmless. `poll(L)`
is `dec r15d; jz cold: lea rax, [rip + L]; jmp pollExit`. Narrow (Latin-1) subjects; section 4.6
gives the wide forms.

| Opcode | Code |
| --- | --- |
| `char c` runs (consecutive `REOP_char`) | `c > 255` in the run: `jmp fail`. Else `lea rax, [r10 + n]; cmp rax, r9; ja fail`, then compare 8, 4, 2 and 1 bytes at `[r8 + r10 + k]` against immediates (`mov rcx, imm64; cmp [mem], rcx` for 8), `jne fail` each; `mov r10, rax` |
| `char_i c` | `cmp r10, r9; jae fail; movzx eax, byte [r8 + r10]`, then the units whose fold is `c` (4.7): one compare, two compares, or `or eax, 0x20; cmp` when the set is a letter's two cases, else a byte table; `inc r10` |
| `char32`, `char32_i` | narrow: `jmp fail` (no Latin-1 unit folds to an astral character) |
| `dot` | bounds; `cmp al, 10; je fail; cmp al, 13; je fail`; inc |
| `any` | bounds; inc |
| `space`, `not_space` | bounds; `cmp byte [table_space + rax], 0; je/jne fail`; inc |
| `line_start` / `line_end` | `test r10, r10; jnz fail` / `cmp r10, r9; jne fail` |
| `line_start_m` / `line_end_m` | position test, then the unit before (after) through the line-terminator table |
| `goto L` | `poll(L)`; `jmp L` (the interpreter charges a poll on every taken goto) |
| `split_goto_first L` | `ensure(3)`; frame `[next, r10, r13 << 2]`; `r11 += 3; r13 = r11`; `jmp L` |
| `split_next_first L` | the same with `[L, ...]` and fall through |
| `STAR x` (greedy `x*`, one unit) | inline scan of `x` from `r10` to `rcx = end` (4.4's loops for classes, `char`, `dot`, `any`, `\s`); if `rcx > r10`: `ensure(4)`, star frame `[r10, exit, rcx - 1, r13 << 2 | 3]`; `r10 = rcx`; continue at the exit |
| `PLUS x` | as STAR at the back edge, exactly as `regexp_exec` arm 49 |
| `lookahead L`, `negative_lookahead L` | push a frame of kind 1 or 2 resuming at `L` |
| `lookahead_match` | `jmp finishPositive` |
| `negative_lookahead_match` | `jmp finishNegative` |
| `save_start i`, `save_end i` | `save(2i or 2i + 1, r10)` (below) |
| `save_reset a b` | `save(j, -1)` for `j` in `[2a, 2b + 2)` |
| `set_i32 r v` | `ensure(2)` BEFORE `call saveChecked(base + r, v)` |
| `set_char_pos r` | `ensure(2)` BEFORE `call saveChecked(base + r, r10)` |
| `check_advance r` | `cmp [r14 + 8(base + r)], r10; je fail` |
| `loop r L` | `ensure(2)` BEFORE counter `- 1` with `call saveChecked`; nonzero: `poll(L)`, `jmp L` |
| `loop_split_*`, `loop_check_adv_split_*` | `ensure(5)` FIRST (covering both `saveChecked`'s 2-word undo entry and the 3-word split frame so `RUN_GROW` never double-decrements the counter); then `loopSplit` of `regexp_exec` in order: decrement with `saveChecked`; `counter > limit` (unsigned): `poll`, jump; `check` and same position and `counter != limit`: `jmp fail`; `counter == 0`: fall through; else push the split frame as `split_*` does |
| `word_boundary(_i)`, `not_word_boundary(_i)` | the units before and after through the `\w` table (narrow: `_i` is the same table), compare |
| `back_reference(_i) n...` | the first candidate capture whose two registers are set; compare its units with the subject's from `r10` (forward) or backward to `r10` (`backward_` forms), `_i` through the fold table; `r10` moves past it. Out-of-line per program, one routine per form |
| `range`, `range_i`, `range32`, `range32_i` (no bitmap) | bounds; byte table of the Latin-1 members, computed at compile time from the ranges (folded for `_i`); inc |
| `CLASS`, `CLASS_I` | bounds; byte table expanded from the instruction's 32-byte bitmap; inc |
| `prev` | `test r10, r10; jz fail; dec r10` |
| `match` | `mov eax, RUN_HIT`, epilogue |
| `invalid`, `HINT_OPCODE` | never reached; `ud2` |

`save(i, v)`, the interpreter's `Machine.save(check = false)`: `site: ensure(2); mov rax, [r14 +
8i]; cmp rax, v; je done; mov qword [r12 + 8 r11], i; mov [r12 + 8 r11 + 8], rax; add r11, 2;
mov [r14 + 8i], v; done:`. Saving the value a register holds logs nothing, as in the interpreter.
(`ensure` comes first so that a growth exit happens before anything is written; the interpreter
reserves only when it logs, which needs no different answer: growing early changes no result.)

`saveChecked(i, v)` (`check = true`) is a shared routine (`call` and `ret` inside the code, the only
internal calls): it scans the undo words from `top` down to `base` for index `i` and logs only when
it finds none. The routine takes `i` in `ecx` and `v` in `rdx`. Every caller template MUST emit
`ensure(2)` (or `ensure(5)` for `loop_split_*`) **before** `call saveChecked` so `saveChecked`
itself never branches to `growExit` with a return address on the native stack.

### 4.4 The search

What `regexp_exec.execute` does on every exec before its loop (read the hint, compute `startPc`,
`skipPc`, `skipOp`, `setAt`, run `literalSearch`) is decided at compile time.

| Program | Code |
| --- | --- |
| sticky | the body at `start`, no prefix frame |
| `HINT_ANCHORED` | `start != 0`: `RUN_MISS`; else the body with no prefix frame (narrow; wide unicode keeps the prefix, as the interpreter does) |
| `HINT_LITERAL` | the literal search below; found at `p`: registers 0 and 1 are `p` and `p + count`, `RUN_HIT`; else `RUN_MISS` |
| `HINT_REQUIRED` | the literal search from `start`; not found: `RUN_MISS`; found: go on (the position found is not a start, only a proof that a match may exist) |
| any other non-sticky | the prefix loop |

The prefix loop is the bytecode prefix's meaning (`split_goto_first`, `any`, `goto`) unrolled:

```
  [first skip, only when the plan's first step consumes: r10 = skip(start); r10 >= r9: RUN_MISS]
attempt:
  ensure(3); frame [retry, r10, r13 << 2]; r11 += 3; r13 = r11
  jmp body
retry:                    ; fail resumed the prefix frame: every undo entry above it is undone
  cmp r10, r9; jae fail   ; the prefix's `any` at the end: fail, which finds no frame: RUN_MISS
  inc r10
  [skip: r10 = skip(r10)] ; the interpreter's `any` at skipPc
  poll(attempt)           ; the prefix's `goto`
  jmp attempt
```

The skips sit exactly where `execute` has them: once before the loop when the plan names a
consuming first step (`skipOp` nonzero and not `line_start`, where `execute` returns false for a
skip that reaches the end), and in the prefix's `any` whenever the trailer's plan names a first
step (`planFirst` nonzero) and either a skip opcode or a first-unit set. Programs without a plan
have no skip, as in the interpreter.
A skip inside the loop that reaches `length` leaves `r10 = length` and the body is tried there, as
in the interpreter (it fails at once when the first step consumes).

The skip is the interpreter's choice made at compile time: `skipToSet` when there is a first-unit
set and the plan's opcode is neither `char` nor `line_start` (`viaSet`), else `skipAhead` for the
opcode. Each becomes code:

| Interpreter skip | Code |
| --- | --- |
| `skipAhead`, `char c` (`findUnit`) | SSE2: `movdqu xmm0, [r8 + r10]; pcmpeqb xmm0, xmm1` (xmm1 = 16 copies of `c` from the data area); `pmovmskb eax, xmm0; test eax, eax; jnz found` (`bsf`); 16 units a step |
| `skipToSet` with 1 to 3 members (`findAny`) | the same with three compares joined by `por` |
| `skipToSet` with more members | byte-table loop: `movzx eax, byte [r8 + r10]; cmp byte [set + rax], 0; jne found; inc r10; cmp r10, r9; jb loop` |
| `skipAhead`, `char_i`, `space`, `not_space`, `CLASS`, `CLASS_I`, `range*` | the byte-table loop with that step's table (for `char_i`, the folded units' table) |
| `skipAhead`, `line_start` | `r10 = r9` |

SIMD reads follow `Narrow.findUnit`: while 16 units remain, aligned to nothing; then, when the
subject has at least 16 units, one overlapping block ending at `length`, with the lanes before
`r10` shifted off; else units one at a time. No read crosses `length` (A3).

The literal search is `literalSearch` with its constants inlined: the pivot unit (the compiler's
least common unit) for subjects longer than 64, the SIMD scan for it, then the run compared a word
at a time against the run bytes, which are copied into the code's data area.

### 4.5 Shared routines

`fail` (the interpreter's `Machine.backtrack` and the poll its caller charges):

```
fail:
  test r13, r13; jz miss                          ; no frame: RUN_MISS
undo:
  cmp r11, r13; jbe frame
  mov rax, [r12 + 8 r11 - 16]; mov rcx, [r12 + 8 r11 - 8]; mov [r14 + 8 rax], rcx; sub r11, 2; jmp undo
frame:
  mov rcx, [r12 + 8 r13 - 8]; mov edx, ecx; and edx, 3
  cmp edx, 3; je star
  mov rax, [r12 + 8 r13 - 24]; mov r10, [r12 + 8 r13 - 16]   ; resume address, position
  lea r11, [r13 - 3]; shr rcx, 2; mov r13, rcx                ; pop
  cmp edx, 1; je fail                                         ; a lookahead frame: keep backtracking
  dec r15d; jz pollExit                                       ; rax is the resume address
  jmp rax
star:                                                         ; position > floor: retry one lower, keep the frame
  mov r10, [r12 + 8 r13 - 16]; mov rax, [r12 + 8 r13 - 24]
  cmp r10, [r12 + 8 r13 - 32]; jbe last
  lea rdx, [r10 - 1]; mov [r12 + 8 r13 - 16], rdx; jmp resumed
last: lea r11, [r13 - 4]; shr rcx, 2; mov r13, rcx
resumed: dec r15d; jz pollExit; jmp rax
```

The interpreter undoes before it reads the frame and charges one poll per resumed frame; the code
does the same. `finishPositive` and `finishNegative` are `Machine.finishPositive` and
`Machine.finishNegative` written in assembly, loop for loop (the positive one rewrites frame links
into span ends and compacts the undo entries, so later backtracking restores what the lookahead
wrote). They are the longest routines and are emitted only for programs with lookaheads.

`pollExit` and `growExit` are `exitWith(RUN_POLL)` and `exitWith(RUN_GROW)`.

### 4.6 Widths and unicode

| Stage | Subjects | Differences from narrow |
| --- | --- | --- |
| R3, R4 | Latin-1, any flags | (above) |
| R5a | UTF-16, no u or v flag | 16-bit loads (`movzx eax, word [r8 + 2 r10]`); units above 255 in classes: a range test after the byte table (inline compares for up to 4 ranges, else a binary search over the program's own range table copied to the data area); `char_i`, `range_i`, `CLASS_I`, `back_reference_i` and `word_boundary_i` on a unit above 255: `RUN_BAIL` (4.7); SSE2 skips with `pcmpeqw`; `char32`: `jmp fail` |
| R5b | UTF-16 with u or v | surrogate pairs in `char32`, `dot`, `any`, classes, `prev` and back references, the start moved back into a pair (`execute`'s rule), the search prefix stepping by code point and no SIMD skip (the interpreter's `oneUnit` is false there). Until R5b these programs are refused for wide subjects |

### 4.7 Tables built at compile time (`regexp_x64_tables.silk`)

The compiler imports `silkjs.unicode_case` (`UnicodeCase.canonicalize`, `isSpace`, `isWordByte`),
so every table is the interpreter's own function evaluated for 256 units:

- `fold[u]` for `u < 256`: `regexp_exec.foldCode(u, unicode)` (u16). For `char_i c`, the units
  `u < 256` with `fold[u] == c`; for `range_i`, the units whose fold is in a range; for
  `back_reference_i`, the 512-byte table itself in the data area.
- `space[u]`, `word[u]`, `terminator[u]`: one byte each.
- Class tables: 256 bytes, 1 for a member. A program with more than 16 distinct tables uses 32-byte
  bitmaps with `bt` instead (`regexp-bitmaps` stat).

Wide subjects: a case-insensitive step that reads a unit above 255 exits with `RUN_BAIL`. The
matcher reruns the exec in the interpreter (A5 holds trivially) and notes the bail; 16 bails make
that width interpreted for the program. Folding beyond Latin-1 natively (the `unicode_case` tables
in the data area) is left out until a benchmark shows wide case-insensitive matching.

### 4.8 Assembler additions (`jit/src/asm_x64.silk`)

`movdquLoad(Xmm, Mem)`, `movdqaLoad(Xmm, Mem)`, `pcmpeqb(Xmm, Xmm)`, `pcmpeqw(Xmm, Xmm)`,
`pcmpeqd(Xmm, Xmm)`, `por(Xmm, Xmm)`, `movdquStore(Mem, Xmm)`, `pmovmskb(Reg, Xmm)`,
`bsf(Width, Reg, Reg)`, `bt(Width, Reg, Reg)` and `btMem(Mem, Reg)` for bitmaps, `align(n)`
(fills with `int3`), `bytes(&[u8])` for data after the code, and `leaLabel` for data labels (exists).
Each gets encoding fixtures in `asm_x64_fixtures.silk`, checked by `jit/scripts/encodings.py
--check`. Step 1 adds instructions to the same file; the two sets do not overlap.

### 4.9 The host (`jit/src/jit_regexp.silk`)

- `Options.regexp: u32` (threshold; 0 off) and `Options.regexpCheck: bool`, shell flags
  `--jit-regexp=N` (default 2 whenever `--jit`, `--jit-baseline` or `--jit-opt` is given) and
  `--jit-regexp-check`. Plain `--jit-regexp` is 2.
- `attach` (called from `jit_runtime.attach` when `options.regexp != 0`): storage for 4,096 entries
  and 4,096 counters in the `Jit`, `js_regexp_native.setCompiler(...)` with `jitRegExpHot`.
- `export "C" fn jitRegExpHot(opaque, runtime, program, wide)`: reads the program's bytes
  (`HeapCell.shortPayload<FlatString>`, read only), `regexp_x64.compile`, publishes the code into
  the JIT's `CodeMemory` (one `CodeBlock` per program; blocks are kept in `Jit.regexpBlocks` and
  dropped with the `Jit`), then `link`. A refusal: `refuse`. Allocation failure, code memory
  exhaustion and a full table count as refusals of their own kind. It runs on the system allocator,
  as `jitHotFunction` does, and never touches the JavaScript heap besides the program's count that
  `link` takes.
- Check mode: the code linked is a trampoline `extern "C" fn jitRegExpChecked(run) -> u32` that
  calls the real code (found by `run.program` in a map the host keeps), passes `RUN_POLL` and
  `RUN_GROW` back to the engine unchanged, and on `RUN_HIT` or `RUN_MISS` runs
  `RegExpExecutor.match8/16` on the same program, subject and start (an interrupt closure that
  answers false) and compares the answer and every capture. A difference prints the program's
  bytes in hex, the subject (escaped), the start and both answers to stderr, then traps
  (`Intrinsic.trap("regexp check")`). `RUN_BAIL` passes through. The engine is unaware of check
  mode.
- Stats (`--jit-stats`): `regexp-compiled`, `regexp-refused-*`, `regexp-runs` (sum of entry
  runs), `regexp-bails`, `regexp-polls`, `regexp-grows` (the last two counted by the matcher only
  when a table is attached: two counters in `RegExpNativeTable`), `regexp-bytes`, `regexp-ns`
  (compile time).
- Dump (`--jit-dump`): `jit: regexp code at 0xADDR size N program 0xCELL width narrow|wide
  captures C`, and the bytecode disassembled one opcode per line (`regexp_x64.describe`), so
  `tools/breakdown.py` can attribute regexp code (category `code:regexp`, section 9).

## 5. Correctness of regexp code

Why the answers are the interpreter's:

- **Same machine.** Every opcode's template performs `regexp_exec.execute`'s arm for it, on the
  same registers, with the same undo entries and frames, in the same order. Templates that
  specialize (literal runs, byte tables, folded sets, the STAR scan) compute the same predicate on
  each unit as the arm's helper, from tables built by calling that helper.
- **The prefix loop** pushes the frame the prefix's `split_goto_first` pushes and resumes where its
  `any` would; skipping a position the first step cannot match is the interpreter's own skip.
- **Exits.** `POLL` and `GROW` store the whole continuation; nothing lives in a register across them
  but what the block saves (`r10`, `r11`, `r13`, `r15d`). `BAIL` discards the run; the interpreter
  starts the exec afresh, and the registers and `out` of the failed native run are not used.
  `out` is written only on `RUN_HIT`.
- **Memory safety (A3).** Every unit read is after a bounds test on `r10` or inside a SIMD block
  proven inside `[0, length)`. Register indices come from validated bytecode below the live count.
  Every stack write follows an `ensure`.
- **No reentry (A4).** The code calls nothing; the host compiles only from `codeFor`, which runs
  before any code of the exec. A JavaScript callback (a replace function) runs between `find`
  calls, never inside one. A program's code is never freed while the runtime lives.
- **Interrupts.** The code charges the same poll events as the interpreter (every taken `goto`,
  `loop` iterations, `loop_split` back edges, resumed frames, the prefix's `goto`) against the same
  budget, so a runaway pattern is interruptible at the same intervals.
- **Out of memory.** A stack that cannot grow fails with `OutOfMemoryError` at the same point the
  interpreter's `growUndo` would, mapped to the same JavaScript error by the callers.

## 6. Tier-up policy

- Count: once per `Matcher.make` (one per exec, test, replace, split or match call, not per match
  found), plus one per 256 subject units, capped at the threshold. Threshold 2: a program is
  compiled on its second use, or on its first when the subject has 256 units or more. V8 compiles
  on the second execution as well, and immediately for long subjects.
- Width: a program is compiled for the width it is running on. The other width is compiled on its
  first use after that (the program is known hot).
- Refused or bailing widths stay interpreted for the runtime's life.
- One-shot dynamic patterns (`new RegExp(s)` in a loop with a different `s` each time) never reach
  the threshold and are never retained.

## 7. Direct builtin calls

### 7.1 Today

Baseline code calls a native through its call stub (`jit/src/baseline.silk`, the `native` label of
the call stub): `SERVICE_CALL | CALL_NATIVE`, the host's service entry, `js_vm.baselineService`,
`baselineCallNative` (class test, `f.call` retarget test, building the bare frames, the realm from
the caller's bytecode), `baselineNative` (the interrupt charge, `callKind`, a chain of tests:
string method, Math, lean answer, `quickTarget`, `String(n)`, `stringReplaceRealm`, `quick`,
`quickWrite`, `regexpExecRealm`), then `quickExec` or `quickReplace`. That is 387 instructions per
call before the matcher, and `match`, `split` and replace with a function take the generic native
call (`callPlain`, `genericFamilies`, `js_string_intrinsics_regexp.call`, the dispatch on the
RegExp's symbol methods): about 8,000 per call. Optimized code has a special case for
`Array.prototype.push` and `pop` only (`calls.NATIVE_PUSH`/`NATIVE_POP`, chosen by name,
`SERVICE_ARRAY`, the callee compared with a kept snapshot of the native).

### 7.2 The direct id (`engine/src/js_direct_natives.silk`, new)

```
pub const DIRECT_NONE: u8 = 0
pub const DIRECT_ARRAY_PUSH: u8 = 1
pub const DIRECT_ARRAY_POP: u8 = 2
pub const DIRECT_REGEXP_EXEC: u8 = 3
pub const DIRECT_REGEXP_TEST: u8 = 4
pub const DIRECT_STRING_REPLACE: u8 = 5
pub const DIRECT_STRING_MATCH: u8 = 6
pub const DIRECT_STRING_SPLIT: u8 = 7
pub const DIRECT_STRING_SEARCH: u8 = 8
pub const DIRECT_COUNT: u8 = 9
/// The id of the native made with id and protocol (DIRECT_NONE for a data function).
pub fn directOf(id: NativeFunctionId, protocol: NativeCallProtocol) -> u8
/// The atoms of the names the direct natives are called by ("push", "pop", "exec", "test",
/// "replace", "match", "split", "search"), indexed by id; 0 for a name the runtime has no atom
/// for yet (then no code read a property by it). Looks the names up without creating atoms.
pub unsafe fn atomsOf(runtime: *mut HeapHeader) -> [u32; 9]
/// The answer of the native `which` (of realm) for receiver and arguments, or none with nothing
/// changed: the caller then makes the full call. Never throws and never runs JavaScript: what
/// would do either declines.
pub effect fn answer<H: ...>(hooks, memory, realm, which: u8, receiver: ValueBits, argv: &FrameSlots) -> Option<ValueBits> ? &mut Allocator
```

`NativeFunctionData` (`js_core_types.silk`) gains `pub direct: u8`, set with `callKind` wherever a
native function is made (`js_native_functions`, the same places that call `callKindOf`). The
struct stays 24 bytes (a test asserts it with `Layout.of`). `BaselineLayout` gains `nativeClass`
(`JS_CLASS_C_FUNCTION`) and `nativeDirect` (the offset of `direct` from the object's header, found
by `layout()`'s probing, as `closureBytecode` is).

`answer`'s arms:

| Id | Arm |
| --- | --- |
| `ARRAY_PUSH`, `ARRAY_POP` | `nativeFunctions.quickPush`, `quickPop` (moved from `baselineLight`) |
| `REGEXP_EXEC`, `REGEXP_TEST` | `regexpExec.quickExec(..., test)` |
| `STRING_REPLACE` | two arguments: `regexpSymbols.quickReplace` (a string replacement; a function replacement declines and takes the full call) |
| `STRING_MATCH`, `STRING_SPLIT`, `STRING_SEARCH` | `js_string_intrinsics_regexp.quick(which, ...)` (new): a string receiver and a RegExp argument whose layout `regexpSymbols.standard` proves: `optimizedMatch`, `searchSplit` (with `quickSplit`'s form), the search body; otherwise none |

### 7.3 Baseline: `SERVICE_DIRECT`

`SERVICE_ARRAY` (11) becomes `SERVICE_DIRECT` (11) in `js_baseline.silk`; `ARRAY_POP` goes. The
request is `SERVICE_DIRECT | which << 8 | CALL_METHOD`; `base` is the callee's cell, the receiver
the cell before it (a method call) or undefined, then `count` borrowed arguments. Answers: 0 with
the owned result in `record.result`, or 2 declined with nothing changed. Nothing it does throws.

`js_vm.baselineService` sends `SERVICE_DIRECT` to `baselineDirect` (new, `@inlineNever`):

1. The interrupt charge of `baselineNative` (due: decline, and the full call polls).
2. The realm is the native's own (`NativeFunctionData.realm()`), read from the callee: no frame,
   no caller bytecode.
3. Bare frames stay bare: no arm runs JavaScript or reads the frame chain. They are built only
   when `memory.profiling()`, as `baselineLight` does, so an allocation profile names the frames.
4. `js_direct_natives.answer`.

The call stub's native path in `jit/src/baseline.silk` (today: `native:` sets
`SERVICE_CALL | CALL_NATIVE`) becomes:

```
native:                                   ; rdi = the callee object, not a bytecode function
  cmp word [rdi + objectClass], nativeClass ; jne plain
  movzx eax, byte [rdi + nativeDirect]
  test eax, eax ; jz plain
  shl eax, 8 ; or eax, SERVICE_DIRECT | method
  mov ecx, eax ; (r8, r9 as for SERVICE_CALL) ; engineCall
  test eax, eax ; jnz plain                 ; declined: the frameless native call
  load record.result ; jmp after
plain:
  mov ecx, SERVICE_CALL | method | CALL_NATIVE ; jmp serviced
```

The decline costs one more service call than today, and declines are what the stats watch
(`direct-calls`, `direct-declined` per id, counted in `BaselineEnv` like `SERVICE_CALLS_OFFSET`).

### 7.4 `baselineNative` and `baselineCallNative` after

`baselineNative` loses its `stringReplaceRealm` and `regexpExecRealm` arms (direct ids reach
`baselineDirect` first, and a declined direct call means the quick form declined, so the arms
would decline again). `SERVICE_ARRAY` leaves `baselineLight`. The interpreter's own frameless
paths (`quickInline` and friends) are unchanged.

### 7.5 Optimized code: `call.builtin`

`Op.Call`'s immediate has no room for a builtin id next to its flags (bits 0 to 27 are taken and
the sign bit must stay clear), and the 2-bit `NATIVE` field only names push and pop. Direct calls
get their own op instead:

| Op | Text | Meaning |
| --- | --- | --- |
| `CallBuiltin` | `vN = call.builtin exec f, r` (after its `call.arg` run) | A method call (`a` the callee, `b` the receiver) that asks the engine for the direct answer of builtin `which` when `f` is a native whose `direct` byte is `which`, and makes the ordinary call otherwise. `k = which << 8 | argument count`. Same `call.arg` run, same exit, same owned result as `call` |

`ssa_calls.countOf` and the backend's call-area code treat `CallBuiltin` as a `Call` with no flags;
`ssa_calls.builtinOf(inst)` returns `which`. The printer names ids with `js_direct_natives.name`.

Translation (`jit/src/ssa_translate.silk`, the `x.push(v)` and `x.pop()` test in its call
translation): `FunctionInput.arrayPush` and `arrayPop` become `builtinAtoms: [u32; 9]`, filled by
the host from `js_direct_natives.atomsOf(runtime)`. A method call whose callee was read (`readOf`,
the `get_field2` before the call) under atom `a` with `builtinAtoms[w] == a` for some `w` becomes
`call.builtin w`, with the same `self.leaves` condition as today until step 4 removes it. No arity
rule and no snapshot or kept object: the test is the callee's `direct` byte at run time, and each
arm declines what it does not answer, so any callee and any argument count is correct.

Verifier (`ssa_calls.wellFormed`): the rules of a plain method `Call` (the `call.arg` run before
it, function and receiver values, an owned result), `which` in `[1, DIRECT_COUNT)`, and no bits of
`k` besides `which << 8` and the count.

Lowering, today's backend (`x64_backend.silk`, where the `NATIVE_PUSH` template is): the stub's
sequence above inline, with `SERVICE_DIRECT`; declined: the site's ordinary call lowering. Step 1's
backend: the same as one out-of-line call out with step 1's link (a safepoint with a stack map:
the engine may allocate and drain), the fast test inline (`cmp tag`, class, `direct` byte: 4
instructions, hoisted when the callee is loop invariant). Step 4's general path (its section 2.5,
"Step 5 replaces the native function case") is where `call.builtin`'s declined path lands.
Exceptions take the call's exception exit (`HOW_CALL_THREW`); there is no deopt on a decline.

### 7.6 Result arrays and replace loops

These are engine work in `js_regexp_intrinsics_exec.silk` and `js_regexp_intrinsics_symbols.silk`,
each measured on its own (section 10, R7):

- `buildResult` reads the flags and capture count from the program on every call: the caller has
  them (`Matcher.captureCount`, flags read once in `quickExec`); pass them.
- `capturePiece` goes through `Intrinsic.catchFailure` per capture: one failure scope around the
  loop, with the filled prefix published on failure as today.
- `resultArray` retains the realm's result shape per array: unavoidable (the array holds a count),
  but the shaped array allocation and its four slot writes become one `allocate.shapedArrayWith`
  that writes `length`, `index`, `input` and `groups` while the cell is fresh (no `setSlot` checks).
- Global replace, match and split keep one `Matcher` per call (3.3), so a program's code, header
  and literal kind are resolved once per call instead of once per match.
- Per-result target: at most 400 instructions for a result of up to 4 captures, against 727
  (`buildResult` and `resultArray` self) today.

### 7.7 R8: `regexp.exec` in optimized code (after step 3)

When the receiver is proven a RegExp of the realm's result-compatible layout (the receiver's shape
is the RegExp shape with `lastIndex` writable, the prototype watched with the builtin `exec`), and
step 3's escape analysis is in:

| Op | Text | Meaning |
| --- | --- | --- |
| `RegExpExec` | `vN: i32 = regexp.exec r, s` | Runs `quickExec`'s match part through the helper `REGEXP_MATCH` (a safepoint): lastIndex read and written, the realm's last match recorded (the legacy statics need it), captures copied into the frame's capture area `Function.captureAreas[k]`. Result 1 on a match, 0 on none, 2 when the quick form declines (then the code calls `exec` through `call.builtin`) |
| `CaptureAt` | `vN: i32 = capture.at a, i` | Offset `i` of capture area `a`, read right after `regexp.exec` (step 1 keeps it in registers) |
| `RegExpResult` | `vN: ref = regexp.result r, s, a` | A virtual object for step 3's analysis: kind `RegExpResult`, fields `length` (constant: captures), `index` (`capture.at a, 0`), `input` (`s`), `groups` (undefined), and elements `i` as virtual substrings |
| `Substring` | `vN: value = substring s, b, e` | A virtual string; `b < 0` means undefined |

Folding in `ssa_escape` (extends step 3's 7.2 and 7.3 for this kind): `get.field length` of the
result is the constant; `get.elem` with a constant or bounded index gives the element; `length` of a
virtual substring folds to `e - b` **ONLY when `b >= 0` is proven** (guarded or statically
non-optional; when `b < 0`, `result[i]` is `undefined` and `.length` MUST exit/throw `TypeError`);
truthiness of one is `b >= 0 && e != b`; `typeof` is "string" or "undefined". Anything else
materializes: on the main path through `REGEXP_RESULT` (`buildResult`), and a substring through
`unitStrings.substring`. Exits name the virtual result with an `ObjectRecord` of kind
`RegExpResult` (capture area copied into the exit record), and `jitFrameExit` materializes it
through a dedicated **non-collecting** `buildResultForExit` (using `takeForExit` / non-GC allocation,
obeying Step 3 §10.3's no-GC-during-exit invariant).

The legacy statics stay exact because `regexp.exec` records the last match itself. The goldens
(8.4) show `Exec`'s loop with no allocation.

## 8. Tests

### 8.1 In process: `jit/src/regexp_x64_tests.silk`

A Silk test file that compiles programs with `RegExpCompiler.compile`, compiles them with
`regexp_x64.compile`, publishes them into a test `CodeMemory`, and compares `runNative` (a test
copy of the matcher's loop, with a configurable initial capacity and budget) against
`RegExpExecutor.match8`/`match16` for every start position of every subject:

- The fixture families of `engine/scripts/verify_regexp.py`'s `fixtures()` that compile, rewritten
  as Silk literals (anchors and flags, escapes, classes, case folding, groups and lookarounds,
  quantifier progress, the 160 generated patterns with all binary subjects up to length 3), and the
  long cases (undo logs past 256 words, 96 nested groups, `a{20001}`).
- Each case also runs with capacity 4 (every push grows: `RUN_GROW` resumption) and budget 1
  (every poll event exits: `RUN_POLL` resumption), so both resumptions are tested at every site.
- Wide subjects with units above 255 for every case-insensitive program: answers match after the
  bail.
- A subject placed so that its last unit is the last byte of a mapped page followed by a
  `PROT_NONE` page (made with `CodeMemory.reserve`'s mapping calls): every skip and literal search
  runs at every length from 0 to 40 there.

### 8.2 Scripts: `jit/tests/regexp/*.js` and `jit/scripts/regexp_scripts.py` (new)

Like `baseline_scripts.py`: each script prints what it computes; it passes when these agree with
the interpreter: `--jit-regexp=1`, `--jit-regexp=1 --jit-regexp-check`, `--jit-baseline
--jit-threshold=1 --jit-regexp=1`, `--jit-opt=1 --jit-threshold=1 --jit-regexp=1`. The scripts
cover exec, test, replace (string, `$` patterns, function), replaceAll, split (with limits),
match, matchAll, search, sticky and global lastIndex, `RegExp.$1` and `lastMatch` after each,
named groups and the d flag (declined direct paths), lookbehind, back references, unicode subjects
with surrogates (refused until R5b, then compiled), a subject of 1 MB (`RUN_GROW`), a pattern with
255 captures, a subclass with its own `exec` and a patched `RegExp.prototype.exec` (direct calls must
decline), and an `Array.prototype.push` replaced by a user function.

### 8.3 The corpus: `jit/scripts/regexp_corpus.py` (new)

Imports `fixtures()` from `engine/scripts/verify_regexp.py` (one corpus, maintained in one
place), writes JavaScript that execs every pattern on every subject at every start with
`lastIndex` and the sticky flag, and runs it on the shell with `--jit-regexp=1 --jit-regexp-check`
and plain. Pass: identical output and no check trap. Timeout fixtures are skipped (the shell has
no interrupt budget flag).

### 8.4 Differential (`engine/scripts/differential.py`)

- Flavour `regexps`: a hot function builds subjects from its arguments (`String(a) + 'ab' + b`)
  and applies 1 to 3 patterns from a grammar (literals, classes, groups, alternation, `*`, `+`,
  `?`, `{m,n}`, lazy forms, `\b`, `^`, `$`, back references, lookahead, lookbehind; flags from
  `gimsy`) with `exec`, `test`, `replace` (string and function), `split` and `match`, mixing
  `__mix` of the results; 1 in 8 programs also patches `RegExp.prototype.exec` part way through.
  Weight 3 in `FLAVORS`.
- Area `regexps` for the self-test: pattern `\.exec\(`, mutation `.exec(` into `.test(`.
- Configs: `regexp` = `{jit} --jit-opt=20 --jit-threshold=20 --jit-regexp=1 --jit-stats={stats}
  {file}`, `regexp-check` = the same with `--jit-regexp-check`, `regexp-off` = `--jit-opt=20
  --jit-threshold=20 --jit-regexp=0` (direct calls on, regexp code off).
- The step's runs: `--count 3000 --configs plain,observed,opt,regexp,regexp-check,regexp-off,node`.

### 8.5 Goldens and JIT tests

- `jit/src/ssa_tests.silk`: `goldenBuiltinCalls` (a function calling `a.push(x)`, `a.pop()`,
  `re.exec(s)`, `s.replace(re, '')` translates to four `call.builtin` with their names; a call of
  `o.exec(s)` on a plain object is still `call.builtin exec`, and its test is the run-time one);
  after R8, `goldenRegExpExecVirtual` (Octane's `Exec` body inlined into a loop: no
  `new.array`, no materialization, `substring` lengths folded to subtractions) and
  `goldenRegExpExecEscapes` (the result returned: one `REGEXP_RESULT` materialization).
- `jit/src/jit_engine_tests.silk`: `regexpTierUp` (no code after one exec, code after two, code
  at once for a 256-unit subject; stats counts), `regexpWidths` (narrow and wide code for one
  program), `regexpBailRefuses` (16 bails make the width interpreted), `regexpTableFull` (the
  4,097th hot program stays interpreted and correct), `directDeclines` (each id with a receiver or
  argument its quick form refuses gives the full call's answer), `directPushPop` (today's push and
  pop tests under `call.builtin`).
- `engine/src/js_regexp_native_tests.silk`: the table's `link`, `refuse`, `noteBail`, probing at
  75% load, `releaseAll` counts (fake code addresses; nothing is called).

### 8.6 Benchmarks

New kernels in `engine/bench/kernels/` (listed in `jit_kernels.py`), each a fixed amount of work
with a checksum:

| Kernel | What |
| --- | --- |
| `regexp-exec-short.js` | Octane's `Exec` on short subjects with re0, re1, re3, re9 |
| `regexp-replace-global.js` | `s.replace(/\s+/g, '')`, `s.replace(/[\s\xa0]+$/g, '')` over 40 to 400 unit subjects |
| `regexp-scan-long.js` | `/\bfoo(\d+)\b/g` over a 200 KB text (skips, literal search) |
| `regexp-backtrack.js` | alternations, `(a|ab)*c`, back references, lookarounds |
| `regexp-split-match.js` | `split(/,\s*/)`, `match(/\d+/g)` |

## 9. Measuring the gate

- Harness: `silkjs/docs/jit/2026-11-30-evidence/tools/engines.py` with
  `FIXED=modules/jit/prof/bench/fixed`, `--rounds 3 --cpu 1`, configurations `opt="$SHELL
  --jit-opt=20 --jit-threshold=20"` (the regexp compiler is on by default there) and `v8=node`
  (node 22 at `/opt/node22/bin/node`), on the evidence machine. Gate: the median of our RegExp CPU
  time below V8's median from the same interleaved run. Record both in the step's results file.
- Instructions: callgrind with `--jit-dump`, split by `tools/breakdown.py`, which gains the
  category `code:regexp` (regions named by the `jit: regexp code at` dump lines) and moves
  `js_regexp_matcher` into `regexp`. Report the table of section 1 again with the same rows.
- Cold and warm: also run the gate after step 6, as step 6's own gate does (persisted code covers
  regexp code only if step 6 persists it; until then compilation is part of the measurement).
- Interpreter: `engine/scripts/v8bench.py --instructions` with the engine before and after the
  engine increments (R1, R6, R7): every benchmark within 0.5%.
- No regression elsewhere: the other seven benchmarks at fixed work x20 print `done` and their
  instruction counts (callgrind, gate flags) do not rise by more than 0.5% (DeltaBlue and Richards
  use push and pop through `call.builtin`).

## 10. Increments

Two streams can run in parallel: A (R1 to R5, the compiler) and B (R6, direct calls). R7 needs
both; R8 needs step 3 (and step 1's backend). Every increment ends with: engine and JIT type check,
`silk test` in `jit` and `engine`, `baseline_scripts.py`, the regexp scripts, the corpus run, and
the differential (`--count 1500`) with the configs of 8.4; then commit and push.

| # | Increment | Check |
| --- | --- | --- |
| R0 | Measurement: the kernels, `breakdown.py`'s categories, `regexp_scripts.py` and the corpus script running against the interpreter alone | Kernel table for interpreter, opt and node recorded; scripts pass trivially |
| R1 | Engine: `regexp_native.silk` (ABI, table types), `js_regexp_native.silk`, `CompiledTable.regexp`, the `Matcher` and its callers (3.3), `releaseAll` in `destroyRuntime`. No host yet, so no code runs | `verify_regexp.py`, `verify_regexp_intrinsics.py`, `verify_regexp_values.py`, test262 RegExp subset pass; `v8bench.py --instructions` within 0.5% (RegExp expected to drop); `js_regexp_native_tests` pass |
| R2 | `asm_x64` additions with fixtures | `encodings.py --check`, `asm_x64_tests` |
| R3 | Compiler for narrow subjects: decode, refusals, prologue and exits, `char` runs, `char_i`, `dot`, `any`, `\s`, anchors, splits, `goto`, saves, `match`, STAR and PLUS, CLASS, the search with every hint; `fail`. Host glue, flags, stats, dump, check mode. Other opcodes refused | `regexp_x64_tests` (the families these opcodes cover); corpus with check: no trap; `regexp-refused-*` on the corpus lists only R4's opcodes; kernels: `regexp-exec-short` and `regexp-replace-global` at least 2x fewer matcher instructions |
| R4 | The rest of narrow: lookaheads (`finishPositive`, `finishNegative`), lookbehind (`prev`, backward references), back references, counted loops (`loop`, `loop_split*`, `set_i32`, `set_char_pos`, `check_advance`, `saveChecked`), word boundaries, `range*` without bitmap, `char32` | Every corpus program compiles for narrow subjects (refusals 0); all R3 checks |
| R5a | Wide subjects without u or v: 16-bit templates, range tests above 255, `pcmpeqw` skips, the bail path and its accounting | Wide families of `regexp_x64_tests`; `regexpBailRefuses`; corpus |
| R5b | Wide with u or v: surrogates | Unicode families; refusals 0 on the corpus |
| R6 | Direct calls: `js_direct_natives.silk`, `NativeFunctionData.direct`, `SERVICE_DIRECT` (replacing `SERVICE_ARRAY`), `baselineDirect`, the stub, `call.builtin` (replacing `NATIVE_PUSH`/`NATIVE_POP`), translator, verifier, printer, lowering; the quick forms of match, split, search; the deletions of 11 | Goldens; JIT tests; differential with `regexp-off`; `v8bench.py --instructions` within 0.5%; RegExp's `baselineCallNative` gone from the top of the profile and the direct path at most 150 instructions per exec before the matcher; Richards and DeltaBlue instructions not up |
| R7 | Result construction and replace loops (7.6) | Per-result target (400) on `regexp-exec-short`; `latinReplace` self per call down; interpreter budget |
| R8 | `regexp.exec` in optimized code with a virtual result (7.7), after step 3 | Goldens; differential (with step 3's escape flavours and `regexps`); `regexp-exec-short` with no result allocation in the opt config |
| R9 | The gate (section 9) after steps 1 to 4; `silkjs/docs/jit/regexp.md` (the design as built, with the measured table); deletion audit (11) | Gate met, or section 12's next items with their measured effect |

## 11. Deleted at the end

- `js_regexp_intrinsics_exec.executeInto`, `narrowInto`, `executeFlat`, `matchLatin1`.
- `js_baseline.SERVICE_ARRAY`, `ARRAY_POP`; `baselineLight`'s array arm; `baselineNative`'s
  `stringReplaceRealm` and `regexpExecRealm` arms (and `js_native_functions.stringReplaceRealm` and
  `regexpExecRealm` when nothing else calls them).
- `js_compiled_inline.arrayNative`; `ssa_translate.FunctionInput.arrayPush` and `arrayPop` (replaced
  by `builtinAtoms`);
  `ssa_calls.NATIVE_SHIFT`, `NATIVE_PUSH`, `NATIVE_POP`, `nativeOf` and its branch in
  `wellFormed`; the `SERVICE_ARRAY` template in `x64_backend.silk`; `Jit.arrayNatives` and the
  `keepClosure` of natives in `jit_runtime.silk`.
- `regexp_exec`'s copies of `INTERRUPT_COUNTER_INIT` and `UNDO_INLINE` (now in `regexp_native`).
- Nothing of the interpreter's matcher: it is tier 0, the bail target and the check mode's oracle.

## 12. Risks

| Risk | Why it is real | What then |
| --- | --- | --- |
| The gate needs steps 1 to 4 and R8 | 20% of RegExp is the JavaScript around the calls and today it runs in baseline code; the projection straddles V8 | R9 measures. Next levers, in order: batched global matching (one native call finds up to 64 matches into a buffer, V8's global cache), substrings that share their parent's text for long captures, freeing a dead result array and its pieces in one pass |
| Native and interpreted answers differ | Templates reimplement 45 opcodes and four routines | Same machine model, check mode on every exec of every test, the corpus, resumption tested at every site |
| SIMD overread at the end of a subject | A 16-byte load past `length` can cross into an unmapped page | Overlapping last block only when `length >= 16`, scalar otherwise; the page-boundary test |
| Code memory per program | One `CodeBlock` takes at least a page | 4,096 programs at most (16 MB of address space, typically a few hundred pages); pack several programs per page if `regexp-bytes` shows waste |
| Retained programs | The table keeps hot programs alive until the runtime goes | Bounded by capacity; only hot programs are retained |
| Interpreter budget | The `Matcher` refactor touches every exec | Measured at R1 and R7; the refactor removes per-match header reads in loops |
| Conflicts with steps 1 and 4 | Both change call lowering and `asm_x64.silk` | `call.builtin`'s contract is backend-neutral; land R6's lowering in whichever backend is live and port it with step 1 |
| Wide case-insensitive subjects bail | Units above 255 in `_i` steps | Bails are counted; 16 make the width interpreted; native folding is a later addition if a benchmark needs it |
