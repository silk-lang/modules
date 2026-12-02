# Increment R1: the engine matcher (merge MR1)

1 December 2026, lane C, for Julia. Step 5, increment R1 of
[`../../../designs-draft/step5-regexp.md`](../../../designs-draft/step5-regexp.md) (sections 3 and
10), as [`../../../step1/plan.md`](../../../step1/plan.md) section 6.1 places it (after M1E; it adds
a `CompiledTable` field, so after M0 too). No host yet: no native regexp code exists, so every
exec runs in the interpreter exactly as before, through the new `Matcher`. Built on the branch
at `1c03c47` and merged with M5a (`934fb45`) before the checks. Shell and engine: one-unit
release builds of `02767c7`, kept as `~/bin/sjs-laneC-02767c7` and `~/bin/engine-02767c7`.

Commit names. The three merges into the lane were reworded before R1 merged, so that every
commit carries the subject form and the trailers; the trees did not change. This note names the
commits as they were built and measured. On the branch they are: `edaa748` is `4242090`,
`391d99e` is `6e81924`, `02767c7` is `0bf8629`, `11143e5` is `3dbe5c2`, `9f9c468` is `280b7b9`,
`89f6032` is `9305af1` and `c47c8d6` is `b230fb6`. The binaries in `~/bin` keep the old names.

## What landed

- **`engine/src/regexp_native.silk`** (new): the ABI of regexp code. The run block
  `RegExpRun` and its contract A1 to A5 (in the file's doc comment), `RegExpCode`, the statuses
  `RUN_MISS`, `RUN_HIT`, `RUN_POLL`, `RUN_GROW`, `RUN_BAIL`, `runLayout()` (offsets measured on a
  value), the table types `RegExpNativeEntry` and `RegExpNativeTable`, `RegExpCompile`,
  `BAIL_LIMIT`, the load limit, the program hash, and `INTERRUPT_COUNTER_INIT` and `UNDO_INLINE`,
  moved here from `regexp_exec` (which imports them).
- **`engine/src/js_regexp_native.silk`** (new): `setCompiler` (lends the storage, empties it,
  takes the hook), `codeFor` (one load and a branch without a host; with one, the tier-up count
  of design 3.2 and the synchronous compile hook), `link`, `refuse`, `noteBail` (`BAIL_LIMIT`
  bails refuse the width), `releaseAll`, and `stateOf`/`runsOf` for statistics and tests.
- **`CompiledTable.regexp`** (`RegExpNativeTable`, 56 bytes; ledger row) and
  `js_regexp_native.releaseAll` in `destroyRuntime`, beside `js_compiled_inline.releaseKept`.
- **`engine/src/js_regexp_matcher.silk`** (new): the `Matcher` of design 3.3. `make` (program
  and subject as values) and `of` (for a caller that has read both strings already) resolve the
  program's code once; `find` runs the code when there is some (`runNative`: the run block, 32
  registers and 256 stack words on the native stack, a heap list for more registers and for a
  stack that grows, polls served with the one interrupt closure, offsets checked with
  `validateCaptures`), and otherwise, or after a bail, the whole-literal search or the
  interpreter. The interrupt closure moved here from `js_regexp_intrinsics_exec`.
- **`js_regexp_intrinsics_exec.silk`**: `executeInto`, `narrowInto`, `executeFlat` and
  `matchLatin1` are deleted. `execute` (the match record for `builtinExec`) is a `Matcher` plus
  `validateMatch`, as `executeFlat` validated; `matchInto` takes a `Matcher`; `answerLatin1` and
  `answerWide` became one `answer` over a `Matcher`, with `answerWide` kept as the outlined
  UTF-16 entry of `quickExec` and `literalExec`. 1E's uniqueness guard in `refillResult` is
  unchanged: its call site moved from the two answer helpers into `answer`, in the same file.
- **`js_regexp_intrinsics_symbols.silk`**: `optimizedReplace`, `latinReplace`,
  `optimizedCallbackReplace`, `optimizedMatch` and `searchSplit` make one `Matcher` per call and
  find every match with it. `latinReplace` keeps its literal paths when the `Matcher` has no
  code (`literalUnits`), and otherwise runs the `Matcher` per match.
- **`regexp_exec.silk`**: `literalInto8`/`16` and `literalCount` became `literalHint8`/`16`,
  `literalAt8`/`16` and `literalUnits` (the `Matcher` parses a literal hint once); the
  `LITERAL_*` answers are gone.
- **`js_regexp_native_tests.silk`** (5 tests) with a test host whose compile hook links small
  hand-written codes that follow the run block's contract: tier-up at the threshold, both widths
  with their own state, a code that polls once and grows its stack twice (checking the copied
  words) before it answers, a native miss taken as the answer, bails up to `BAIL_LIMIT` falling
  back to the interpreter and then refusing the width, refusal, the table at its load limit and
  its saturated counter, the programs released at teardown (allocation counts back to zero), no
  host at all, and `runLayout`.
- **The three RegExp verifiers** (`engine/scripts/verify_regexp.py`, `_values.py`,
  `_intrinsics.py`) build their Silk probes on dev.107 again (closure syntax, a borrowed field's
  lifetime, `main`'s result, the fixture's `Realm` API, the Silk version from the workspace).
  They had not built since the port and had not run on this host; R1 fetched the pinned QuickJS
  sources (`bellard/quickjs` at `7d1c13c`, every file's sha256 as in `upstream.toml`) and the
  pinned Test262 (`d53ebc8`, the RegExp and String directories and the harness only), each into
  a directory of its own in the scratchpad.

## Checks

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `js_regexp_native_tests` (`silk test --file`) | 5 passed |
| engine `regexp_validate_tests`, `regexp_exec_tests`, `js_regexp_intrinsics_tests`, `js_regexp_compile_tests`, `regexp_compile_tests` | 12, 17, 12, 5, 3 passed |
| `scripts/check.py --skip-bench`, release engine `02767c7` | all checks passed (native suite, upstream and SilkJS scripts, bytecode images, differential plain against observed) |
| `silk test --timeout 900` in `jit` | 122 passed, 0 failed |
| test262 RegExp subset: `built-ins/RegExp`, `built-ins/String/prototype/{match,matchAll,replace,replaceAll,search,split}`, `annexB/built-ins/RegExp`, with the pinned config and known-error file, native runner built from this increment's sources | 2,254 tests, 0 errors (26 skipped by feature, in annexB); the branch head's runner gives the same |
| `verify_regexp_intrinsics.py` (pinned QuickJS) | PASS: 37 semantic cases, 11 C/native allocation sweeps, zero ledgers |
| `verify_regexp.py` (pinned QuickJS) | 1,366 disagreements, byte-identical on the branch head (`934fb45`) and on R1: 1,320 metadata (the engine's `FLAG_HINT`, bit 512, which QuickJS does not have), 0 executions of QuickJS's bytecode, 46 end-to-end (poll counts on four quantifier fixtures, 1684 to 1686 and 1840, under a 64-event budget). See decision 9 |
| `verify_regexp_values.py` (pinned QuickJS) | 84,384 of 109,839 exact-byte disagreements, byte-identical output on the branch head and on R1 (error text such as "invalid" against "Invalid", and the hint trailer in the bytecode). See decision 9 |
| `regexp_scripts.py`, release shell | 7 scripts, both configurations: all agree |
| `regexp_corpus.py`, release shell | 107,060 lines, both configurations: all agree |
| `baseline_scripts.py`, release shell | 55 scripts at thresholds 1, 5, 60, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: all agree |
| differential, `plain,observed,baseline,baseline-eager,opt,opt-eager,opt-stress,opt-reconcile`, `--count 500 --timeout 60`, seeds 81001 to 81500 | 500 agree, 0 mismatch; register backend 590 compiles in `opt` |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| G3 | every benchmark within 5% of M0 (below) |
| interpreter budget against `de946cf` | within 0.5% on all eight; worst Splay +0.37%, as before; RegExp +0.28%, below the branch head (below) |
| embed-smoke | `silk check` passes |
| after merging the branch's CD verification (`4ed072b`, jit files only), at `9f9c468`: `silk check` in the four packages, `silk test` in `jit`, `baseline_scripts.py` and `regexp_scripts.py` on its release shell, the eight x20 runs | pass, no warnings; 122 passed; 56 scripts at every threshold and both stress modes agree; 7 scripts agree; all print `done`. The engine did not change, so the engine checks and the budget stand |
| after merging M4 (`e05b2da`, which changes engine files: a compiler's view in `FieldLayout` and `FastArrayData`), at `c47c8d6`, rebuilt: `silk check` in the four packages, `check.py --skip-bench`, `silk test` in `jit`, `baseline_scripts.py`, `regexp_scripts.py`, `regexp_corpus.py`, the x20 runs, differential 500 over the eight configurations (seeds 82001 to 82500), the budget, G3 | pass, no warnings; all checks passed; 124 passed; 57 scripts agree; 7 scripts agree; 107,060 lines agree; all print `done`; 500 agree, 0 mismatch (register backend 1,011 compiles in `opt`; the first run was stopped with the session that started it and was run again whole); within 0.5% (below); G3 within 5% of M0 (below). The QuickJS verifiers and the Test262 subset were not run again: no regexp source changed in that merge |

Not run, and why: memcheck (R1 adds no script; the engine paths it adds without a host are a
null test, and the native paths run in the engine tests); flavour runs (R1 names no flavour;
`regexps` comes with R3); differential at 1,500 (R1 changes no JIT file and no configuration;
the light 500 over all eight configurations ran).

## Numbers

**Functions on the register backend** (`--jit-stats`, x20 runs at `--jit-opt=20
--jit-threshold=20`), optimized-register / optimized-slots: Richards 2 / 12, DeltaBlue 18 / 93,
Crypto 1 / 166, RayTrace 8 / 127, EarleyBoyer 4 / 30, RegExp 0 / 8, Splay 2 / 42,
NavierStokes 0 / 3 at `02767c7`, the same as M5a (R1 changes no JIT file). At `c47c8d6`, with
M4's `am3` op set merged: Richards 2 / 12, DeltaBlue 21 / 90, Crypto 13 / 154, RayTrace 17 / 118,
EarleyBoyer 4 / 30, RegExp 0 / 8, Splay 2 / 42, NavierStokes 0 / 3.

**G3, by instruction count.** Whole-process callgrind of the x20 runs, release shell `02767c7`,
against M0's recorded counts (`../../../step1/results/m0/README.md`) and M5a's
(`../../../step1/results/5a/README.md`):

| benchmark | M0 | M5a | R1 | R1 / M0 |
| --- | ---: | ---: | ---: | ---: |
| richards | 1,763,213,080 | 1,635,830,961 | 1,635,830,181 | -7.22% |
| deltablue | 6,684,639,785 | 5,488,603,821 | 5,448,156,475 | -18.50% |
| crypto | 25,248,366,576 | 25,142,571,818 | 25,134,941,557 | -0.45% |
| raytrace | 21,060,701,547 | 21,052,161,873 | 21,052,170,260 | -0.04% |
| earley-boyer | 19,330,347,104 | 19,400,018,142 | 19,399,589,142 | +0.36% |
| regexp | 15,584,079,521 | 15,912,600,483 | 15,696,908,637 | +0.72% |
| splay | 1,773,531,279 | 1,773,523,173 | 1,773,549,874 | +0.00% |
| navier-stokes | 14,016,951,582 | 14,017,386,225 | 14,017,385,984 | +0.00% |

**G3 after M4 came in**, same method, release shell `c47c8d6` (21:30 to 21:45 UTC), against M0
and M4's recorded counts (`../../../step1/results/4/README.md`):

| benchmark | M0 | M4 | merged c47c8d6 | / M0 | / M4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 1,763,213,080 | 1,635,872,658 | 1,635,872,775 | -7.22% | +0.00% |
| deltablue | 6,684,639,785 | 5,451,536,134 | 5,410,975,259 | -19.05% | -0.74% |
| crypto | 25,248,366,576 | 13,938,014,462 | 13,939,538,342 | -44.79% | +0.01% |
| raytrace | 21,060,701,547 | 20,882,384,162 | 20,882,380,335 | -0.85% | -0.00% |
| earley-boyer | 19,330,347,104 | 19,401,147,292 | 19,400,698,089 | +0.36% | -0.00% |
| regexp | 15,584,079,521 | 15,591,386,308 | 15,697,317,745 | +0.73% | +0.68% |
| splay | 1,773,531,279 | 1,773,754,151 | 1,773,782,083 | +0.01% | +0.00% |
| navier-stokes | 14,016,951,582 | 14,017,485,765 | 14,017,486,247 | +0.00% | +0.00% |

Every benchmark is within 5% of M0. RegExp is 106M (0.68%) above M4, and M4's shell gives
15,590,979,722 again in this session, so the difference is R1's. Split by function (callgrind
of both shells, inclusive): `builtinExec` +85M over 3,480,266 calls, about 24 instructions per
call, and `latinReplace` +20M over 1,493,835 calls. `builtinExec` is the entry compiled code
reaches through `exec`; the interpreter's own exec goes through `quickExec`, which R1 tuned
(table below), so the interpreter budget sees only +0.10% on RegExp. Handover: `execute`
behind `builtinExec` (a `Matcher` plus `validateMatch`) has not had the per-instruction pass that
`quickExec` and `latinReplace` had; R3 makes it the native entry, which is the place to do it.

RegExp at `02767c7`, before M4, read 1.36% (215.7M instructions) below M5a in the optimizer configuration, where the
benchmark's execs and replaces reach the engine through the same entries; the profile was not
split by function. DeltaBlue reads 40M (0.7%) below M5a; R1 changes nothing its compiled code
runs, and the optimizer's compile decisions vary between runs (M5a notes it for Crypto); not
traced.

## Interpreter budget

`SILKJS_PREPARSE_THREADS=0 python3 scripts/v8bench.py --instructions` with the measurement lock
and both build slots held (20:13 UTC), one-unit release engines from `~/bin`: the reference,
the branch head's engine (`bcc8ce7`, M5a's; no engine file changed after it on the branch) and
this increment's (`02767c7`).

| benchmark | de946cf | branch head bcc8ce7 | R1 02767c7 | R1 / de946cf | R1 / head |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 515,947,975 | 514,989,110 | 514,989,149 | -0.19% | +0.000% |
| deltablue | 730,286,174 | 707,917,333 | 707,917,192 | -3.06% | -0.000% |
| crypto | 3,160,772,452 | 3,164,749,229 | 3,164,941,620 | +0.13% | +0.006% |
| raytrace | 1,051,615,607 | 1,047,701,042 | 1,048,145,599 | -0.33% | +0.042% |
| earley-boyer | 1,072,571,432 | 1,075,958,917 | 1,075,958,983 | +0.32% | +0.000% |
| regexp | 1,165,542,568 | 1,169,915,808 | 1,168,804,045 | +0.28% | -0.095% |
| splay | 1,080,417,857 | 1,084,404,269 | 1,084,404,623 | +0.37% | +0.000% |
| navier-stokes | 1,138,502,745 | 1,140,546,566 | 1,140,546,473 | +0.18% | -0.000% |

A second run of RegExp, RayTrace and Splay at 20:20 gave the same counts within 20
instructions. After M4 came in, the merged engine `c47c8d6` against M4's engine `a73ceff`
and the reference, with the measurement lock and both build slots held (21:28 UTC):

| benchmark | de946cf | M4 a73ceff | merged c47c8d6 | c47c8d6 / de946cf | c47c8d6 / M4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 515,948,124 | 514,989,111 | 514,989,150 | -0.19% | +0.000% |
| deltablue | 730,286,314 | 707,917,449 | 707,917,245 | -3.06% | -0.000% |
| crypto | 3,160,922,551 | 3,164,898,735 | 3,165,083,817 | +0.13% | +0.006% |
| raytrace | 1,051,615,740 | 1,047,701,002 | 1,048,014,689 | -0.34% | +0.030% |
| earley-boyer | 1,072,571,916 | 1,075,958,935 | 1,075,958,836 | +0.32% | -0.000% |
| regexp | 1,165,550,704 | 1,167,664,018 | 1,168,823,157 | +0.28% | +0.099% |
| splay | 1,080,417,920 | 1,084,404,188 | 1,084,404,550 | +0.37% | +0.000% |
| navier-stokes | 1,138,502,767 | 1,140,546,432 | 1,140,546,517 | +0.18% | +0.000% |

An earlier run of the same three engines at 20:50 UTC, without the lock, gave the same picture.
Worst against `de946cf`: Splay +0.37%, unchanged. RegExp is 1.11M below the head
in this session. The head's RegExp reads 1,169.92M here against 1,167.66M in M5a's session
(`../../../step1/results/5a/README.md`) for the same binary; taken against that lower reading,
R1 would be +1.14M (+0.10%), which is also what the tuning runs measured (table below), and
RegExp stays at +0.28% against `de946cf` either way, since R1's own count is the same in both
(1,168.80M and 1,168.81M). The design expected RegExp to drop; it does not, because the replace
loops this engine ships already took slices once per call (`matchLatin1`) rather than re-reading
the program header per match, which is the saving the design counted on. The budget is per
benchmark, and the change on every other benchmark is 0.04% or less.


**What the Matcher cost before tuning** (callgrind of `v8bench.py`'s fixed RegExp run, 2
iterations, one-unit release engines; the branch head before R1 is `88d5d7d`'s engine, 1,167.66M):

| engine | RegExp instructions | against the head |
| --- | ---: | ---: |
| first Matcher (`edaa748`) | 1,190.48M | +22.81M (+1.95%) |
| `find` with one flag, outlined native and UTF-16 paths, `matchInto` inlined | 1,178.85M | +11.19M |
| `codeFor`'s null test weighed likely | 1,176.57M | +8.91M |
| `Matcher.of` taking the units; `latinReplace` reusing its slices | 1,173.64M | +5.98M |
| unchecked hint reads | 1,171.92M | +4.26M |
| cells derived once in `quickExec` and `literalExec` (`391d99e`) | 1,168.81M | +1.14M (+0.10%) |

The cost was codegen, not work: in `quickExec` the whole `Matcher` was stored to the stack
because out-of-line paths took `&Matcher`; `noteBail` was inlined into every replace loop with
its probe arithmetic hoisted into the loop's preheader; `matchInto` was not inlined into its five
callers; and the program and subject cells were re-derived with a tag test each. Found by
per-instruction callgrind (`--dump-instr=yes`) of `quickExec` and `latinReplace` against the head.

## Decisions

1. **`regexp_native` imports `js_heap`** for the cell header type. The design says it imports
   nothing from `js_*`, so that `js_core_types` can hold the table; `js_heap` imports nothing
   from `js_*` either, so the reason holds.
2. **`RegExpNativeTable` puts `threshold` and `linked` last**, sharing a word: 56 bytes instead
   of the design order's 64.
3. **`setCompiler` empties the lent entries and zeroes the counters** itself, and requires
   power-of-two sizes (entries at least `PROBES`) and a threshold from 1 to `0x7fff`, so a
   counter below the threshold plus one exec's step (at most threshold + 1) fits in 16 bits
   below the full mark `0xffff`.
4. **Lookups and insertions probe at most 8 slots**, so a lookup can stop at the first empty
   slot; entries are never removed before `releaseAll`. `link` fails, changing nothing, past 75%
   or when the 8 slots are taken.
5. **`execute` keeps `validateMatch`** on its match record, as `executeFlat` did; the other
   entries did not validate interpreter matches before and do not now. Native matches are
   checked with `validateCaptures` in the `Matcher` (design 3.3, step 2).
6. **Two constructors**, `Matcher.make(realm, program, input)` (the design's) and
   `Matcher.of(realm, cell, bytecode, wide, units, length)` for callers that have read both
   strings: the budget measurement showed the second read cost RegExp about 3M instructions.
7. **`find` tests one precomputed flag** (no code and a Latin-1 subject), and native code and
   UTF-16 subjects go to one outlined `findOther` that takes scalars, which returns `RUN_BAIL`
   when a Latin-1 subject's code bailed so `find`'s own interpreter path runs (one interrupt
   closure per width, as before). `codeFor` weighs "no host" as the likely branch with
   `silk.core.hint.likely`: with a host the call is made once per `Matcher`, so the weight costs
   it nothing that matters.
8. **The tier-up count is taken once per `Matcher`**: once per exec, and once per replace,
   match or split call (design 3.3: code is resolved once per `Matcher`).
9. **The two QuickJS verifiers that compare bytes do not pass on this branch, before R1 or
   after**, and R1 does not change one byte of their output. Their disagreements are the
   engine's own extensions of the compiler (the search-hint flag and trailer, error text) and
   poll counts that follow from the hint's search, none of which R1 touches (R1 changes no
   compiler code and no matching code; the interpreter runs the same `execute`). The check's
   question for R1 (did the refactor change a regexp result?) is answered by the identical
   verifier output on both builds, by `verify_regexp_intrinsics.py`'s pass, by 0 errors on the
   Test262 subset, by the corpus and the regexp scripts in every tier, and by the engine suite.
   Teaching the verifiers the hint extension is left as its own task.
10. **`execute8` and `execute16` stay** in `RegExpExecutor`: the regexp tests and the verifier
    probe call them.

## Ledger

`CompiledTable.regexp`, `RegExpNativeTable`, 56 bytes (`RuntimeState` +56). Read on the
interpreter's path: `regexp.entries` once per `Matcher` (every exec, and every replace, match
or split call), a load and a branch. Row in `../../../step1/results/ledger.md`.

## Verification

1 and 2 December 2026, a separate worktree (`wt/verify-r1`) at `ce23b53` (the branch with R1 and
M4 merged), one-unit release builds of the engine (`ce23b53` kept as `~/bin/engine-ce23b53`, the
verified head `a9d7393` as `~/bin/engine-a9d7393`) and of the shell at `a9d7393`
(`~/bin/sjs-vr1-a9d7393`).

**Read against the design, the contract and the plan.** Every item the plan's R1 row owns is
there: `regexp_native.silk` (the run block, A1 to A5 in its doc comment, the statuses,
`runLayout`, the table types, `BAIL_LIMIT`, the moved `INTERRUPT_COUNTER_INIT` and
`UNDO_INLINE`), `js_regexp_native.silk` (`setCompiler`, `codeFor` with the tier-up count of
design 3.2, `link`, `refuse`, `noteBail`, `releaseAll`), `CompiledTable.regexp` with its ledger
row, `releaseAll` in `destroyRuntime`, the `Matcher` and its callers, and `executeInto`,
`narrowInto`, `executeFlat` and `matchLatin1` deleted. Lifetimes: every entry retains its
program when it is made (`entryFor`, for `link` and `refuse` alike) and `releaseAll` releases
every non-empty slot, so a program's address cannot be reused under its key while it is one;
the counters are keyed by unretained addresses but are only a hint. A full table saturates the
counter, as the design says. The hook runs before any code of the exec, and every caller that
runs JavaScript (`optimizedCallbackReplace`, `getLastIndex`'s coercion) does so before the
`Matcher` is made or after its loop; a script that recompiles the RegExp from `lastIndex`'s
`valueOf` and from a replace callback gives node's answers. The poll is the interpreter's (the
same budget per exec, reset before the next run), the first growth copies the stack's first
`top` words (A2) and later ones double the list, and a list that cannot grow fails with
`OutOfMemoryError`, mapped by `matchFailure` as the interpreter's `growUndo` failure is. The
capture copy follows `REOP_match` (in place up to 24 slots, a spill list past that) and is
checked with `validateCaptures`. The literal paths now also serve `matchInto`'s callers; sticky
programs have no literal hint (`regexp_compile`), so the search is the exec's own.

**Found and fixed here:**

- **The bail count overflowed** (`1887433`). A `Matcher` resolves its code once, so one made
  before its width was refused keeps running that code; with code that bails on every match, a
  global replace, match or split called `noteBail` per match and the `u16` count trapped with an
  arithmetic overflow at the 65,536th bail. `noteBail` now returns for a refused width. The new
  test `nativeMatchesSpillValidateBailWideAndStop` runs 70,000 finds on one such `Matcher` and
  traps without the fix. It also covers the native paths no test reached: more than 32 registers
  and more than 24 capture slots (both heap lists), offsets past the subject failing as
  `RegExpValidationError`, a UTF-16 subject's bail answered by the UTF-16 interpreter, and a poll
  the interrupt handler stops failing as `RegExpTimeout`. Removing the `validateCaptures` test,
  or sending a UTF-16 bail to the Latin-1 path, each makes it fail (restored after).
- **A duplicated constant** (`a9d7393`): R1 added `REGISTERS_INLINE` (32) for the `Matcher`
  while `regexp_exec` kept its own literal 32 for the same rule in two places; it now imports
  the constant. `Matcher.make` lost a dead first store. No code change (the budget below gives
  the same counts as `ce23b53` on seven benchmarks and 72K fewer on Crypto).

**Generators** (scratchpad, not kept). One draws patterns from a grammar (groups, named groups,
lookarounds, back references, quantifiers and lazy forms, anchors, classes, Latin-1 and wide
atoms, surrogates, 13 to 40 optional groups for more than 32 registers, whole literals) with
flags from `gimsyd` and `u`, on narrow, wide and long (up to 400 repeats) subjects, and applies
exec loops with global and sticky `lastIndex`, test, replace with `$` patterns and with a
function, `replaceAll`, split with limits, match, `matchAll`, search, upper-cased subjects for
case folding, and literal regexps in loops, printing `RegExp.$1`, `$2`, `lastMatch`, the
contexts and `input` after each: 1,500 programs (about 75,000 cases). The other runs whole-literal
programs (the `Matcher`'s literal paths, now reached from `optimizedReplace`, the callback
replace, match and split too) through every caller on Latin-1 and UTF-16 subjects with
`$`-patterns and the statics: 600 programs. Against `de946cf`, R1's engine agrees on every
program but two, where the reference throws the `InternalError` of the `{0}` trap R0 fixed and
R1 gives node's answer. Against node 22, the second generator agrees everywhere; the first
differs on 88 programs, every difference in the legacy statics after `split` (node's split
runs its own sticky copy), the same in the reference engine, and one program that times out in
both engines (catastrophic backtracking node survives). The verified head gives byte-identical
output to `ce23b53` on all 600 literal programs and the first 300 of the others.

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings (the engine's first two runs were OOM-killed beside other builds and were run again with both slots held) |
| `js_regexp_native_tests` | 6 passed (5 before, plus the new one) |
| `regexp_validate_tests`, `regexp_exec_tests`, `js_regexp_intrinsics_tests`, `js_regexp_compile_tests`, `regexp_compile_tests` | 12, 17, 12, 5, 3 passed |
| `scripts/check.py --skip-bench`, release engine `a9d7393` | all checks passed |
| `silk test --timeout 900` in `jit` | 124 passed, 0 failed |
| `baseline_scripts.py` | 57 scripts at every threshold and both stress modes: all agree |
| `regexp_scripts.py`, `regexp_corpus.py` | 7 scripts and 107,060 lines, both configurations: all agree |
| differential, all eight configurations, `--count 500 --timeout 60`, seeds 91001 to 91500 | 500 agree, 0 mismatch; register backend 1,124 functions in `opt` |
| `verify_regexp_intrinsics.py` (pinned QuickJS `7d1c13c`, fetched here) | PASS: 37 semantic cases, 11 allocation sweeps, zero ledgers |
| `verify_regexp.py`, `verify_regexp_values.py` | 1,366 disagreements (1,320 metadata, 0 VM, 46 end-to-end) and 84,384 of 109,839, the counts R1 records (decision 9) |
| after merging the branch (F3, the known-read fix and their verifications, `69220dd`), at `3a883ba`, rebuilt: `silk check` in the four packages, `js_regexp_native_tests`, `silk test` in `jit`, `baseline_scripts.py`, differential 500 over the eight configurations (seeds 92001 to 92500) | pass, no warnings; 6 passed; 129 passed; 59 scripts agree; 500 agree, 0 mismatch (register backend 1,000 functions in `opt`). The merge changed no regexp file, so the budget and G3 below stand |
| after merging F2 (`f289487`, engine files outside the regexp code), at `3780159`, rebuilt: `silk check` in the four packages, `silk test` in `jit`, `baseline_scripts.py`, differential 500 over the eight configurations (seeds 93001 to 93500) | pass, no warnings; 129 passed; 60 scripts agree; 500 agree, 0 mismatch (register backend 1,094 functions in `opt`). The budget and G3 below were measured before F2 and F3 came in |
| after merging increment 5b (`ca9b920`, JIT files only), at `1dea055`, rebuilt: `silk check` in the four packages, `silk test` in `jit`, `baseline_scripts.py`, differential 500 over the eight configurations (seeds 94001 to 94500) | pass, no warnings; 130 passed; 77 scripts agree; 500 agree, 0 mismatch (register backend 3,311 functions in `opt`) |
| Test262 RegExp subset | not run: the native runner has no build entry in the package and needs its own manifest; no matching code changed in this verification |

**The headline numbers reproduce.** Interpreter budget (`v8bench.py --instructions`, both build
slots held, 23:38 UTC), against `de946cf`, R1's engine `ce23b53` / the verified head `a9d7393`:
Richards -0.19% / -0.19%, DeltaBlue -3.06% / -3.06%, Crypto +0.14% / +0.14%, RayTrace -0.36% /
-0.36%, EarleyBoyer +0.32% / +0.32%, RegExp +0.28% / +0.28%, Splay +0.37% / +0.37%,
NavierStokes +0.18% / +0.18%; worst Splay +0.37%, as reported. G3 (callgrind, the M0 method,
both slots held, 23:41 to 00:02 UTC), the shell `a9d7393` against `sjs-m0-025179d` measured
in the same session:

| benchmark | M0 | a9d7393 | / M0 |
| --- | ---: | ---: | ---: |
| richards | 1,763,213,031 | 1,635,872,709 | -7.22% |
| deltablue | 6,684,637,636 | 5,451,519,108 | -18.45% |
| crypto | 25,246,850,406 | 14,133,250,678 | -44.02% |
| raytrace | 21,060,704,115 | 20,882,396,844 | -0.85% |
| earley-boyer | 19,330,370,592 | 19,401,303,487 | +0.37% |
| regexp | 15,905,802,980 | 15,697,678,062 | -1.31% |
| splay | 1,773,529,010 | 1,773,757,532 | +0.01% |
| navier-stokes | 14,016,975,226 | 14,017,485,961 | +0.00% |

All eight print `done`. M0's RegExp reads 15,905.8M here against the 15,584.1M M0 recorded (the
path effect of plan section 2); against the recorded count the head is +0.73%, as R1 reports.
Every benchmark is within 5% of M0 either way. Crypto reads 14,133M against R1's 13,940M after
M4: the optimizer's compile decisions vary between runs, as M5a notes for Crypto; not traced.

Left open: a `Matcher` keeps running a width's code after that width is refused, for the rest of
its call (correct, and bounded now); dropping it at the refusal would need `find` to take the
`Matcher` mutably in every caller, which is R3's to weigh with a host.
