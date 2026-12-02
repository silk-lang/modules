# Increment R4: the rest of the narrow regexp compiler

2 December 2026, lane C (remote machine), for Julia. Step 5, increment R4 of
[`../../../designs-draft/step5-regexp.md`](../../../designs-draft/step5-regexp.md) (sections 4, 6
and 10), on top of R3 ([`../r3/README.md`](../r3/README.md)). Shell: one-unit release build, kept
on this machine as `~/bin/sjs-laneC-r4b`. R4 changes only `modules/jit`; the engine is R3's.

## What landed

- **`jit/src/regexp_x64.silk`**: templates for every opcode R3 refused, each on the
  interpreter's machine model and in `regexp_exec`'s order:
  - lookahead and negative lookahead push a frame of their kind; `lookahead_match` runs the
    shared `finishPositive` routine (frames down to the lookahead frame popped, each link word
    becoming the end of the undo span after it, then the undo entries above the frame compacted
    in place) and `negative_lookahead_match` the `finishNegative` routine (undo and pop down to
    and including the negative frame, then fail);
  - `prev` (lookbehind) steps the position back one unit or fails at the start;
  - back references forward and backward, with and without case folding (`compareCapture`
    through a two-byte fold table of every Latin-1 unit, `regexp_exec.foldUnit` evaluated per
    unit), the first candidate capture whose two registers are set, the empty match when none
    is;
  - counted loops: `set_i32`, `set_char_pos`, `check_advance`, `loop`, the four `loop_split*`
    forms, and the shared `saveChecked` routine (the old value logged unless the register
    already holds the value or the undo log above the innermost frame already has an entry for
    it). `loop_split*` calls `ensure(5)` before anything else (the two words of `saveChecked`
    and the frame's three), so a growth exit never repeats the decrement; every other call of
    `saveChecked` comes after `ensure(2)`;
  - word boundaries (`\b`, `\B`, with and without the i flag) through the word table.
  - The decoder's `jumpTarget` knows the new jumps (lookahead's resume, `loop` and
    `loop_split*` offsets), so their targets are labelled like the splits'.
  The `unsupported-<op>` refusals are gone: what is left is `size`, `shape` and `literal` (R3),
  and `unsupported-wide` until R5a.
- **Tests**: `regexp_x64_tests.lookaroundsLoopsAndReferencesAgree` (35 patterns of R4's
  opcodes in the 7 flag sets on 20 subjects, every start, each also with a 4-word stack and a
  poll budget of 1), and `narrowProgramsAgreeWithTheInterpreter` now expects every one of its
  280 patterns to compile except the 14 SyntaxErrors and the 24 whole literals (242, from 221).

## Checks

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 136 passed, 0 failed |
| `baseline_scripts.py`, release shell | 57 scripts, all agree |
| `regexp_scripts.py` | 7 scripts in the four configurations: all agree |
| `regexp_corpus.py` | 107,060 lines in the four configurations (with `--jit-regexp-check`): all agree, no trap |
| corpus refusals (`--jit-regexp=1 --jit-stats`, one process) | 2,534 compiled; refused: `unsupported-wide` 1,624 (R5a), `literal` 153, `size` 8, `table-full` 9; no `unsupported-<op>` |
| differential | 1,500 programs (seeds 1 to 1,500) in `plain`, `observed`, `opt`, `regexp`, `regexp-check`, `regexp-off`, `node`: 0 mismatches, 43 reference-only; 200 programs of the `regexps` flavour (seeds 70001 to 70200, `--hot 30 --no-minimize`) in `plain`, `regexp`, `regexp-check`, `node`: 0 mismatches, 9 reference-only, and seed 70159 reported as a mismatch that is a timeout (below) |
| interpreter budget | not run: R4 changes no engine path |
| G3 against M0 | every benchmark within 5%; RegExp -1.07% (below) |

The narrow refusals left are the design's and R3's decisions, not opcodes: `size` is design
section 4.1's permanent refusal (`\p{RGI_Emoji}` and the like under v; bytecode past R3's limit of 64 KiB, which R3's note gives the reason for raising from the design's 16 KiB),
`literal` is R3's (a whole-literal program keeps the engine's batch literal search), and
`table-full` is the host's table of 4,096 entries filling up in a process that compiles every
program of the corpus; none is a narrow program the compiler cannot translate.

## Numbers

**Kernels** (callgrind, whole process, `--jit-opt --jit-stats --jit-dump`, the kernel wrapped as
`jit_kernels.py` wraps it). Columns as in R3's note: "matcher" is R0's (`regexp_exec.silk` and
`regexp_validate.silk`), `code:regexp` the native code, then R1's `Matcher` and `codeFor`'s
lookup. Millions.

| kernel | total before R3 | total R3 | total R4 | matcher R3 | matcher R4 | code:regexp R4 | js_regexp_matcher R4 | js_regexp_native R4 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `regexp-exec-short` | 3,460.3 | 3,391.5 | 3,359.9 | 200.1 | 103.5 | 281.6 | 210.3 | 70.4 |
| `regexp-replace-global` | 2,671.7 | 1,804.8 | 1,804.8 | 0.0 | 0.0 | 781.6 | 327.2 | 7.0 |
| `regexp-scan-long` | 983.5 | 990.3 | 779.1 | 390.4 | 6.6 | 153.4 | 18.6 | 6.2 |
| `regexp-backtrack` | 6,493.2 | 6,545.6 | 4,683.7 | 4,845.1 | 46.2 | 2,836.0 | 143.0 | 70.4 |
| `regexp-split-match` | 2,730.7 | 2,528.0 | 2,528.0 | 0.0 | 0.0 | 234.0 | 259.1 | 14.1 |

"Before R3" is the shell with R1 and R2 (`45740b1`), "R3" the final R3 shell. With R4 the
interpreter runs no match of these kernels: what the matcher column keeps is
`regexp_validate.validateMatch` (103.5M on exec-short, 45.7M on backtrack), the check of every
match result before its consumers see it, native or interpreted. Backtracking costs 2,836M in
native code against
4,845M in the interpreter.

**G3** (whole-process callgrind of the x20 runs, `--jit-opt=20 --jit-threshold=20`, from
`modules/jit/prof/bench/fixed` in this lane's worktree, M0 measured here as in R3's note):

| benchmark | M0 (`025179d`) | R4 | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,636,211,168 | -7.20% |
| deltablue | 6,684,639,549 | 5,451,454,167 | -18.45% |
| crypto | 25,081,521,822 | 14,128,986,507 | -43.67% |
| raytrace | 21,060,710,464 | 20,883,286,945 | -0.84% |
| earley-boyer | 19,330,370,898 | 19,406,134,987 | +0.39% |
| regexp | 15,583,885,735 | 15,417,804,202 | -1.07% |
| splay | 1,773,529,495 | 1,773,823,584 | +0.02% |
| navier-stokes | 14,016,975,112 | 14,017,572,060 | +0.004% |

All eight print `done`. RegExp falls 191M from R3's 15,609M: its programs with word boundaries,
lookaheads and back references now run as native code. Crypto's count varies between runs by
its compile count, as R0 and R3 noted.

**After stacking on the pushed R3** (`8d1d708`, R3 merged with the branch at `d241361`) and
merging the branch at `2ea2cee` (item 3c, `check.deps`, the 4x verification; no conflict), the
shell passes the type checks of `jit`, `jit/shell` and `jit/embed-smoke`, `silk test` in `jit`
(146), `baseline_scripts.py` (84 scripts), `regexp_scripts.py` and the
corpus in the four configurations, and G3 from the same directory:

| benchmark | M0 (`025179d`) | R4 merged with `2ea2cee` | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,315,274,120 | -25.40% |
| deltablue | 6,684,639,549 | 4,983,597,528 | -25.45% |
| crypto | 25,081,521,822 | 13,037,375,509 | -48.02% |
| raytrace | 21,060,710,464 | 21,525,473,010 | +2.21% |
| earley-boyer | 19,330,370,898 | 20,222,554,018 | +4.62% |
| regexp | 15,583,885,735 | 15,098,747,179 | -3.11% |
| splay | 1,773,529,495 | 1,808,893,901 | +1.99% |
| navier-stokes | 14,016,975,112 | 14,017,831,877 | +0.01% |

RegExp falls 192M from R3 merged (15,291M), as it fell 191M before merging.

Seed 70159 is reported because `plain` and `regexp-check` (both of which run every match in the
interpreter) reach the 60-second timeout while `regexp` finishes; run without a timeout, the
interpreter takes 83 seconds on the loaded machine and prints exactly node's output, which is
also `regexp`'s. Native code is faster on its backtracking, not different.

## Decisions

- **`loop_split*` ensures five words first**, before the counter is decremented and saved:
  `saveChecked` may log two words and the split frame takes three, and a `RUN_GROW` exit
  resumes at the instruction, so ensuring after the decrement would decrement twice.
- **`saveChecked` is one shared routine** called from `set_i32`, `set_char_pos`, `loop` and
  `loop_split*` after `ensure(2)` at the call site, so the routine itself never exits.
- **The fold table is two bytes a unit**, the fold of a Latin-1 unit can be above 255
  (`µ` folds to U+039C); it is emitted only for programs with folded back references.
- **Lookbehind needs no template of its own**: the compiler emits `prev` and backward back
  references, the same lookahead frames hold it, as the interpreter's bytecode has it.
