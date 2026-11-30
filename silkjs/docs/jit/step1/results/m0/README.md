# M0: the start-of-step reference

30 November 2026, recorded at merge M0 (Step 1, increment 0; [`../0/README.md`](../0/README.md)), as
[`../../plan.md`](../../plan.md) section 3 asks. Shell: one-unit release build of the M0 commit,
kept as `~/bin/sjs-laneA-025179d`. "Before" is the release shell of the branch before M0
(`~/bin/sjs-3de5f18`), measured beside it.

## Richards: optimized instructions

`valgrind --tool=callgrind --dump-instr=yes $S --jit-opt=20 --jit-threshold=20 --jit-dump --jit-stats
x20-richards.js` from `modules/jit/prof/bench/fixed`, then
`2026-11-30-evidence/tools/breakdown.py` ([`breakdown-richards.txt`](breakdown-richards.txt)).

| | M0 | before |
| --- | ---: | ---: |
| optimized code (`code:opt`) | **1,513,097,725** | 1,513,097,889 |
| whole run | 1,841,672,660 | 1,843,419,564 |
| JIT compiler (`jit-compiler`) | 198,875,987 | 199,487,272 |

The plan expected 1,511M within 0.1%; M0 is 1,513.1M, +0.14%. The 1,511M was measured on the
`ece792f` shell; the branch before M0 already gives 1,513.1M, and M0 changes it by 164
instructions. The Step 1 gate line (650M) is absolute and does not move.

## Crypto `am3`: instructions per inner iteration

`am3.js` from `step05/guards/tools/make_am3.py` (sha256 `d290b42d...`, follow-up U3): 1,642,800
inner iterations ([`breakdown-am3.txt`](breakdown-am3.txt)).

| | M0 | before |
| --- | ---: | ---: |
| optimized code | 477,676,519 | 477,676,519 |
| per inner iteration | **290.8** | 290.8 |

The memo's 290.4 is the `ece792f` shell's 477.1M; the Step 1 line is 48.0 (memo item 2).

## The eight x20 benchmarks: optimizer CPU (G3's reference)

`2026-11-30-evidence/tools/engines.py --rounds 15 --cpu 1`, whole-process CPU (user + sys) of
`$S --jit-opt=20 --jit-threshold=20 x20-<bench>.js`, the two shells interleaved and rotated per
round, under the measurement lock with both build slots held and no valgrind running. Median
[quartiles], ms. Raw samples: [`g3-x20-opt-cpu.json`](g3-x20-opt-cpu.json).

| benchmark | M0 (the G3 reference) | before |
| --- | ---: | ---: |
| richards | 158.6 [157.2, 159.9] | 163.2 [161.8, 165.6] |
| deltablue | 750.5 [732.9, 793.1] | 750.9 [737.1, 792.7] |
| crypto | 1,960.8 [1,928.0, 2,012.9] | 1,976.9 [1,927.4, 2,033.4] |
| raytrace | 2,540.0 [2,421.4, 2,666.9] | 2,424.1 [2,386.4, 2,516.1] |
| earley-boyer | 2,158.9 [2,129.1, 2,217.5] | 2,129.0 [2,059.3, 2,222.3] |
| regexp | 1,737.8 [1,700.1, 1,772.2] | 1,722.1 [1,687.9, 1,812.7] |
| splay | 380.6 [371.1, 408.5] | 382.6 [378.7, 406.5] |
| navier-stokes | 1,192.7 [1,174.0, 1,229.3] | 1,188.4 [1,177.4, 1,235.4] |

G3 (defaults item 8): from M3 on, no benchmark's optimizer CPU more than 5% above the M0 column.
RayTrace's M0 median is 4.8% above the shell before it, with overlapping quartiles and equal
fastest runs (2,361.8 against 2,357.7 ms); under callgrind the M0 run executes 21,287M
instructions against 21,617M before it (-1.5%), so the difference is the host's, and the M0
column stands as measured.

## Compile cost (`jit: cost` totals)

The `jit: cost optimized` lines of a `--jit-dump` run sum to what `--jit-stats` reports. Sizes and
counts are deterministic; times are medians of 15 runs pinned to core 1 under the measurement lock
([`compile-cost.json`](compile-cost.json)). JIT compiler instructions are callgrind's
`jit-compiler` category of the runs above.

| | Richards | DeltaBlue |
| --- | ---: | ---: |
| optimized compiles (`attempts`) | 13 | 109 |
| bytecode bytes translated | 1,292 | 12,790 |
| SSA instructions translated / after optimization | 6,175 / 4,663 | 17,149 / 11,838 |
| optimized code bytes | 389,120 | 1,165,310 |
| baseline functions / bytes | 15 / 58,434 | 65 / 166,589 |
| compile time, all reports (`compile-ns`), ms | 23.3 | 57.2 |
| translate / optimize / verify / backend, ms | 3.2 / 8.4 / 1.2 / 8.8 | 6.7 / 21.7 / 2.9 / 17.6 |
| JIT compiler instructions (callgrind) | 198.9M | 1,052.1M |

The plan's gate session compares compile cost against this (step1/plan.md 5.4: more than 30%
slower is a finding to fix in Step 1).
