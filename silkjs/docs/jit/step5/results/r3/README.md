# Increment R3: the narrow regexp compiler (merge MR3)

1 December 2026, lane C (remote machine), for Julia. Step 5, increment R3 of
[`../../../designs-draft/step5-regexp.md`](../../../designs-draft/step5-regexp.md) (sections 4, 6,
8 and 10), as [`../../../step1/plan.md`](../../../step1/plan.md) section 6.1 places it (after M0,
MR1 and MR2). Built on the branch at `15e4311` (R2 verified, R1 merged). Shell and engine:
one-unit release builds, kept on this machine as `~/bin/sjs-laneC-r3d` and `~/bin/engine-laneCr3`.

## What landed

- **`jit/src/regexp_x64.silk`** (new): the compiler. `compile(program, wide)` decodes the
  program (instruction starts, jump targets, the hint trailer and where the program ends before
  its run bytes and first-unit set), then emits one template per opcode on the interpreter's
  machine model: position in r10, stack top in r11, the stack at r12 with its capacity in rbx,
  the innermost frame in r13, registers at r14, the poll budget in r15d, the run block in rdi.
  Templates: runs of `char` compared 8, 4, 2 and 1 bytes at a time against immediates; every
  one-character step (`char_i`, `char32`, `char32_i`, `dot`, `space`, `not_space`, `range*`,
  `CLASS*`) as one, two or one folded compare, or a 256-byte table; `any`; the four anchors;
  `goto` with its poll; both splits; `STAR` and `PLUS` scanning in place and keeping one frame;
  saves and resets; `match`. The search: `HINT_ANCHORED`, `HINT_LITERAL` and `HINT_REQUIRED`
  as `execute` reads them, the literal search with its pivot for 64 or more candidates, the
  first skip and the prefix `any`'s skip (SSE2 compares of one to three units, a table scan
  otherwise, the last block overlapping the one before and never reading past the subject).
  Shared routines: `fail` (`Machine.backtrack` and its poll), the exits (`RUN_POLL` and
  `RUN_GROW` store position, top, base, budget and the resume address), out-of-line `ensure`
  and poll stubs. Refusals: `unsupported-<op>` for R4's opcodes, `unsupported-wide` until R5a,
  `size`, `shape`, and `literal`: a whole-literal program (the Matcher's literal hint) keeps
  the engine's own literal search, which the replace loops run in batches. `describe` disassembles a program for `--jit-dump`.
- **`jit/src/regexp_x64_tables.silk`** (new): the 256-byte tables, each the interpreter's own
  predicate evaluated per unit (`regexp_exec.stepMatches`, `isWordUnit`, `foldUnit`), kept once
  per program.
- **`engine/src/regexp_exec.silk`**: `stepMatches`, `foldUnit`, `isWordUnit`,
  `isTerminatorUnit`, the predicates the tables are built from (nothing on the interpreter's
  path calls them). **`engine/silk.toml`** exports the regexp modules the compiler reads.
- **`jit/src/code_memory.silk`**: `CodeSlab` (contract 6.2): `claim` picks the next 16-byte
  granule (or a new run of pages, made executable at once and filled with `int3`), `place`
  makes the piece's pages writable, copies, and makes them executable again. `allocate`'s page
  search became the `lease` function both use.
- **`jit/src/jit_regexp.silk`** (new): the host. 4,096 entries and 4,096 counters lent with
  `setCompiler`, the hook `jitRegExpHot` (system allocator, the code placed in the slab, then
  `link` or `refuse`), check mode (the linked code is a trampoline into `jitRegExpChecked`,
  which runs the code and then `RegExpExecutor.match8`/`16` on the same program, subject and
  start, and prints both answers and traps on a difference), statistics and dump.
- **`jit/src/jit_runtime.silk`**: `Options.regexp`, `Options.regexpCheck`, `Jit.regexp`, the
  call in `attach`, the statistics; with `--jit-regexp` alone `enable` attaches only the regexp
  host. `jit/src/jit_text.silk` (new) holds `decimal` and `hex`, moved out of `jit_runtime` so
  the host can print without importing it.
- **Shell**: `--jit-regexp[=N]` (default 2 with any compiling flag, 0 off, at most 32767) and
  `--jit-regexp-check`.
- **Engine, `js_regexp_matcher.runNative`** is inlined into its one caller `findOther`
  (`@inlineAlways`; it was `@inlineNever`): a call with fourteen arguments per match was a
  fifth of the native path's own cost on the RegExp benchmark. Off the interpreter's path.
- **Engine, `js_regexp_native.releaseAll`**: an entry keeps its counts when its program is
  released, so the host's `regexp-runs` and `regexp-bails` survive `destroyRuntime`.
- **Scripts**: `differential.py` configurations `regexp`, `regexp-check`, `regexp-off`, the
  flavour `regexps` (weight 3) and its self-test area; `regexp_scripts.py`'s four configurations
  of design 8.2 (the corpus imports them).
- **Tests**: `regexp_x64_tests` (four: 40 patterns in 7 flag sets on 20 subjects, 400 generated
  patterns over every binary subject up to length 4, long cases past the inline stack and with a
  400-unit subject, and every search at every length 0 to 40 with the subject's last byte the
  last of a readable page followed by an inaccessible one; every start, and each case also with
  a 4-word stack and a poll budget of 1), `slabPacksPiecesIntoSharedExecutablePages`,
  `regexpTierUp` and `regexpTableFull` in `jit_engine_tests`.

## Checks

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 135 passed, 0 failed |
| engine `js_regexp_native_tests`, `regexp_exec_tests`, `regexp_compile_tests`, `regexp_validate_tests`, `js_regexp_intrinsics_tests`, `js_regexp_compile_tests` | 5, 17, 3, 12, 12, 5 passed |
| `regexp_x64_tests` with one compare of the `fail` routine's star frame mutated | fails (`/.+o/` answers a match the interpreter does not) |
| `baseline_scripts.py`, release shell | 57 scripts, all agree |
| `regexp_scripts.py` | 7 scripts in the four configurations: all agree |
| `regexp_corpus.py` | 107,060 lines in the four configurations (with `--jit-regexp-check`): all agree, no trap |
| corpus refusals (`--jit-regexp=1 --jit-stats`) | 1,600 compiled; refused: `unsupported-wide` 1,626 (R5a), R4's opcodes (`set_i32` 516, `set_char_pos` 114, `back_reference` 102, `lookahead` 96, `word_boundary` 84, `negative_lookahead` 30), `literal` 153, `size` 8 (`\p{RGI_Emoji}` under v: bytecode past 64 KiB, a permanent refusal), `table-full` 1 (the corpus holds more programs than the table's 3,072) |
| differential | 1,500 programs (seeds 1 to 1,500) in `plain`, `observed`, `opt`, `regexp`, `regexp-check`, `regexp-off`, `node`: 0 mismatches, 42 reference-only (node alone differs); 198 programs of the `regexps` flavour (seeds 70001 to 70054, 70101 to 70158, 70201 to 70229, 70301 to 70357) in `plain`, `regexp`, `regexp-check`, `node`: 0 mismatches, 5 reference-only |
| interpreter budget against `de946cf` | worst Splay +0.37%, as at R1; RegExp +2,175 instructions over R1's engine (below) |
| G3 against M0 | before merging: every benchmark within 5%, RegExp +0.16%; merged with `f6592b9`: Splay +13.12%, from the branch, not R3; merged with `d241361`: every benchmark within 5%, Splay +1.79% (below) |

The `regexps` flavour ran at about 2.7 minutes a program, so four 100-program chunks running
together would have needed about 4.5 hours each. They were stopped after 198 programs, each one
complete; the decision is that the 1,500 programs above are the step's check and the flavour is
extra coverage. The time was not the programs' (most run in well under a second): it was
`differential.py` reducing every program where node alone differs, and the few programs that
run to the 60-second timeout in every configuration. From R4 on the flavour runs with
`--no-minimize` (and `--hot 30`), about 12 seconds a program. The `opt-eager`, `opt-stress` and `opt-reconcile` set
runs with R5b, the increment that finishes the compiler.

## Numbers

**Kernels** (callgrind, whole process, `--jit-opt --jit-stats --jit-dump`, the kernel wrapped as
`jit_kernels.py` wraps it; the release shell before, `45740b1` with R1 and R2, and R3's).
"Matcher" is R0's: the self instructions of `regexp_exec.silk` and `regexp_validate.silk`;
beside it the native code (`breakdown.py`'s `code:regexp`) and R1's `js_regexp_matcher`
(the `Matcher`, `runNative`) and `js_regexp_native` (`codeFor`'s lookup). Millions.

| kernel | total before | total after | matcher before | matcher after | code:regexp | js_regexp_matcher | js_regexp_native |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `regexp-exec-short` | 3,460.3 | 3,427.4 | 769.0 | 200.1 | 251.4 | 212.6 | 66.9 |
| `regexp-replace-global` | 2,671.7 | 1,898.6 | 1,984.0 | 0.0 | 781.6 | 421.0 | 7.0 |
| `regexp-scan-long` | 983.5 | 990.3 | 390.4 | 390.4 | 0.0 | 0.0 | 5.0 |
| `regexp-backtrack` | 6,493.2 | 6,551.5 | 4,914.4 | 4,845.1 | 29.3 | 23.2 | 58.1 |
| `regexp-split-match` | 2,730.7 | 2,603.5 | 710.7 | 0.0 | 234.0 | 334.6 | 14.1 |

The design's R3 line (exec-short and replace-global at least 2x fewer matcher instructions)
holds as R0 defined the matcher: 3.8x and from 1,984M to none. Counted with the native code and
the `Matcher`'s own work, matching costs 664M against 769M on exec-short and 1,203M against
1,984M on replace-global. Where the rest goes: exec-short's fourth program (`\b`) waits for R4
and still runs in the interpreter; `runNative` costs about 130 instructions a call
(`regexp-replace-global` makes 2.25M calls), and `codeLookup` about 52 a `Matcher`. scan-long's
program has a word boundary and backtrack's programs back references, lookarounds and counted
loops: R4's.

The kernel rows above are from the shell before two changes made for G3 (the literal refusal
and the inlined `runNative`); with the final shell `regexp-exec-short` totals 3,391.5M and
`js_regexp_matcher` 176.7M, `regexp-replace-global` 1,804.8M and 327.2M, `regexp-split-match`
2,528.0M and 259.1M; the matcher and `code:regexp` columns are unchanged.

**G3** (whole-process callgrind of the x20 runs, `--jit-opt=20 --jit-threshold=20`, no
`--jit-stats`, from `modules/jit/prof/bench/fixed` in this lane's worktree; the M0 shell
measured here in the same session; the counts depend on the directory the run starts from, so
another machine's or directory's M0 counts do not compare):

| benchmark | M0 (`025179d`) | R3 | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,636,211,168 | -7.20% |
| deltablue | 6,684,639,549 | 5,451,454,167 | -18.45% |
| crypto | 25,081,521,822 | 13,934,857,675 | -44.44% |
| raytrace | 21,060,710,464 | 20,883,286,945 | -0.84% |
| earley-boyer | 19,330,370,898 | 19,406,134,987 | +0.39% |
| regexp | 15,583,885,735 | 15,609,179,805 | +0.16% |
| splay | 1,773,529,495 | 1,773,823,584 | +0.02% |
| navier-stokes | 14,016,975,112 | 14,017,572,060 | +0.004% |

RegExp is the final shell's; the other seven are the first R3 shell's (`r3b`), whose regexp
changes since (the literal refusal, the inlined `runNative`) touch only regexp execution, and
those benchmarks compile no more than a few regexp programs. All eight print `done`.

**After merging the branch** (twice: `69220dd`, F3 with the known-read fix and the R2 and
increment 4 verifications, then `f6592b9`, F2, increment 5b and the R1 verification; each time
one conflict in `jit_runtime.silk`, where both sides added a `Jit` field and both stay), the
merged shell passes `silk test` in `jit` (137), `baseline_scripts.py` (77 scripts with the
branch's new ones), `regexp_scripts.py` and the corpus in the four configurations. G3 from the
same directory, with the branch head `f6592b9` built here without R3 beside it:

| benchmark | M0 (`025179d`) | branch `f6592b9` | R3 merged | R3 merged against M0 |
| --- | ---: | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,390,607,503 | 1,390,396,348 | -21.14% |
| deltablue | 6,684,639,549 | | 5,064,296,351 | -24.24% |
| crypto | 25,081,521,822 | | 13,922,825,387 | -44.49% |
| raytrace | 21,060,710,464 | 21,733,978,217 | 21,732,483,374 | +3.19% |
| earley-boyer | 19,330,370,898 | 20,211,977,454 | 20,217,694,144 | +4.59% |
| regexp | 15,583,885,735 | | 15,291,476,578 | -1.88% |
| splay | 1,773,529,495 | 2,006,100,716 | 2,006,229,334 | +13.12% |
| navier-stokes | 14,016,975,112 | | 14,017,748,640 | +0.01% |

Splay is above G3's 5% on the branch itself: R3 merged with `69220dd` alone read 1,773,864,429
(+0.02%), so the rise comes with the second merge (F2, 5b, the R1 verification), not with R3, which moves Splay by
+0.006% against the branch. The coordinator traced it (the 5a verification): with F2 and 5b both
merged the SSA verifier refuses 8 of Splay's compiles (13 functions optimized instead of 44),
which lane B is fixing. R3 lands, since holding it back would
change nothing in that reading.

Before pushing, the branch had moved to `50baf8c` (register backend items 3a to 3d, the 5b
verification; one conflict, the shell's `ssa_opt` import, both sides kept) and then to
`d241361` (increment 4x, no conflict). Merged with both, R3 passes the type checks of `jit`
and `jit/shell`, `silk test` in `jit` (142),
`baseline_scripts.py` (81 scripts), `regexp_scripts.py` and the corpus in the four
configurations, and G3 is back within 5% on every benchmark:

| benchmark | M0 (`025179d`) | R3 merged with `d241361` | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,405,284,542 | -20.30% |
| deltablue | 6,684,639,549 | 4,975,638,536 | -25.57% |
| crypto | 25,081,521,822 | 13,011,642,679 | -48.12% |
| raytrace | 21,060,710,464 | 21,549,511,110 | +2.32% |
| earley-boyer | 19,330,370,898 | 20,221,122,742 | +4.61% |
| regexp | 15,583,885,735 | 15,291,048,034 | -1.88% |
| splay | 1,773,529,495 | 1,805,263,545 | +1.79% |
| navier-stokes | 14,016,975,112 | 14,017,811,956 | +0.01% |

**RegExp with and without R3**: the shell with R1 and R2 but no regexp compiler (`45740b1`)
runs x20-regexp in 15,697.0M from the same directory; R3's in 15,609.2M (-0.56%). The first
R3 shell took 16,414.2M (+4.6%): native code cut the interpreter's matching (`regexp_exec`
from about 3.1G to 0.5G) but each call into native code cost about 220 instructions outside
it (`runNative` 130, `findOther` 54, `codeLookup` 40 per `Matcher`), and whole-literal
programs lost the replace loops' batch search (`latinReplace` +229M). Two decisions brought it
back: whole-literal programs are refused (`literal`), and `runNative` is inlined into
`findOther`. The rest of the per-call cost is R1's `Matcher` path and the run block's setup;
the R1 handover's +0.68% on RegExp under the optimizer is what remains above M0's line here.

**Interpreter budget** (`v8bench.py --instructions`, engines in `~/bin` under names of equal
length):

| benchmark | `de946cf` | R1 (`ce23b53`) | R3 | R3 against `de946cf` |
| --- | ---: | ---: | ---: | ---: |
| richards | 515,949,140 | 514,989,988 | 514,989,988 | -0.19% |
| deltablue | 730,287,087 | 707,918,293 | 707,918,293 | -3.06% |
| crypto | 3,161,068,756 | 3,164,677,548 | 3,165,300,286 | +0.13% |
| raytrace | 1,051,616,599 | 1,047,856,057 | 1,047,856,057 | -0.36% |
| earley-boyer | 1,072,572,452 | 1,075,959,648 | 1,075,959,648 | +0.31% |
| regexp | 1,165,576,671 | 1,168,801,632 | 1,168,803,807 | +0.28% |
| splay | 1,080,418,745 | 1,084,405,383 | 1,084,405,383 | +0.37% |
| navier-stokes | 1,138,503,623 | 1,140,547,221 | 1,140,547,221 | +0.18% |

Crypto varies by a few hundred thousand instructions between runs of one engine (R0's note).

## Decisions

- **Star frames are three words**, as the interpreter's: `[floor << 32 | resume offset,
  position, link]`, the offset from the code's first byte. The design's four-word frame would
  have made `finishPositive`'s compaction, which walks frames three words at a time, depend on
  each frame's kind.
- **One template for every one-character step.** Each is the interpreter's predicate as a
  256-entry table (or one or two compares), so `char32`, the `range` forms and the folded
  steps, which the design left to R4, came with R3.
- **No `align` and no bitmaps with `bt`.** Tables are bytes after the code (R2's decision);
  bitmap tests were for programs with more than 16 tables, which the corpus does not have
  enough of to matter, so they wait for a measured need.
- **The program limit is 64 KiB**, not the design's 16 KiB: the hint's offsets are 16 bits and
  the compiler keeps a byte per program byte; with 16 KiB, eight programs of the corpus whose
  quantifiers expand (`a{20001}` and the like) were refused for no reason of their own.
- **`--jit-regexp` alone attaches only the regexp host**, so the scripts' first configuration
  is the interpreter with regexp code, as design 8.2 has it.
- **Check mode is a trampoline in the slab**, not a lookup by program: `mov rsi, code; mov
  edx, width; jmp jitRegExpChecked`, so the checked function needs no table of its own.
- **`decimal` and `hex` moved to `jit_text`**: `jit_regexp` prints statistics and dumps, and
  importing `jit_runtime` from it would make the two modules import each other.
- **`regexp-polls` and `regexp-grows` are not counted**: they would need two engine fields the
  R1 table does not have, for statistics only.
