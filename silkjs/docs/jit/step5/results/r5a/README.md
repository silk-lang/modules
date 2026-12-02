# Increment R5a: wide subjects without u or v

2 December 2026, lane C (remote machine), for Julia. Step 5, increment R5a of
[`../../../designs-draft/step5-regexp.md`](../../../designs-draft/step5-regexp.md) (sections 4.7,
4.8 and the R5a row of section 10), on top of R4 ([`../r4/README.md`](../r4/README.md)). Shell:
one-unit release build, kept on this machine as `~/bin/sjs-laneC-r5a`. R5a changes only
`modules/jit`; the engine is R3's.

## What landed

- **`jit/src/regexp_x64_tables.silk`**: `Step`, what a one-character step matches for a width:
  its Latin-1 table, and for UTF-16 subjects the units above 255 it matches as sorted, merged
  ranges (`regexp_exec.stepMatches` and the class ranges of the program), or `bail` for the
  case-insensitive steps, whose folding beyond Latin-1 stays the interpreter's (design 4.7).
  `Step.ofWord` is the word characters of a word boundary, `Step.ofSet` a first-unit set (any
  unit above 255 may start a match).
- **`jit/src/regexp_x64.silk`**, for `compile(program, true)` on programs without u or v:
  - 16-bit loads of the subject (`movzx eax, word [r8 + 2 r10]`) in every template that reads
    a unit; `char` runs compared eight bytes (four units) at a time against immediates;
  - one test for every one-character step (`testUnit`): the byte table or one or two compares
    below 256, then above 255 inline compares for up to four ranges or a scan of the step's
    ranges kept after the code; a bailing step meeting a unit above 255 exits with `RUN_BAIL`
    (its stack words released first by the `popBail` stub where a template has pushed);
  - STAR and PLUS scan with the same test (`scanRun`); the search's skips use `pcmpeqw` on
    eight units a block, the units-above-255 lanes found with `psubusw` against 255, for the
    first-unit set and the prefix `any`'s skip (`findUnits`, `blockMask`), and a step's test
    for longer sets (`findStep`);
  - a step that matches no unit (`char32` without u, whose code point no single unit holds):
    `jmp fail`, as the interpreter answers;
  - word boundaries and folded back references through `Step` (a fold above 255 bails).
  Programs with u or v on wide subjects are refused `wide-unicode` until R5b.
- **`jit/src/jit_regexp.silk`**: `RegExpHost.bails()`, the `RUN_BAIL` answers so far, which
  the statistics and the new test read.
- **Tests**: `regexp_x64_tests.wideProgramsAgree` (every pattern family of R3 and R4 and twelve
  patterns with members above 255, every flag set but u, on 64 units mixing Latin-1 with units
  above 255: letters with folds above 255 and without, the separators, spaces above 255, the
  Kelvin sign and long s; a bail is no difference, and at least one must happen),
  `jit_engine_tests.regexpWidths` (one program compiled for each width, each at its own
  threshold) and `regexpBailRefuses` (16 bails refuse the width, and every bailed exec answers
  as the interpreter does).

## Checks

| Check | Result |
| --- | --- |
| `silk check` in `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 139 passed, 0 failed |
| `baseline_scripts.py`, release shell | 57 scripts, all agree |
| `regexp_scripts.py` | 7 scripts in the four configurations: all agree |
| `regexp_corpus.py` | 107,060 lines in the four configurations (with `--jit-regexp-check`): all agree, no trap |
| corpus refusals (`--jit-regexp=1 --jit-stats`, one process) | 3,061 compiled; refused: `wide-unicode` 1,044 (R5b), `literal` 206, `size` 8, `table-full` 11; 809 execs bailed |
| differential | 1,500 programs (seeds 1 to 1,500) in `plain`, `observed`, `opt`, `regexp`, `regexp-check`, `regexp-off`, `node`: 0 mismatches, 43 reference-only; 200 programs of the `regexps` flavour (seeds 70001 to 70200, `--hot 30 --no-minimize`) in `plain`, `regexp`, `regexp-check`, `node`: 0 mismatches, 10 reference-only |
| interpreter budget | not run: R5a changes no engine path |
| G3 against M0 | every benchmark within 5%; RegExp -0.74% (below) |

`literal` grows from R4's 153 to 206: whole-literal programs given UTF-16 subjects without u
are now refused for that width by the same rule (the engine's `literalHint16` search) instead of
`unsupported-wide`.

## Numbers

**Kernels** (callgrind, whole process, as in R4's note; millions). The kernels' subjects are
Latin-1 strings, so R5a changes little: the code of each program grows by the wide variant's
compile where a UTF-16 string reaches it.

| kernel | total R4 | total R5a | total R5a with the follow-up |
| --- | ---: | ---: | ---: |
| `regexp-exec-short` | 3,359.9 | 3,368.5 | 3,360.1 |
| `regexp-replace-global` | 1,804.8 | 1,810.7 | 1,808.6 |
| `regexp-scan-long` | 779.1 | 783.8 | 781.8 |

**G3** (as in R3's and R4's notes, M0 measured here):

| benchmark | M0 (`025179d`) | R5a | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,636,211,168 | -7.20% |
| deltablue | 6,684,639,549 | 5,451,454,167 | -18.45% |
| crypto | 25,081,521,822 | 14,127,516,657 | -43.67% |
| raytrace | 21,060,710,464 | 20,883,286,945 | -0.84% |
| earley-boyer | 19,330,370,898 | 19,406,134,987 | +0.39% |
| regexp | 15,583,885,735 | 15,468,456,027 | -0.74% |
| splay | 1,773,529,495 | 1,773,823,584 | +0.02% |
| navier-stokes | 14,016,975,112 | 14,017,572,060 | +0.004% |

All eight print `done`. RegExp is 50.7M (0.33%) above R4's 15,417.8M; the follow-up below
finds where it goes and removes all but the one-time compile.

**On the pushed R4** (`a0b5277`, R4 merged with the branch at `2ea2cee`; no conflict), the shell
passes the type checks of `jit`, `jit/shell` and `jit/embed-smoke`, `silk test` in `jit` (149),
`baseline_scripts.py` (84 scripts), `regexp_scripts.py` and the corpus in the four
configurations, and G3 from the same directory:

| benchmark | M0 (`025179d`) | R5a on `a0b5277` | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,315,274,064 | -25.40% |
| deltablue | 6,684,639,549 | 4,983,597,534 | -25.45% |
| crypto | 25,081,521,822 | 12,803,055,497 | -48.95% |
| raytrace | 21,060,710,464 | 21,525,472,954 | +2.21% |
| earley-boyer | 19,330,370,898 | 20,222,553,962 | +4.62% |
| regexp | 15,583,885,735 | 15,149,486,624 | -2.79% |
| splay | 1,773,529,495 | 1,808,893,907 | +1.99% |
| navier-stokes | 14,016,975,112 | 14,017,831,883 | +0.01% |

RegExp is 50.7M above R4 merged (15,098.7M), the same step as before merging.

**Follow-up: where the 50.7M went** (`c2943e0`). The benchmark was measured again with the one
program R5a newly compiles for UTF-16 subjects taken out (re17,
`/(^|[^\\])\"\\\/Qngr\((-?[0-9]+)\)\\\/\"/g`, replaced by its result: its subjects never
hold its required literal, so `replace` returns them unchanged). Under R4 re17 costs 111.2M,
under R5a 118.3M; without it R5a is still 43.7M above R4. The parts:

| part | instructions | cause |
| --- | ---: | --- |
| narrow programs R4 already compiled | +36.7M | R5a tested a set of two members or two non-members (`[^/:]` and the like) with two compares where R4 read the byte table: 9 instructions a unit in a run's loop instead of 7 |
| re17 native against interpreted | +7.0M | every exec scans about 2,300 units for the literal's rarest unit and finds none; the scan loop tested its bound at the top and jumped back at the bottom, 9 instructions a block of 8 units against about 8 in the interpreter's `findUnit` |
| compile, once | about +7M | re17's wide variant: `Step.of` asks `stepMatches` about every unit above 255 for its `any` (6.6M) |

The fix: every set of 2 to 254 Latin-1 members reads the table again (one member or one
non-member stays one compare), and the search loop tests its bound once ahead and again at
its bottom, 7 instructions a block. On a micro-benchmark of re17 over a UTF-16 copy of its
subject, an exec costs 4,875 instructions in the interpreter, 5,095 with R5a's code and 4,813
with the fix. With the fix the shell passes the type checks, `silk test` in `jit` (149),
`baseline_scripts.py` (85), `regexp_scripts.py` and the corpus in the four configurations,
and G3:

| benchmark | M0 (`025179d`) | R5a with the fix | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,212,466 | 1,315,274,064 | -25.40% |
| deltablue | 6,684,639,549 | 4,983,597,534 | -25.45% |
| crypto | 25,081,521,822 | 13,029,936,873 | -48.05% |
| raytrace | 21,060,710,464 | 21,525,472,954 | +2.21% |
| earley-boyer | 19,330,370,898 | 20,222,553,962 | +4.62% |
| regexp | 15,583,885,735 | 15,104,192,238 | -3.08% |
| splay | 1,773,529,495 | 1,808,893,907 | +1.99% |
| navier-stokes | 14,016,975,112 | 14,017,831,883 | +0.01% |

RegExp is now 5.5M above R4, the one-time compile; the verification below (`e14ce92`) makes
that compile find each kind's units above 255 once a process. The fixed shell runs the 200 `regexps` programs (`--hot 30 --no-minimize`) and
the first 300 of the main set in step 5's configurations: 0 mismatches, 9 reference-only in
each, and seed 70159, the timeout R4's note describes (the interpreter's two configurations
reach 60 seconds, the native one prints node's output). Merged with the verification (`e14ce92`) and the branch at `67d3930`, the
shell passes `silk test` in `jit` (151), `baseline_scripts.py` (87), `regexp_scripts.py` and
the corpus, and G3 stays within 5% of M0: richards -25.88%, deltablue -25.42%, crypto -48.00%,
raytrace +2.34%, earley-boyer +4.67%, regexp -3.08% (15,104,281,110), splay +2.01%,
navier-stokes +0.01%. The 322M the verification saw on its own shell (the engine's field cache
moving with the heap's layout) does not show on this one.

## Decisions

- **Latin-1 sets read the byte table from two members to 254** (the follow-up): a table
  test is one byte compare and a branch, which two compares never beat.
- **Ranges above 255 are tested in place, not through bitmaps.** Up to four ranges are inline
  compares; more are a linear scan of the ranges kept after the code. The design's binary
  search pays only for classes with many ranges above 255, which the kernels and benchmarks do
  not run; it waits for a measured need.
- **The case-insensitive steps bail on a unit above 255** (design 4.7): the fold of such a
  unit needs the case tables the interpreter holds; a bail reruns the exec in the interpreter,
  and after 16 the engine refuses that width (R1's accounting).
- **A first-unit set on a wide subject keeps every unit above 255 as a candidate**: the
  program's set is of Latin-1 units, so the skip stops at any unit above 255 and the program
  decides there.

## Verification (lane C, independent)

2 December 2026. Read: the diff of `ce02cea` against design 4.7, 4.8 and the R5a row of 10, the
plan's row, and `regexp_exec` (stepMatches, rangeContains, classHas, foldCode, isWord, the
Wide searches, skipToSetBits, greedyRun, backReference) for 16-bit subjects. The templates match
the interpreter: the clipped class ranges, the bails of the case-insensitive steps (also from
the search's skip and the folded back reference, the pushed word popped first), the word
characters above 255, the first-unit set's stop at any unit above 255 (as `Wide.findAny` and
`skipToSetBits`), and the registers each template uses.

Checks on R5a as pushed: `silk check` in `jit`, `jit/shell`, `jit/embed-smoke` pass; `silk test`
149 passed; `baseline_scripts.py` 85 scripts, `regexp_scripts.py` and the corpus agree. The
corpus refusals in one process vary from run to run in both shells, by the programs the table
holds when it fills: 3,056 to 3,063 compiled and `table-full` 9 to 16 (`literal` 205 or 206);
`wide-unicode` 1,044, `size` 8 and 809 bails every time. G3 RegExp 15,149,422,277.

Generators (`gen-r5a`, interpreter, `--jit-regexp=1`, `--jit-regexp=1 --jit-regexp-check`, node
22): 94,800 random programs on R5a and 29,100 with the fix below, over all flag sets but u
and v, each on a subject holding a unit
above 255 and on its Latin-1 copy, with members above 255, ranges across 255, `\s`, `\S`,
separators and folds; and focused sections: every one-character step of 55 patterns over all
65,536 units in seven flag sets, the same quantified, the Kelvin sign, long s, µ, ÿ and their
folds under i with back references, word boundaries next to units above 255, the search's skips
with the first match at every position of subjects of 0 to 40 units, one program alternating
Latin-1 and UTF-16 subjects past the 16 bails, stack growth and polls on wide subjects. No
difference; two check runs that passed 90 s agree without a time limit. (Seeds whose
interpreter run passed 90 s on the loaded machine, 61 files, were skipped.)

**Fault: every wide compile asked the interpreter about all 65,280 units above 255 for each
dot, any, space, not_space and word boundary step it built** (`Step.of`, `Step.ofWord`), about
3.7M instructions a step; the design wants a compile in tens of microseconds. `/x\s/` on a UTF-16
subject took 7.3M instructions for the whole process against 3.5M on a Latin-1 one; 200
programs like `/^\s*(\S+)\s+(\S+)\s*$/` took 1.1 s of `regexp-ns`, 30 programs of 400 such steps
3.8 s (their Latin-1 compiles 22 ms). Fixed: `regexp_x64_tables.Highs` holds each kind's ranges
above 255, found once from the same predicate; the host keeps it for the process and
`regexp_x64.compile` takes it (required). After the fix those 200 programs take 15 to 34 ms and
the 30 take 37 to 61 ms (a loaded machine); test `wideCompilesFindEachHighOnce`. The checks
above pass again (`silk test` 150) and every generator section agrees.

G3 RegExp with the fix reads 15,471,324,885, but none of the difference is the regexp code: the
regexp functions and the compile's predicate calls are unchanged (the benchmark's one wide
program needs each kind once either way), and the 322M are in the engine's field cache
(`refillFieldCached` +159M, `readFieldCachedNoting` +159M, `baselineGetField2` +62M), whose slots
are chosen by the address of the reading bytecode: the host's one long-lived allocation moves
the heap. Run with `GLIBC_TUNABLES=glibc.malloc.tcache_count=0`, R5a reads 15,150,792,283 and the
fix 15,150,953,407.
