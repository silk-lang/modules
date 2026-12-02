# Increment R5b: wide subjects with u or v

2 December 2026, lane C (remote machine), for Julia. Step 5, increment R5b of
[`../../../designs-draft/step5-regexp.md`](../../../designs-draft/step5-regexp.md) (the R5b rows
of sections 4 and 10), on top of R5a ([`../r5a/README.md`](../r5a/README.md)). Shell: one-unit
release build, kept on this machine as `~/bin/sjs-laneC-r5b`. R5b changes only `modules/jit`;
the engine is R3's. With R5b the regexp compiler covers every program and both widths; R6 is
not started.

## What landed

- **`jit/src/regexp_x64.silk`**: the `wide-unicode` refusal is gone. On UTF-16 subjects under u
  or v the code reads characters as the interpreter's `stepForward` and `stepBackward` do:
  - `codePoint`: a high surrogate followed by a low one is one code point of two units, any
    other unit one; every one-character step (`dot`, classes, ranges, `char32`, `space`,
    `not_space`) and `any` test the code point and move past its units;
  - STAR and PLUS run as the split they mark, since a character may be two units (the
    interpreter's `oneUnit` is false there), and the search has no skip: it steps by code
    point from the start, which moves back to the high surrogate when it falls inside a pair
    (`execute`'s rule);
  - `prev` steps back over a low surrogate after a high one as one character;
  - `char` runs: a high surrogate at the end of a run matches only where the subject's next
    unit is no low surrogate, and a high surrogate followed by a low one inside a run never
    matches (the two would be one character, which the program holds as `char32`);
  - back references compare characters: a surrogate the capture cuts off from its pair does
    not match the same unit when the subject pairs it (`lowAfterHigh` tests the edges).
- **`jit/src/regexp_x64_tables.silk`**: under u and v a step's ranges run to 0x10ffff. The
  steps whose predicate holds for every astral code point (`dot`, `any`, `not_space`, and the
  negated classes ending at 0xffff, `regexp_exec.rangeContains`'s rule) get a range above
  0xffff; ranges above 0xffff are kept as 32-bit bounds after the code.
- **Tests**: `regexp_x64_tests.unicodeProgramsAgree`: 18 patterns of astral literals, classes
  and ranges, dot and any over pairs, lookbehind and back references across pairs, with every
  pattern family of R3, R4 and R5a, in u, ui, uy and ums, on 111 units (pairs, lone high and
  low surrogates, starts inside pairs, R5a's units above 255). It found two faults before
  landing: a negated class ending at 0xffff did not hold astral code points, and the scan of
  more than four ranges stored only the low 16 bits of each bound (`/\S+/u` on a pair).

## Checks

| Check | Result |
| --- | --- |
| `silk check` in `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 152 passed, 0 failed |
| `baseline_scripts.py`, release shell | 87 scripts, all agree |
| `regexp_scripts.py` | 7 scripts in the four configurations: all agree |
| `regexp_corpus.py` | 107,060 lines in the four configurations (with `--jit-regexp-check`): all agree, no trap |
| corpus refusals (`--jit-regexp=1 --jit-stats`, one process) | 4,059 to 4,061 compiled; refused: `literal` 248, `size` 12, `table-full` 8 to 10 (which programs fill the host's table varies); no `unsupported-*` or `wide-unicode`; 4,641 execs bailed |
| differential | R5b as first built (on R5a before the follow-up): 1,500 programs in `plain`, `observed`, `opt`, `regexp`, `regexp-check`, `regexp-off`, `node`, 500 of the `jit` set (`plain`, `baseline`, `baseline-eager`, `opt-eager`, `opt-stress`, `opt-reconcile`) and 200 of the `regexps` flavour (`--hot 30 --no-minimize`): 0 regexp mismatches, two reported (below); the final shell: 300 main, 300 `jit` and 200 `regexps`: 0 mismatches, 9, 0 and 9 reference-only, and seed 70159's timeout |
| interpreter budget | not run: R5b changes no engine path |
| G3 against M0 | every benchmark within 5%; RegExp -3.08% (below) |

Two programs were reported against the first R5b shell. Seed 1244 of the main set is a timeout:
the four configurations that match in the interpreter reach 60 seconds, the others print node's
output. Seed 90233 of the `jit` set crashes under `--jit-opt-stress=3` (SIGSEGV) and uses no
regexp; it crashes the same way with every shell of this lane built on the branch before
`69220dd` (R3, R4, R5a and R5b as first built) and with none merged with it or later (R3, R4,
R5a and R5b on the branch), so it is the optimizer's, fixed on the branch before R3 landed.
Seed 70159 of the `regexps` flavour is the timeout R4's note describes.

Every program of the corpus compiles for both widths except the permanent and host refusals:
`size` (design section 4.1, at R3's limit of 64 KiB, raised from the design's 16 KiB in R3: bytecode past it, the `\p{RGI_Emoji}`-like properties under v, now
also for UTF-16 subjects, 12), `literal` (R3's decision: whole literals keep the engine's
literal search, 248) and `table-full` (the host's 4,096 entries filled by one process holding
the whole corpus, 9). Bails are execs a case-insensitive step answered in the interpreter for
a unit above 255 (design 4.7): 4,641 against R5a's 809, as the u and ui programs now compile
for UTF-16 subjects and meet such units.

## Numbers

**Kernel instructions** (callgrind, whole process, `--jit-opt --jit-stats --jit-dump`, columns
as in R3's and R4's notes; millions). From the shell with R1 and R2 to R5b on the R5a follow-up:

| kernel | total before R3 | total R5b | matcher before R3 | matcher R5b | code:regexp R5b | js_regexp_matcher R5b | js_regexp_native R5b |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `regexp-exec-short` | 3,460.3 | 3,360.2 | 769.0 | 103.6 | 281.7 | 210.3 | 70.4 |
| `regexp-replace-global` | 2,671.7 | 1,808.6 | 1,984.0 | 0.0 | 787.5 | 327.2 | 7.0 |
| `regexp-scan-long` | 983.5 | 781.8 | 390.4 | 6.7 | 156.4 | 18.6 | 6.2 |
| `regexp-backtrack` | 6,493.2 | 4,685.4 | 4,914.4 | 46.4 | 2,837.4 | 143.0 | 70.4 |
| `regexp-split-match` | 2,730.7 | 2,536.6 | 710.7 | 0.1 | 234.7 | 259.1 | 14.1 |

The matcher column left is `regexp_validate.validateMatch`, the check of every match result
(R4's note); no match of the kernels runs in the interpreter.

**G3** (as in R3's and R4's notes, M0 measured here; R5b on the R5a follow-up and verification, `f25c6e0`):

| benchmark | M0 (`025179d`) | R5b on `f25c6e0` | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,306,823,041 | -25.88% |
| deltablue | 6,684,639,549 | 4,985,447,345 | -25.42% |
| crypto | 25,081,521,822 | 12,790,830,891 | -49.00% |
| raytrace | 21,060,710,464 | 21,553,255,001 | +2.34% |
| earley-boyer | 19,330,370,898 | 20,233,829,445 | +4.67% |
| regexp | 15,583,885,735 | 15,104,261,816 | -3.08% |
| splay | 1,773,529,495 | 1,809,116,020 | +2.01% |
| navier-stokes | 14,016,975,112 | 14,017,840,525 | +0.01% |

All eight print `done`; RegExp is the R5a follow-up's count within 20,000 instructions (R5b compiles no program of the benchmark that R5a did not).

**Times** (`jit_kernels.py --rounds 15`, `taskset -c 1`, both build slots held, nothing else
running; this machine, with R0's engine and shell of `88d5d7d` rebuilt here, since this machine
runs these kernels about 15% slower than the one R0's table came from). Median [quartiles] of
15 processes, ms per `kernel()` call; the R5b engine and shell are this note's final build.
Raw samples: [`kernels-r0-here.json`](kernels-r0-here.json), [`kernels-r5b.json`](kernels-r5b.json),
[`kernels-exec-short-repeats.json`](kernels-exec-short-repeats.json).

| kernel | R0 interpreter | R0 opt | R5b interpreter | R5b opt | node 22 | opt R5b against R0 | R5b opt / node 22 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `regexp-exec-short` | 337.7 [326.7, 372.1] | 334.3 [328.9, 367.7] | 353.2 [330.7, 369.2] | 378.1 [348.2, 409.2] | 90.7 [88.0, 99.5] | see below | 4.17x |
| `regexp-replace-global` | 295.2 [280.1, 301.0] | 307.0 [290.8, 324.4] | 297.8 [285.7, 332.5] | 240.7 [222.4, 250.7] | 247.9 [243.9, 256.3] | -21.6% | 0.97x |
| `regexp-scan-long` | 74.5 [72.0, 87.9] | 77.2 [75.9, 81.8] | 67.5 [66.8, 73.1] | 60.5 [59.6, 64.7] | 44.8 [43.9, 47.1] | -21.7% | 1.35x |
| `regexp-backtrack` | 514.2 [491.4, 556.5] | 524.6 [518.0, 551.1] | 541.1 [529.4, 566.0] | 496.4 [479.0, 514.9] | 147.3 [143.4, 151.2] | -5.4% | 3.37x |
| `regexp-split-match` | 298.3 [286.5, 310.7] | 287.4 [274.9, 298.9] | 281.3 [266.9, 322.9] | 259.7 [255.7, 274.2] | 76.4 [75.8, 81.1] | -9.6% | 3.40x |

`regexp-replace-global` now runs at node 22's speed (R0: 1.32x the lower V8 in R0's table).
`regexp-exec-short`'s first session read R5b's opt 13% slower than R0's, though its
instructions are 3% fewer (3,360M against 3,460M before R3). Two more sessions each, alternating
the shells, read R0 359.4 and 340.9 and R5b 358.6 and 340.3; over all 45 processes the medians
are R0 344.0 [329.5, 365.7] and R5b 353.2 [338.0, 386.8] with the opt shell, and 337.7 and
349.3 with the interpreter, whose regexp path R5b does not change. The difference is this
machine's noise: on this kernel native matching saves about 665M of the interpreter's matcher
but the calls into it (R1's `Matcher`, 210M, and the lookup, 70M) and `validateMatch` (104M)
take most of it back, so its time stays the interpreter's. The design gives the calls to R6
(direct calls into the natives) and the result's construction to R7, whose target is this
kernel; neither is started here.

## Decisions

- **No SIMD skip under u or v on wide subjects.** The interpreter's search steps by code point
  there (`oneUnit` false); a unit skip could stop inside a pair, so the code steps as the
  interpreter does. The corpus's u programs are short and the kernels run none, so the cost is
  not measured.
- **STAR and PLUS become splits** under u or v on wide subjects rather than a scan of a
  variable-width run: a scan would have to keep the position of every character to backtrack
  through, which is what the split's frames already hold.
- **Astral ranges come from the predicate at 0x10000**, not from a table of every code point:
  `stepMatches` answers the same for every code point above 0xffff for these steps (no astral
  character is white space or a line terminator).

## Verification

An independent verification of R5b (`5332579`) and the R5a follow-up (`c2943e0`) found one
fault, fixed with this section.

- **A range32 class ending at 0xffff held every astral character in compiled code.** Under u
  or v, `[\u0100-\uffff]`, `[\0-\uffff]` and `[^\u{10000}-\u{10FFFF}]` compile to `range32`
  (32-bit bounds), whose last range ends at 0xffff. `regexp_exec.rangeContains` applies the
  rule that 0xffff stands for every code point above it to 16-bit tables only, so the
  interpreter matches no astral character with these classes. Their step's ranges above 255
  were exactly `[256, 0xffff]`, which `Step.allHigh` read as "every character above 255", and
  `testHigh` jumped to the member label for a code point of a surrogate pair too:
  `/[\u0100-\uffff]/u.exec("a\u{1F600}")` matched at 1 natively and failed in the interpreter.
  `allHigh` now takes the highest character the code reads (`Emitter.top`: 0x10ffff under u or
  v on UTF-16 subjects, else 0xffff). Under u or v a step holding every character above 255
  (`[^]`, `.` with s, a 16-bit class ending at 0xffff) still takes the shortcut, now with the
  range `[256, 0x10ffff]`.
- **The u-mode test compiled few of its own patterns.** `UNICODE_PATTERNS` spelled each
  backslash twice in the Silk literal, so the regexp source held two backslashes:
  `\\u{1F600}` and the like failed to parse and were skipped without a difference, and
  `\\ud83d` matched a literal backslash. The patterns now hold one backslash, the three classes
  above are added, and the test requires every one of its 21 patterns to compile in its four
  flag sets (84 programs). Without the fix the test reports the astral matches.

Checks after the fix: `silk check` in `jit`, `jit/shell` and `jit/embed-smoke` pass; `silk test
--timeout 900` in `jit` 152 passed; baseline scripts (87), regexp scripts (7) and the corpus
(107,060 lines) agree in every configuration; the corpus in one process compiles 4,061
programs, refused `literal` 248, `size` 12, `table-full` 8, no `wide-unicode` or
`unsupported-*`.

Generators against the interpreter, `--jit-regexp=1`, `--jit-regexp=1 --jit-regexp-check` and
node 22 on UTF-16 subjects under u and v (with g, i, m, s, y): random programs (astral and
lone-surrogate literals, classes and ranges across the BMP's end, `\p{...}`, v-mode set
operations and `\q{...}`, lookbehind and back references) on 176 seeds, over 349,000 cases;
focused sections on single steps and their quantifiers, v-mode classes, lookbehind and back
references across pairs, empty matches under gu, stack growth and polling on long astral
subjects, Latin-1 sets of 1, 2, 3, 253, 254 and 255 members and their negations, and the
literal search on lengths 0 to 70. With the fix no compiled answer differs from the
interpreter's. The differences from node are all the interpreter's (a start inside a pair,
split and match on astral subjects). x20-regexp under callgrind, as `g3.sh` runs it:
15,103,989,106 instructions (the head before the fix: 15,104,175,435).
