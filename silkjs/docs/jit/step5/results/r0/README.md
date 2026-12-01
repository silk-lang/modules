# Increment R0: RegExp measurement

1 December 2026, lane C, for Julia. Step 5, increment R0 of
[`../../../designs-draft/step5-regexp.md`](../../../designs-draft/step5-regexp.md) (section 10), as
[`../../../step1/plan.md`](../../../step1/plan.md) section 6.1 places it. Built on the branch at
`16c2564` (M5a.0). Shell and engine: one-unit release builds of `0b58d6a`, kept as
`~/bin/sjs-laneC-0b58d6a` and `~/bin/engine-0b58d6a`.

## What landed

- **Five kernels** in `engine/bench/kernels/` (design 8.6), each fixed work with a checksum, listed
  in `engine/scripts/jit_kernels.py`:
  `regexp-exec-short` (Octane's `Exec` with its `re0`, `re1`, `re3`, `re9` over 64 short
  subjects of each, 59 to 63 of them distinct, 1,280,000 execs), `regexp-replace-global` (`s.replace(/\s+/g, '')` and
  `s.replace(/[\s\xa0]+$/g, '')` over 64 subjects of 40 to 400 units), `regexp-scan-long`
  (`/\bfoo(\d+)\b/g` over a 200 KB text, 160 passes), `regexp-backtrack` (eight patterns with
  alternation, `(a|ab)*c`, back references, lookahead and lookbehind, on 32 subjects) and
  `regexp-split-match` (`split(/,\s*/)` and `match(/\d+/g)`). Subjects are built before `kernel()`
  from Park and Miller's generator (`seed * 48271 % 2147483647`, exact in doubles), so every
  engine gets the same strings. Every checksum equals node 22's and node 24's. The generator was
  replaced in the verification (below): the first one lost its low bits. `jit_kernels.py` sizes its name column to the longest kernel name.
- **`jit/tests/regexp/`**, seven scripts (design 8.2): `exec`, `replace`, `split-match`, `groups`,
  `unicode`, `long`, `patched`. They cover exec and test (plain, global, sticky, lastIndex read and
  written), the legacy statics after each, replace with strings, every `$` pattern and functions,
  replaceAll, split with limits, match, matchAll, search, named groups and the d flag, lookbehind,
  back references, case folding, units above 255 and surrogate pairs with and without u and v, a
  1 MB subject, a pattern with 255 captures, a subclass with its own exec, a `RegExp.prototype.exec`
  patched part way through, a `Symbol.replace` object and a replaced `Array.prototype.push`. The
  interpreter's output of every script equals node 22's.
- **`jit/scripts/regexp_scripts.py`** runs them and passes when each configuration prints what the
  interpreter prints. The configurations are the tiers that call RegExp natives today,
  `--jit-baseline --jit-threshold=1` and `--jit-opt=1 --jit-threshold=1`; R3 adds the regexp
  compiler's flags to that one list (`CONFIGS`).
- **`jit/scripts/regexp_corpus.py`** writes JavaScript from `engine/scripts/verify_regexp.py`'s
  `fixtures()` (design 8.3) and runs it in the same configurations (it imports `CONFIGS`). Each
  pattern is compiled with its flags plus g and with its flags plus y, and both are executed at
  each start through `lastIndex`; each exec prints the index, `lastIndex` after it, every capture,
  and the d flag's indices and named groups. `--write FILE` writes the script and runs nothing.
- **`2026-11-30-evidence/tools/breakdown.py`** (additive, plan 6.4): regions named by
  `jit: regexp code at` dump lines form the category `code:regexp` with a machine-class table of
  their own; functions of `js_regexp_matcher` (R1) count as `regexp`. A run without regexp code
  prints what it printed before.
- **An engine fix the corpus found** (`94fd13a`, its own commit): `/(a){0}b/.exec('b')` trapped
  ("Captures.get: index out of range" in `buildPlainResult`), on this branch and on both reference
  engines `de946cf` and `ece792f`. The compiler removes a group quantified `{0}`, so the program
  is `save_start`, a run of chars, `save_end`, `match`, and it got the whole-literal search hint,
  whose search fills group 0 alone, while the result array keeps a slot for every group.
  `regexp_compile.searchHint` now gives the literal hint only to a program with one capture, and
  `regexp_validate` refuses a literal hint in a program with more. Tests:
  `regexpLiteralHintsOnlyInProgramsWithoutGroups` (compiler and validator) and
  `engine/tests/silkjs/regexp_removed_groups.js` (values from V8).

## Checks

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 119 passed, 0 failed |
| `silk test --file src/regexp_validate_tests.silk`, `--file src/regexp_compile_tests.silk` in `engine` | 12 and 3 passed (the new test among the 12) |
| `scripts/check.py --skip-bench`, release engine `0b58d6a` | all checks passed (with `regexp_removed_groups.js` and its image run) |
| `regexp_scripts.py`, release shell | 7 scripts, both configurations: all agree |
| `regexp_corpus.py`, release shell | 2,141 fixtures, 107,060 lines, both configurations: all agree, exit 0. Before the fix the interpreter trapped at fixture 1,483 |
| `baseline_scripts.py`, release shell | 52 scripts at thresholds 1, 5, 60, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: all agree |
| differential, `plain,observed,baseline,baseline-eager,opt,opt-eager,opt-stress,opt-reconcile`, `--count 500`, seeds 1 to 500 | 499 agree; seed 46 timed out in all six JIT configurations at the 20 s default while the host ran three lanes; alone with `--timeout 60` it agrees, and its output is identical on the shell before the fix. Register backend in `opt`: 322 compiles, as at M5a.0 |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| G3 | every benchmark within 0.05% of M0 or below it (below) |
| interpreter budget against `de946cf` | worst Splay +0.37%, unchanged (below) |
| embed-smoke | `silk check` passes; the change touches no embedding path |

Not run, and why: memcheck (the increment adds scripts but no JIT code; the engine fix is one
compare in the compiler and one in the validator, covered by the engine tests above); a flavour
run (R0 adds no differential flavour; `regexps` comes with R3); `verify_regexp.py` (it needs the
pinned QuickJS sources, which are not on this host; the corpus runs its fixtures through the
whole engine instead).

**The corpus beside node 22** (once, not part of the check): 65 of the 2,141 fixtures print
differently, all in features node 22 lacks or treats otherwise: pattern modifiers (`(?i:a)`),
duplicate named groups, more than the 254 groups SilkJS allows, a few v-mode classes, and starts
inside a surrogate pair with u or v. None is a question between tiers.

## Numbers

**Kernel table** (`jit_kernels.py --rounds 15`, `taskset -c 1`, under the measurement lock with
both build slots held; `silkjs` is the release engine, `silkjs-jit-opt` the shell with
`--jit-opt`, the kernels' optimizer column). Median [quartiles] of 15 processes, ms per
`kernel()` call; two sessions, one per node. Raw samples: [`kernels-node22.json`](kernels-node22.json),
[`kernels-node24.json`](kernels-node24.json).

| kernel | interpreter | opt | node 22 | node 24 | opt / lower V8 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `regexp-exec-short` | 291.1 [277.1, 305.6] | 314.8 [292.1, 352.7] | 83.7 [78.5, 96.5] | 90.0 [86.5, 97.2] | 3.76x |
| `regexp-replace-global` | 244.9 [238.2, 255.4] | 259.1 [250.7, 263.9] | 226.0 [216.3, 255.7] | 196.8 [190.6, 215.8] | 1.32x |
| `regexp-scan-long` | 61.6 [59.5, 63.6] | 69.2 [66.0, 75.9] | 40.5 [38.5, 49.6] | 44.7 [41.7, 51.7] | 1.71x |
| `regexp-backtrack` | 420.8 [403.0, 485.9] | 480.0 [453.2, 511.3] | 126.9 [123.9, 140.7] | 133.9 [129.0, 144.2] | 3.78x |
| `regexp-split-match` | 251.4 [235.8, 293.0] | 241.7 [229.3, 286.1] | 64.9 [63.5, 78.6] | 66.0 [64.0, 69.5] | 3.72x |

Taken in the verification with the corrected kernels, release engine and shell of `88d5d7d`
(the branch with R0, CD and 5a.0). SilkJS columns are from the node 22 session; the node 24
session gives them within 5% (largest: opt on `regexp-split-match`, 253.1, +4.7%). V8 binds with
the lower of the two (defaults item 7).

**Where the instructions go** (callgrind, `--dump-instr=yes`, one process per kernel wrapped as
`jit_kernels.py` wraps it; the opt run adds `--jit-stats --jit-dump`, then `breakdown.py`).
"Matcher" is the self instructions of the functions in `regexp_exec.silk` and
`regexp_validate.silk` (the design's matching row: matcher, helpers, validation); "regexp" is
`breakdown.py`'s category, which also holds the intrinsics. Millions of instructions. Breakdowns:
`breakdown-<kernel>-<interp|opt>.txt`; totals and categories: [`kernel-instructions.json`](kernel-instructions.json).

| kernel | interpreter total | interpreter matcher | opt total | opt matcher | opt regexp category | opt JIT code |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `regexp-exec-short` | 3,574.7 | 665.6 | 3,406.7 | 769.0 | 1,461.8 | 764.3 |
| `regexp-replace-global` | 2,496.7 | 1,984.0 | 2,650.6 | 1,984.0 | 2,308.9 | 29.2 |
| `regexp-scan-long` | 804.1 | 383.8 | 980.6 | 390.7 | 479.5 | 46.5 |
| `regexp-backtrack` | 6,039.8 | 4,868.8 | 6,443.8 | 4,914.6 | 5,381.3 | 316.3 |
| `regexp-split-match` | 2,770.8 | 710.7 | 2,835.4 | 710.7 | 1,369.2 | 72.6 |

These opt matcher counts are R3's "before": its check asks `regexp-exec-short` and
`regexp-replace-global` for at least 2x fewer matcher instructions, compared on the shell (the
engine binary inlines differently, which is why its matcher count of `regexp-exec-short` is
lower). What the table shows already: optimized code does not pay on these kernels. On
`regexp-scan-long` the opt run executes 22% more instructions than the interpreter and takes 12%
longer, and on `regexp-backtrack` 7% more and 14% longer, the difference being baseline code and
the native call path around it (`callPlain`, `genericFamilies`, the service entry); only
`regexp-exec-short`'s `Exec` reaches optimized code (521M). That is the cost R6's direct calls
remove; R3 to R5b cut the matcher row. (Same machine, same shell: these counts are the
verification's, with the corrected kernels; the implementer's counts for the first kernels are
reproduced below.)

**G3** (whole-process callgrind of the x20 runs, the method of
[`../../../step1/results/m0/README.md`](../../../step1/results/m0/README.md): `--jit-opt=20
--jit-threshold=20`, no `--jit-stats`, from `modules/jit/prof/bench/fixed`):

| benchmark | M0 | R0 (`0b58d6a`) | against M0 | against M5a.0 (`e5bcc41`) |
| --- | ---: | ---: | ---: | ---: |
| richards | 1,763,213,080 | 1,678,643,714 | -4.80% | +66 |
| deltablue | 6,684,639,785 | 5,933,681,338 | -11.23% | -46 |
| crypto | 25,248,366,576 | 25,064,989,629 | -0.73% | -184.6M (its compile count varies run to run) |
| raytrace | 21,060,701,547 | 21,037,910,705 | -0.11% | +66 |
| earley-boyer | 19,330,347,104 | 19,335,029,713 | +0.02% | +66 |
| regexp | 15,584,079,521 | 15,591,611,495 | +0.05% | +175 |
| splay | 1,773,531,279 | 1,772,678,200 | -0.05% | -46 |
| navier-stokes | 14,016,951,582 | 14,017,333,910 | +0.003% | -46 |

**Functions on the register backend** (`--jit-stats`, same x20 runs): Richards 0 / 13, DeltaBlue
5 / 102, Crypto 1 / 166, RayTrace 1 / 129, EarleyBoyer 1 / 33, RegExp 0 / 8, Splay 0 / 44,
NavierStokes 0 / 3 (optimized-register / optimized-slots), the counts of M5a.0. With
`--jit-stats` the x20 counts are higher (Richards 1,714.5M), and the `e5bcc41` shell gives the
same counts as this one under that command to within 107 instructions.

**Interpreter budget** (`v8bench.py --instructions`, engines from `~/bin`, under the measurement
lock with both build slots held):

| benchmark | `de946cf` | `16c2564` (before) | `0b58d6a` (R0) | R0 against `de946cf` |
| --- | ---: | ---: | ---: | ---: |
| richards | 515,947,382 | 514,987,341 | 514,987,341 | -0.19% |
| deltablue | 730,285,611 | 707,915,583 | 707,915,583 | -3.06% |
| crypto | 3,160,970,692 | 3,164,550,247 | 3,165,053,865 | +0.13% |
| raytrace | 1,051,615,083 | 1,047,699,293 | 1,047,699,293 | -0.37% |
| earley-boyer | 1,072,570,860 | 1,075,956,138 | 1,075,956,138 | +0.31% |
| regexp | 1,165,552,018 | 1,167,691,236 | 1,167,691,343 | +0.18% |
| splay | 1,080,417,238 | 1,084,402,844 | 1,084,402,844 | +0.37% |
| navier-stokes | 1,138,502,156 | 1,140,544,790 | 1,140,544,790 | +0.18% |

The fix adds 107 instructions to RegExp (the extra compare runs once per compiled program) and
nothing elsewhere. Crypto is not deterministic at this resolution: two more runs of each engine
gave 3,164.4M to 3,165.2M for both, so its +0.016% against `16c2564` is that spread. Worst
against `de946cf` stays Splay at +0.37%.

## Decisions

- **Fix the trap in R0 rather than skip its fixtures.** The corpus must pass, and a trap reachable
  from a one-line script is a bug, not a corpus limit. The fix is compile-time only, in two
  functions R1 does not touch, so it adds no exec-path work and no conflict with R1's `Matcher`.
  It is its own commit so it can be read apart from the tooling.
- **Validator refuses the literal hint with groups**, not only the compiler omitting it: the
  validator is where the executor's assumptions are stated for bytecode the compiler did not make.
- **Corpus starts.** A subject runs at every start when it has at most 32 units and at its
  fixture's starts when longer; every start of the 20,001-unit fixtures would make them quadratic.
- **A Latin-1 text runs once.** The engine keeps a string narrow exactly when every unit is below
  256 (`js_strings.substring` and the builders), so a fixture's UTF-16 copy of such a text is the
  same JavaScript string. Wide subjects are the texts with a unit above 255.
- **Skipped fixtures.** The shell has no interrupt budget flag, so the 9 typed-timeout controls and
  the 9 fixtures of three patterns that do not finish are left out: `^(a?){96}a{96}$`,
  `(?:a?){999999999999999999999999}b` and `(?=a){999999999999999999999999}b`, none done in 60 s
  on the interpreter (the last with u and v is a SyntaxError, skipped with its pattern). They are
  named in the script. 2,141 of 2,159 fixtures run.
- **255 captures means the engine's limit**: the whole match and 254 groups. A 255th group is a
  SyntaxError in SilkJS (QuickJS's limit), which `verify_regexp.py`'s capture-limit fixtures also
  cover.
- **Configurations at R0 are the tiers that exist.** The design's four configurations all carry
  `--jit-regexp`, which R3 adds; until then the scripts and corpus compare baseline and optimized
  code against the interpreter, which already exercises the native calls those tiers make.
- **The kernel table's opt column is `jit_kernels.py`'s `silkjs-jit-opt`** (`--jit-opt`, default
  thresholds), the column every other kernel is measured with, so R3 onward compare like with
  like. The RegExp benchmark's gate configuration (`--jit-opt=20 --jit-threshold=20`) stays the
  gate's (design section 9).
- **Two timing sessions, one per node**, because `jit_kernels.py` takes one V8; the SilkJS columns
  agree between them to 5% (first kernels: 4% but for one cell, 7%).

## Verification

1 December 2026, a separate worktree (`wt/verify-r0`) at `88d5d7d` (the branch with R0, CD and
5a.0), fresh one-unit release builds of the engine and the shell, kept as
`~/bin/engine-verify-r0-88d5d7d` and `~/bin/sjs-verify-r0-88d5d7d`.

**Read against the design and the plan.** R0 owns the five kernels, their `jit_kernels.py`
entry, `regexp_scripts.py`, `regexp_corpus.py`, `jit/tests/regexp/` and the `code:regexp`
category (plan 6.1), and all are there. The `breakdown.py` change is additive: the new first
category matches only `js_regexp_matcher`, which does not exist before R1, and the `regexp`
machine-class table prints only when regexp code ran. The engine fix is compile-time only: the
literal hint is the one hint whose search answers without the matcher (`literalInto8`,
`literalInto16`, `literalMatch` in `regexp_exec.silk`), the other hints still run the matcher and
fill every group, and the validator now states the same rule. Removing the validator's new line
makes `regexpLiteralHintsOnlyInProgramsWithoutGroups` fail, so the test tests it.

**Found and fixed here:**

- **The kernels' generator had lost its low bits.** `seed = (seed * 1103515245 + 12345) %
  2147483648` multiplies past 2^53, so the product is rounded and after a few calls every seed is
  a multiple of 64 to 512. `next(2)` then returned 0 in 4,984 of 5,000 calls, and every `next(n)`
  with an even `n` returned an even value. The subjects were not what the kernels' comments say:
  `regexp-backtrack`'s `(a|ab)*c` and `^(?:a|b|ab|ba|abb)+$` subjects were all `a`s, its
  lookbehind pattern never matched (every amount ended in `.9`), its back-reference subjects never
  repeated a word and its alternation subjects were always `foobarbaz`; `regexp-scan-long` never
  produced `xfoo`, `foo123x` or `foobar` (the cases `\b` and `\d` must reject) and made a fifth of
  its words matches; `regexp-replace-global` used only every other letter and always ended in
  trailing white space; `regexp-split-match` always used `,` alone as the separator. Every engine
  computed the same rounded sequence, so the checksums agreed and nothing failed. The kernels now
  use Park and Miller's generator, exact in doubles. Every checksum equals node 22's, node 24's,
  the engine's and the shell's (`--jit-opt` and `--jit-opt=2 --jit-threshold=1`); every pattern of
  `regexp-backtrack` matches between 1 and 13 of the 32 subjects. The kernel table, the
  instruction table, the breakdowns, `kernel-instructions.json` and both `kernels-node*.json`
  above are retaken with these kernels.
- **`patched.js` ran in the interpreter in both configurations.** With its two classes declared
  in the script, `--jit-baseline --jit-threshold=1 --jit-stats` reported 0 functions and compiled
  0, so the subclass, the patched `exec` and the replaced `push` never met compiled code. The
  subclasses are now constructor functions over `Reflect.construct` (same prototype chain, same
  output, equal to node 22's), and both configurations compile 11 functions (`--jit-opt=1` also
  optimizes 17). The cause is a tier-up fault of the shell, not of R0, present at M0 (`025179d`)
  and at `3de5f18`: `class C { constructor() { this.x = 1; } }; new C();` followed by a hot `f`
  leaves `f` uncompiled at `--jit-opt=20 --jit-threshold=20` (`reported 1 baseline-compiled 0
  baseline-refused 1`), while `function C()` gives `reported 2 baseline-compiled 2 optimized 1`.
  It is left for its own increment.
- `regexp_corpus.py` imported `subprocess` without using it; the longest corpus subject has
  20,001 units, not 40,002 (that is its UTF-16 byte count). Both corrected.

**The headline numbers reproduce.** Callgrind on the same shell and engine with the kernels as
R0 merged them: interpreter totals 3,701.5M, 2,541.0M, 2,751.6M, 2,575.1M, 2,357.4M and opt
matcher 834.0M, 2,025.6M, 922.4M, 1,465.2M, 565.0M (exec-short, replace-global, scan-long,
backtrack, split-match), each within 0.2% of the table R0 recorded. The kernel timing table above
is new because the kernels changed; for `regexp-exec-short`, whose work hardly changed, it gives
291.1 / 314.8 ms against R0's 298.9 / 312.3.

**Targeted generator** (`scratchpad/step1/verify-r0/gen`, not kept): patterns that mix literal
runs with groups the compiler removes (`{0}`, `{0,0}`), named groups, lookarounds, alternation,
classes and runs of 200 to 300 units around the hint's 255-unit cap, with flags from `imsu`, on
subjects with and without a unit above 255. Each pattern is executed with g and y at every
start, and with test, search, replace (string and function), split, match and matchAll. 10,000
patterns on 7 subjects each: node 22, the interpreter and `--jit-opt=1 --jit-threshold=1` agree
on all of them. The reference engine `de946cf` traps on 8 of the first 40 files (2,000
patterns), with the trap this increment fixed.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 120 passed, 0 failed |
| `regexp_validate_tests` with the validator's new line removed | the new test fails (restored after) |
| `regexp_scripts.py` | 7 scripts, both configurations: all agree (before and after the `patched.js` change) |
| `regexp_corpus.py` | 107,060 lines, both configurations: all agree; the written script is unchanged by the fix to the docstring and import |
| `baseline_scripts.py` | 54 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| differential, all eight configurations, `--timeout 60`, seeds 31001 to 32500 | 1,500 agree; register backend in `opt` 306 functions in the first 500 |
| G3 (callgrind, M0 method, `88d5d7d`) | Richards -7.30%, DeltaBlue -11.33%, Crypto +0.29%, RayTrace -0.06%, EarleyBoyer +0.02%, RegExp +0.06%, Splay -0.04%, NavierStokes +0.003%; all eight print `done` |
| interpreter budget against `de946cf` (under the measurement lock, both slots held) | Richards -0.19%, DeltaBlue -3.06%, Crypto +0.11%, RayTrace -0.43%, EarleyBoyer +0.32%, RegExp +0.18%, Splay +0.37%, NavierStokes +0.18%; worst Splay +0.37%, as reported |

The verification changed no engine or JIT source, so the budget and G3 above are those of the
branch it merged into.
