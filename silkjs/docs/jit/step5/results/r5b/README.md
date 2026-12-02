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
| `silk test --timeout 900` in `jit` | 140 passed, 0 failed |
| `baseline_scripts.py`, release shell | 57 scripts, all agree |
| `regexp_scripts.py` | 7 scripts in the four configurations: all agree |
| `regexp_corpus.py` | 107,060 lines in the four configurations (with `--jit-regexp-check`): all agree, no trap |
| corpus refusals (`--jit-regexp=1 --jit-stats`, one process) | 4,059 compiled; refused: `literal` 248, `size` 12, `table-full` 9; no `unsupported-*` or `wide-unicode`; 4,637 execs bailed |
| differential | DIFF |
| interpreter budget | not run: R5b changes no engine path |
| G3 against M0 | every benchmark within 5%; RegExp -0.74% (below) |

Every program of the corpus compiles for both widths except the permanent and host refusals:
`size` (design section 4.1: bytecode past 64 KiB, the `\p{RGI_Emoji}`-like properties under v, now
also for UTF-16 subjects, 12), `literal` (R3's decision: whole literals keep the engine's
literal search, 248) and `table-full` (the host's 4,096 entries filled by one process holding
the whole corpus, 9). Bails are execs a case-insensitive step answered in the interpreter for
a unit above 255 (design 4.7): 4,637 against R5a's 809, as the u and ui programs now compile
for UTF-16 subjects and meet such units.

## Numbers

**Kernel instructions** (callgrind, whole process, `--jit-opt --jit-stats --jit-dump`, columns
as in R3's and R4's notes; millions). From the shell with R1 and R2 to R5b:

| kernel | total before R3 | total R5b | matcher before R3 | matcher R5b | code:regexp R5b | js_regexp_matcher R5b | js_regexp_native R5b |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `regexp-exec-short` | 3,460.3 | 3,368.5 | 769.0 | 103.6 | 290.1 | 210.3 | 70.4 |
| `regexp-replace-global` | 2,671.7 | 1,810.7 | 1,984.0 | 0.0 | 787.5 | 327.2 | 7.0 |
| `regexp-scan-long` | 983.5 | 783.8 | 390.4 | 6.7 | 158.1 | 18.6 | 6.2 |
| `regexp-backtrack` | 6,493.2 | 4,685.6 | 4,914.4 | 46.4 | 2,837.7 | 143.0 | 70.4 |
| `regexp-split-match` | 2,730.7 | 2,528.8 | 710.7 | 0.1 | 234.7 | 259.1 | 14.1 |

The matcher column left is `regexp_validate.validateMatch`, the check of every match result
(R4's note); no match of the kernels runs in the interpreter.

**G3** (as in R3's and R4's notes, M0 measured here):

| benchmark | M0 (`025179d`) | R5b | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,636,211,168 | -7.20% |
| deltablue | 6,684,639,549 | 5,451,454,167 | -18.45% |
| crypto | 25,081,521,822 | 13,932,782,562 | -44.45% |
| raytrace | 21,060,710,464 | 20,883,286,945 | -0.84% |
| earley-boyer | 19,330,370,898 | 19,406,134,987 | +0.39% |
| regexp | 15,583,885,735 | 15,468,437,737 | -0.74% |
| splay | 1,773,529,495 | 1,773,823,584 | +0.02% |
| navier-stokes | 14,016,975,112 | 14,017,572,060 | +0.004% |

All eight print `done`; RegExp is R5a's count within 20,000 instructions.

TIMES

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
