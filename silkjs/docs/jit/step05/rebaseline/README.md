# Step 0.5 re-baseline

Measured 30 November 2026, 14:47 to 15:35 (America/Sao_Paulo), on the ported release JIT shell, for
the plan's section 2 and its Step 0.5 row ([`../../plan-2026-11-30.md`](../../plan-2026-11-30.md)).

## Engines

| Name | What | Flags |
| --- | --- | --- |
| `opt` | SilkJS release JIT shell built from `ece792f` (one codegen unit), `build/x86_64-unknown-linux-gnu/release/silkjs-jit-shell`, sha256 `083afd90...4e0b35` | `--jit-opt=20 --jit-threshold=20` |
| `baseline` | same shell | `--jit-baseline` |
| `interp` | same shell | none |
| `node22` | node v22.23.5, V8 12.4.254.21-node.57, `/opt/node22/bin/node` | none (Ignition, Sparkplug, TurboFan; Maglev off) |
| `node24-maglev` | node v24.22.3, V8 13.6.233.17-node.63, npm package `node-linux-x64@24` | none (Maglev on by default) |
| `d8` | V8 16.0.141 canary, `storage.googleapis.com/chromium-v8/official/canary/v8-linux64-rel-16.0.141.zip` | not run, see below |

Every SilkJS run has `SILKJS_PREPARSE_THREADS=0`; `NODE_OPTIONS` and `BUN_OPTIONS` are unset.

**Maglev.** node 22 cannot run Maglev: with `--maglev`, `--trace-opt` shows only `target TURBOFAN`
compilations, and `%OptimizeMaglevOnNextCall` prints `Maglev is not enabled.` node 24 runs it by
default: `--trace-opt` shows completed `target MAGLEV` compilations of the benchmarks' own hot
functions on all eight (Richards 28 Maglev / 13 TurboFan, DeltaBlue 65 / 24, Crypto 43 / 8, RayTrace
36 / 25, EarleyBoyer 49 / 20, RegExp 16 / 5, Splay 20 / 5, NavierStokes 23 / 17; `am3`,
`lin_solve`, `SplayRun`, `BinaryConstraint.chooseMethod` among them). Full listing:
[`maglev-verify.txt`](maglev-verify.txt). So `node24-maglev` is the active-Maglev V8 of the plan.

**d8 was not measured.** The canary zip downloaded and unpacked (d8 sha256 `05aacafb...068024`,
build config: x64 release, Maglev and TurboFan, pointer compression, sandbox), but this session's
permission policy refused to execute the downloaded `d8` binary, so there is no d8 column. Running
it needs the user to allow that. The best Maglev-active V8 here is node 24.

## Host and method

4-core Intel Xeon at 2.1 GHz (family 6 model 207), 15 GB, Linux 6.18 in a Firecracker VM, quiet
(only a read-only document auditor ran alongside). Every timed run is pinned to core 1
(`taskset -c 1`), so V8's helper threads share that core with its main thread and their CPU is in
the whole-process figures. Engines are interleaved, and the engine order rotates every round.

There is no hardware performance counter in this VM: the kernel logs `Performance Events:
unsupported CPU family 6 model 207 no PMU driver, software events only`. `perf` 6.8.12
(`linux-tools-6.8.0-151-generic` from apt) installs and runs, but `cycles`, `instructions`,
`L1-dcache-load-misses` and `LLC-load-misses` read `<not supported>` whatever the paranoid level.
The hardware section therefore uses cachegrind with a cache simulation and `wait4()` resource use.

## 1. Steady state

`make_warm.py` runners (fixed clock: captured before the Octane prelude, `performance.now` on
SilkJS, `process.hrtime.bigint` on node), 15 interleaved runs per engine (`steady.json`, all raw
chunks kept). Steady state is the median of the last 10 of the 20 chunks, times 20; where a file
holds two Octane benchmarks (Crypto: Encrypt and Decrypt; EarleyBoyer: Earley and Boyer) the two
are summed. The table gives the median and the fastest of the 15 per-run figures.

| Benchmark | opt | baseline | interp | node22 | node24-maglev | opt / node22 | opt / node24 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Richards | 136.5 / 134.0 | 683.7 / 663.8 | 851.9 / 822.8 | 35.6 / 34.0 | 35.1 / 31.1 | 3.84x | 3.89x |
| DeltaBlue | 580.3 / 567.5 | 1,419.8 / 1,394.6 | 1,262.8 / 1,190.2 | 36.5 / 31.1 | 57.7 / 41.1 | 15.90x | 10.05x |
| Crypto | 1,843.3 / 1,759.7 | 2,325.5 / 2,272.0 | 4,361.4 / 4,234.3 | 237.2 / 229.8 | 238.1 / 225.0 | 7.77x | 7.74x |
| RayTrace | 2,325.0 / 2,225.7 | 2,992.3 / 2,867.5 | 2,078.4 / 2,028.7 | 210.2 / 194.1 | 198.0 / 189.3 | 11.06x | 11.74x |
| EarleyBoyer | 2,051.8 / 1,931.7 | 2,530.0 / 2,399.8 | 1,898.0 / 1,821.6 | 244.5 / 218.1 | 272.3 / 247.2 | 8.39x | 7.53x |
| RegExp | 1,615.5 / 1,548.7 | 1,612.3 / 1,539.5 | 1,245.3 / 1,200.2 | 493.0 / 480.5 | 492.6 / 456.8 | 3.28x | 3.28x |
| Splay | 131.4 / 124.8 | 154.9 / 141.4 | 101.9 / 99.2 | 26.4 / 24.6 | 31.9 / 25.0 | 4.99x | 4.12x |
| NavierStokes | 1,158.2 / 1,147.2 | 1,121.8 / 1,105.9 | 1,700.9 / 1,667.2 | 147.8 / 146.4 | 148.0 / 145.4 | 7.84x | 7.83x |

Geometric mean of opt / V8 steady state: 6.98x against node22, 6.40x against node24-maglev.

### In-script total of the 20 chunks (ms, median / min) and warm-up excess (total minus steady state, median)

| Benchmark | opt total | baseline total | interp total | node22 total | node24-maglev total | opt excess | baseline excess | interp excess | node22 excess | node24-maglev excess |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Richards | 164 / 157 | 726 / 667 | 887 / 822 | 61 / 53 | 71 / 49 | 24 | 7 | 16 | 22 | 34 |
| DeltaBlue | 671 / 635 | 1,475 / 1,403 | 1,329 / 1,210 | 132 / 120 | 159 / 142 | 75 | 46 | 58 | 93 | 102 |
| Crypto | 2,032 / 1,870 | 2,494 / 2,285 | 4,602 / 4,281 | 331 / 315 | 313 / 290 | 160 | 119 | 139 | 88 | 74 |
| RayTrace | 2,514 / 2,326 | 3,083 / 2,887 | 2,138 / 2,069 | 323 / 302 | 318 / 303 | 191 | 76 | 61 | 108 | 116 |
| EarleyBoyer | 2,083 / 1,948 | 2,603 / 2,400 | 1,953 / 1,843 | 408 / 374 | 428 / 404 | 45 | 47 | -5 | 154 | 149 |
| RegExp | 1,683 / 1,572 | 1,679 / 1,513 | 1,295 / 1,208 | 588 / 566 | 601 / 550 | 69 | 29 | 32 | 96 | 93 |
| Splay | 143 / 136 | 158 / 147 | 106 / 101 | 136 / 123 | 114 / 53 | 9 | 4 | 3 | 110 | 85 |
| NavierStokes | 1,181 / 1,151 | 1,143 / 1,110 | 1,766 / 1,668 | 200 / 193 | 221 / 208 | 10 | 9 | 21 | 52 | 66 |

Notes:
- The excess of SilkJS is small because chunk 1 is not much slower than the rest, not because
  SilkJS warms up well: its steady state is itself slow.
- The interpreter beats the optimizer in steady state on RayTrace (2,078 vs 2,325 ms), EarleyBoyer
  (1,898 vs 2,052), RegExp (1,245 vs 1,616) and Splay (102 vs 131).
- node24-maglev's DeltaBlue steady state is slower than node22's and spreads widely (fastest 41 ms, median
  58, against 31 and 37): in the last ten chunks some runs are still in Maglev code.
- V8's Splay chunks include young and old collection pauses: steady state (median chunk) is 26 to
  32 ms while the 20 chunks total 114 to 136 ms.
- Splay's x20 run loop is not most of its process. `w-splay-phases.js` (Setup and TearDown timed on
  the same clock, 15 runs, `splay-phases.json`), median ms:

| Engine | Setup (8,000 inserts) | 80 runs (20 chunks) | steady state | TearDown |
| --- | ---: | ---: | ---: | ---: |
| opt | 169.5 | 146.6 | 136.5 | 34.9 |
| interp | 165.6 | 106.6 | 103.6 | 25.4 |
| node22 | 145.0 | 152.5 | 29.9 | 23.4 |
| node24-maglev | 160.4 | 117.4 | 31.2 | 2.9 |

## 2. Cold whole-process CPU

The fixed `tools/engines.py` (fail-fast), 15 interleaved rounds, user plus system CPU of the whole
process on the x20 runners (`cold.json`, raw samples kept). No cell failed. Median / fastest / IQR.

| Benchmark | opt | baseline | interp | node22 | node24-maglev | opt / node22 | opt / node24 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Richards | 162 / 158 / 9 | 687 / 659 / 83 | 877 / 825 / 77 | 85 / 80 / 6 | 97 / 87 / 16 | 1.90x | 1.67x |
| DeltaBlue | 787 / 710 / 78 | 1,505 / 1,455 / 88 | 1,259 / 1,212 / 122 | 160 / 145 / 26 | 188 / 169 / 21 | 4.93x | 4.19x |
| Crypto | 2,046 / 1,918 / 141 | 2,493 / 2,356 / 147 | 4,739 / 4,354 / 201 | 362 / 341 / 19 | 366 / 326 / 51 | 5.64x | 5.59x |
| RayTrace | 2,479 / 2,320 / 187 | 3,111 / 2,896 / 153 | 2,199 / 2,030 / 101 | 348 / 319 / 31 | 345 / 335 / 19 | 7.12x | 7.19x |
| EarleyBoyer | 2,165 / 2,028 / 143 | 2,664 / 2,496 / 169 | 1,955 / 1,875 / 98 | 448 / 400 / 45 | 473 / 432 / 40 | 4.83x | 4.58x |
| RegExp | 1,733 / 1,650 / 163 | 1,720 / 1,645 / 110 | 1,398 / 1,282 / 141 | 715 / 646 / 88 | 705 / 658 / 45 | 2.42x | 2.46x |
| Splay | 383 / 370 / 121 | 411 / 379 / 27 | 329 / 319 / 36 | 342 / 322 / 68 | 300 / 249 / 79 | 1.12x | 1.28x |
| NavierStokes | 1,359 / 1,176 / 164 | 1,239 / 1,130 / 139 | 1,855 / 1,697 / 287 | 236 / 229 / 31 | 302 / 249 / 71 | 5.76x | 4.50x |

Geometric mean of opt / V8 cold CPU: 3.60x against node22, 3.41x against node24-maglev. node 24
starts slower than node 22 (Richards 97 vs 85 ms, NavierStokes 302 vs 236) even though its steady
state is the same or better.

Against the plan's 30 November table (lib-silkjs `d74b8e9`, 3 rounds): DeltaBlue's optimizer went
from 561 to 787 ms in the port (the polyFields miss path, G2 in the earlier integration notes),
Splay from 620 to 383 ms. The other six are 1 to 10% slower (Crypto 1,865 to 2,046, RegExp 1,590
to 1,733), which the old 3-round medians on a noisy host cannot tell apart from noise.

### Reproduced (follow-up U4, 1 December 2026)

The verification of 30 November did not rerun this table. Rerun on 1 December, 09:41 to 09:54 UTC,
under the measurement lock with both build slots held, on the same `ece792f` shell (sha256
`083afd90...4e0b35`, kept as `~/bin/sjs-u4-ece792f`), the same node binaries and the same
`engines.py` command with two more columns (the warm V8 columns below), 15 rounds on core 1
(`u4/cold.json`). Median / fastest / IQR:

| Benchmark | opt | baseline | interp | node22 | node24-maglev | opt / node22 | opt / node24 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Richards | 154 / 145 / 37 | 670 / 631 / 75 | 858 / 745 / 109 | 85 / 77 / 16 | 103 / 92 / 19 | 1.81x | 1.49x |
| DeltaBlue | 752 / 656 / 108 | 1,497 / 1,385 / 175 | 1,270 / 1,122 / 155 | 159 / 138 / 29 | 202 / 178 / 43 | 4.74x | 3.73x |
| Crypto | 1,967 / 1,850 / 107 | 2,470 / 2,261 / 254 | 4,222 / 3,832 / 438 | 353 / 332 / 46 | 350 / 314 / 82 | 5.58x | 5.63x |
| RayTrace | 2,250 / 2,056 / 185 | 2,797 / 2,679 / 273 | 1,860 / 1,757 / 186 | 345 / 299 / 25 | 346 / 316 / 33 | 6.53x | 6.50x |
| EarleyBoyer | 2,267 / 1,959 / 247 | 2,809 / 2,447 / 482 | 2,069 / 1,751 / 446 | 477 / 411 / 97 | 528 / 458 / 77 | 4.75x | 4.30x |
| RegExp | 1,857 / 1,684 / 562 | 1,818 / 1,637 / 213 | 1,389 / 1,167 / 277 | 719 / 631 / 149 | 697 / 652 / 109 | 2.58x | 2.66x |
| Splay | 438 / 389 / 77 | 439 / 408 / 59 | 369 / 321 / 49 | 375 / 342 / 53 | 319 / 249 / 130 | 1.17x | 1.37x |
| NavierStokes | 1,107 / 977 / 119 | 1,104 / 969 / 227 | 1,695 / 1,502 / 318 | 219 / 203 / 18 | 259 / 226 / 31 | 5.05x | 4.27x |

Geometric mean of opt / V8 cold CPU: **3.50x against node22 and 3.29x against node24-maglev**
(30 November: 3.60x and 3.41x). The standing reproduces; single cells do not, to the 5% the plan
asks of a timing check. Against 30 November the medians moved by -18.5% (opt NavierStokes) to
+14.2% (opt Splay), and V8's by -14.1% to +11.6%; this session's IQRs are two to four times
30 November's (opt Richards 37 against 9 ms). The work did not change: whole-process instructions
of `opt` (cachegrind without cache simulation, `u4/counts.json`) equal the Step 0.5 counts of
`cachegrind.json` to within 0.01% on six benchmarks; Crypto reads +0.59% and RayTrace -0.63%,
which is the same order as the path effect seen on RegExp at M0 (the shell ran from `~/bin` here,
from the build directory then) and far smaller than their time changes (-3.9%, -9.2%). Splay,
whose count is equal to 0.0001%, is the outlier: opt 438 ms here and 469 ms in a second 15-round
session (`u4/cold-splay-2.json`; baseline 480, interp 376, node22 379, node24 345), against 383.
`wait4()` over 7 rounds (`u4/rusage.json`) puts the growth in user time (opt 328 to 403 ms, node22
272 to 301, node24 231 to 268) with system time, peak RSS and page faults unchanged, so it is the
host running the same memory-heavy work more slowly today, for both engines, and more for SilkJS.
Read cold cells as good to about 15% between sessions on this host, the geometric mean to about
3%, and compare engines only within one session.

### Warm or cached whole-process CPU, V8 (follow-up U6)

The plan's third table. `engines.py` now has phases (step 6 design, section 14): an engine named
`NAME@warm` gets one untimed training run per benchmark from an empty `{cache}`, the trained cache
is put back before every timed run, and a timed run that changes it is counted as `rewrote`.
The V8 columns are `node22@warm='env NODE_COMPILE_CACHE={cache} /opt/node22/bin/node'` and the
same for node 24, measured in the session above. Node reads the cache for the x20 runner
(`NODE_DEBUG_NATIVE=COMPILE_CACHE`: "cache ... was accepted") and no timed run rewrote it.
Median / fastest, ms:

| Benchmark | node22 | node22@warm | warm / cold | node24-maglev | node24-maglev@warm | warm / cold |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Richards | 85 / 77 | 90 / 77 | 1.055 | 103 / 92 | 100 / 85 | 0.971 |
| DeltaBlue | 159 / 138 | 158 / 144 | 0.996 | 202 / 178 | 203 / 163 | 1.005 |
| Crypto | 353 / 332 | 349 / 324 | 0.990 | 350 / 314 | 341 / 319 | 0.977 |
| RayTrace | 345 / 299 | 343 / 294 | 0.993 | 346 / 316 | 333 / 317 | 0.964 |
| EarleyBoyer | 477 / 411 | 482 / 416 | 1.009 | 528 / 458 | 542 / 464 | 1.027 |
| RegExp | 719 / 631 | 690 / 614 | 0.960 | 697 / 652 | 722 / 626 | 1.036 |
| Splay | 375 / 342 | 397 / 337 | 1.059 | 319 / 249 | 345 / 267 | 1.084 |
| NavierStokes | 219 / 203 | 226 / 202 | 1.031 | 259 / 226 | 245 / 223 | 0.945 |

Geometric mean warm / cold: 1.011 (node 22) and 1.000 (node 24). `NODE_COMPILE_CACHE` buys V8
nothing measurable here: it caches bytecode of one 10 KB script (9,640 bytes on node 22, 10,284 on
node 24, for Richards), whose parse and bytecode compile are a small part of a run of 85 ms or
more, and it holds no optimized code. Every cell is within its own IQR of the cold one. So the
warm V8 column equals the cold one, and a SilkJS warm column (Step 6 Part A, `ours@warm`) is
compared with V8's cold whole-process CPU, as the Step 6 gate already states.

## 3. Micro models

The evidence pack's `model/calls.js` (exact divisor 635,621), `model/alloc.js` and
`model/kernels.js`, unchanged, 15 interleaved processes per engine (`micro.json`, stdout of every
process kept). Each process prints its own best (and for `calls.js` its median) of several timed
repetitions; the table gives the median over the 15 processes and, in brackets, the fastest.

### Micro models (ns; median over 15 processes of each process's figure, min in brackets)

| Kernel (figure) | opt | baseline | interp | node22 | node24-maglev | opt / node22 | opt / node24 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| fib(27), best of 15 per process, ns/source call | 9.15 (8.91) | 11.49 (11.34) | 29.02 (28.35) | 3.17 (3.06) | 3.24 (3.22) | 2.89x | 2.82x |
| fib(27), median of 15 per process | 9.43 (9.27) | 11.81 (11.54) | 29.69 (28.96) | 3.21 (3.15) | 3.33 (3.26) | 2.94x | 2.83x |
| tree-sum, best, ns/call | 30.12 (29.50) | 38.39 (37.44) | 54.15 (53.16) | 8.21 (7.92) | 8.25 (7.89) | 3.67x | 3.65x |
| tree-sum, median, ns/call | 30.80 (29.68) | 39.63 (38.12) | 55.76 (53.77) | 8.41 (8.05) | 8.42 (8.14) | 3.66x | 3.66x |
| alloc, best of 5, ns/iteration | 266.50 (258.50) | 299.00 (292.50) | 214.00 (209.00) | 12.21 (11.85) | 12.59 (12.26) | 21.82x | 21.16x |
| am3, best of 5, ns/inner iteration | 18.59 (18.41) | 29.29 (28.85) | 62.23 (61.69) | 3.23 (3.17) | 3.08 (3.05) | 5.75x | 6.04x |
| lin_solve, best of 5, ns/inner iteration | 27.16 (26.32) | 26.32 (25.86) | 44.25 (43.87) | 6.07 (5.90) | 6.04 (5.99) | 4.48x | 4.50x |

- V8's `fib` is 3.17 to 3.21 ns per source call, not the 5.06 ns the plan derived by rescaling the
  old 4.53 ns figure. The Step 4 gate "`fib(27)` <= 1.15x V8 (<= ~5.82 ns)" therefore reads about
  3.7 ns on this harness, and `tree-sum` <= 1.15x V8 reads about 9.5 ns, not 13.5.
- `alloc.js` and `kernels.js` were not part of the clock fix: on SilkJS (no `process`) they time
  with 1-ms `Date.now`. Each timed repetition is 350 to 1,700 ms on SilkJS, so the error is under
  0.3% (the `alloc` figures move in 0.5 ns steps for that reason), but they should get the same
  monotonic clock as `calls.js`.

## 4. Hardware behaviour

Instruction and cache figures come from `valgrind --tool=cachegrind --cache-sim=yes` (valgrind
3.22.0) with I1 32 KiB 8-way, D1 48 KiB 12-way and LL set to one core's 2 MiB 16-way L2, so the LL
column counts data misses beyond L2 (the real L3 is 260 MiB and shared). These are single runs; the
counts are deterministic for SilkJS and close to it for node, where valgrind serializes V8's helper
threads and changes compile timing. CPU, peak RSS and minor faults come from `wait4()` over 7
interleaved runs (`rusage.json`, medians). Instructions per user second is cachegrind
instructions over that median user CPU, so for node it includes helper-thread instructions and
time. Combined data: `cachegrind.json`.

| Benchmark | Engine | Instructions | G instr / user s | D1 misses / kI | 2 MiB LL misses / kI | LL data misses | User / sys CPU ms | Peak RSS MB | Minor faults |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| splay | opt | 1.78G | 5.42 | 6.45 | 4.646 | 8.25M | 328 / 64 | 163 | 36,295 |
| splay | node22 | 1.76G | 6.45 | 8.92 | 4.871 | 8.55M | 272 / 76 | 153 | 33,737 |
| splay | node24-maglev | 1.11G | 4.79 | 7.89 | 4.353 | 4.82M | 231 / 72 | 178 | 35,881 |
| richards | opt | 1.77G | 10.97 | 1.84 | 0.111 | 0.20M | 161 / 4 | 30 | 2,367 |
| richards | node22 | 0.68G | 8.52 | 1.85 | 0.523 | 0.36M | 80 / 8 | 46 | 3,557 |
| richards | node24-maglev | 0.79G | 8.99 | 1.45 | 0.515 | 0.41M | 88 / 16 | 57 | 4,585 |
| deltablue | opt | 6.71G | 7.89 | 3.99 | 0.816 | 5.48M | 850 / 12 | 32 | 2,949 |
| deltablue | node22 | 0.90G | 6.55 | 6.92 | 1.988 | 1.79M | 138 / 12 | 48 | 6,444 |
| deltablue | node24-maglev | 1.23G | 7.17 | 5.09 | 1.658 | 2.04M | 172 / 20 | 66 | 7,412 |
| crypto | opt | 25.57G | 12.54 | 0.59 | 0.021 | 0.53M | 2038 / 8 | 34 | 3,786 |
| crypto | node22 | 4.49G | 13.10 | 0.74 | 0.158 | 0.71M | 343 / 20 | 45 | 5,837 |
| crypto | node24-maglev | 4.30G | 13.27 | 0.50 | 0.160 | 0.69M | 324 / 16 | 60 | 5,540 |
| raytrace | opt | 21.55G | 8.23 | 4.25 | 0.006 | 0.13M | 2619 / 12 | 28 | 1,883 |
| raytrace | node22 | 2.73G | 7.72 | 7.59 | 5.922 | 16.15M | 353 / 25 | 48 | 6,414 |
| raytrace | node24-maglev | 2.64G | 7.87 | 7.55 | 6.126 | 16.20M | 336 / 24 | 64 | 6,962 |
| earley-boyer | opt | 19.44G | 9.29 | 4.72 | 1.585 | 30.80M | 2091 / 20 | 42 | 7,895 |
| earley-boyer | node22 | 3.31G | 7.65 | 5.88 | 3.185 | 10.53M | 432 / 44 | 80 | 16,139 |
| earley-boyer | node24-maglev | 3.27G | 7.58 | 5.44 | 3.269 | 10.70M | 432 / 55 | 125 | 24,125 |
| regexp | opt | 15.65G | 9.28 | 2.51 | 1.770 | 27.69M | 1686 / 8 | 39 | 5,150 |
| regexp | node22 | 6.35G | 9.95 | 3.84 | 2.914 | 18.49M | 638 / 36 | 62 | 10,437 |
| regexp | node24-maglev | 5.72G | 8.13 | 4.07 | 3.233 | 18.50M | 703 / 32 | 89 | 13,140 |
| navier-stokes | opt | 14.02G | 11.67 | 1.50 | 0.017 | 0.24M | 1202 / 4 | 30 | 2,456 |
| navier-stokes | node22 | 1.93G | 8.83 | 6.36 | 0.549 | 1.06M | 219 / 16 | 49 | 5,089 |
| navier-stokes | node24-maglev | 2.02G | 8.28 | 6.27 | 0.566 | 1.14M | 244 / 16 | 60 | 5,969 |

What this says about Splay:
- SilkJS retires 5.42G instructions per user second on Splay (1.78G instructions, 328 ms user),
  not the 3.53G the plan quotes (2.19G over 620 ms on the pre-port shell). It is the lowest of the
  eight for SilkJS (5.4 to 12.5G) but node22 retires 6.45G and node24 4.79G on the same benchmark.
- Its beyond-L2 data misses per thousand instructions (4.65) are about V8's (4.87 node22, 4.35
  node24); its D1 misses per thousand are lower (6.45 vs 8.92 and 7.89). Peak RSS is 163 MB
  (V8: 153 and 178 MB) and minor faults are 36,295 (V8: 33,737 and 35,881). Splay is the only
  benchmark where SilkJS spends real system time (64 ms of 392, page faults); V8 spends 72 to 76.
- So on this measure Splay is memory-heavy for both engines, and SilkJS's footprint and miss rate
  are not worse than V8's. Its whole-process gap is 1.12x (node22) and 1.28x (node24); its
  steady-state gap is 4.1x to 5.0x, because V8's median chunk leaves out its collection pauses,
  which land in other chunks and in Setup.

### Splay: mutator and collector

SilkJS is single-threaded. Callgrind of the optimizer run with `--jit-dump`, split by the evidence
pack's `tools/breakdown.py` (`splay-breakdown-opt.txt`, `.json`), 1.81G instructions:
reference-count freeing 15.5%, allocation 5.8%, `HeapCell.destroyEmptied` 2.5%, cycle collector
0.2%, young promotion 0.1%: 24.1% of instructions are memory management, about 79 ms of the 328 ms
of user CPU, plus the 64 ms of system time. The rest is mutator: VM calls and frames 22.2%, other
engine 20.0% (`arrayAt` alone 8.4%), baseline code 15.4%, JIT compiler 10.5%, optimized code 7.9%.

V8 (`v8-splay-gc.json`, 7 runs each, per-thread CPU from `/proc/self/task/*/stat` at exit, 10 ms
granularity, so threads that exited early are missing):

| | node22 | node24-maglev |
| --- | ---: | ---: |
| Scavenge pauses, `--trace-gc`, summed (wall ms, one core) | 182.4 (17 pauses) | 155.1 (12 pauses) |
| Main thread CPU ms, default | 120 | 130 |
| Helper threads CPU ms, default (parallel scavenge, concurrent marking, background compile) | 140 | 110 |
| Main / helpers with `--single-threaded-gc` | 240 / 30 | 240 / 20 |

V8 does most of its Splay collection on helper threads; with one core those threads take turns
with the main thread, so the pauses are wall time that includes helper work. Forcing the collector
onto the main thread moves 110 to 120 ms there, which is the collector's CPU on Splay.

### SplayRMS

The x20 runner calls `b.run()` directly and TearDown resets the statistics, so it does not expose
Octane's latency figure. `w-splay-rms.js` prints `SplayRMS()` just before TearDown (480 samples:
400 from Setup, one per run), 15 runs each (`splay-rms.json`):

| | RMS pause ms, median (min to max) | SplayRMS | Octane SplayLatency score (100 x 2,739,514 / SplayRMS) |
| --- | ---: | ---: | ---: |
| opt | 0.957 (0.916 to 1.326) | 9,574 | 28,614 |
| node22 | 2.765 (2.569 to 3.836) | 27,648 | 9,909 |
| node24-maglev | 3.264 (1.747 to 4.854) | 32,640 | 8,393 |

Reference counting gives SilkJS a third of V8's RMS pause on this runner. The sample count is not
Octane's (it runs for a second, so V8 takes thousands of samples), so compare the engines with each
other, not with published scores.

**Reproduced (follow-up U4, 1 December 2026).** Two more sessions of 15 interleaved runs each on
core 1, under the measurement lock, same shell and runner (`w-splay-rms.js` 099fb680), with the
driver now kept as `tools/rms.py` (`u4/splay-rms.json`, `u4/splay-rms-2.json`):

| | 30 November | 1 December, session 1 | 1 December, session 2 |
| --- | ---: | ---: | ---: |
| opt, RMS pause ms, median (min to max) | 0.957 (0.916 to 1.326) | 1.269 (1.040 to 1.915) | 1.365 (1.052 to 1.792) |
| node22 | 2.765 (2.569 to 3.836) | 3.266 (2.717 to 3.993) | 3.306 (2.910 to 4.273) |
| node24-maglev | 3.264 (1.747 to 4.854) | 3.804 (2.134 to 5.961) | 3.470 (1.907 to 5.298) |
| opt / node22 | 0.35 | 0.39 | 0.41 |
| opt / node24-maglev | 0.29 | 0.33 | 0.39 |
| SplayRMS (opt / node22 / node24), median run | 9,574 / 27,648 / 32,640 | 12,686 / 32,663 / 38,045 | 13,645 / 33,058 / 34,701 |

The finding holds: SilkJS's RMS pause is a third to two fifths of V8's on this runner. The
absolute pauses are 6 to 43% longer than on 30 November for every engine, in the same sessions
where Splay's whole-process CPU is 6 to 23% higher with an unchanged instruction count (section 2,
reproduction), so they move with the host. Compare engines within a session, not across days.

## Files

| File | Contents |
| --- | --- |
| `steady.json` | Steady-state runs: every run's 20 chunks per Octane benchmark, totals, process CPU, peak RSS, and summaries |
| `cold.json` | `engines.py` output: raw per-round CPU samples, min, median, IQR, max |
| `micro.json` | Every micro-model process's stdout and parsed figures, with summaries |
| `rusage.json` | `wait4()` resource use of the x20 runners, 7 rounds |
| `cachegrind.json` | Cachegrind totals per benchmark and engine joined with `rusage.json` |
| `splay-breakdown-opt.txt`, `.json` | Callgrind breakdown of SilkJS Splay |
| `v8-splay-gc.json` | V8 Splay `--trace-gc` pauses and per-thread CPU |
| `splay-rms.json`, `splay-phases.json` | SplayRMS and Splay Setup / run / TearDown times |
| `maglev-verify.txt` | Maglev compilations per benchmark on node 24, and node 22 refusing `--maglev` |
| `u4/` | Follow-ups U4 and U6, 1 December: `cold.json` (with the warm V8 columns), `cold-splay-2.json`, `splay-rms.json`, `splay-rms-2.json`, `rusage.json`, `counts.json` (opt instructions against `cachegrind.json`) |
| `tools/` | The drivers below |

## Commands

From `silkjs/`, with `SH=../build/x86_64-unknown-linux-gnu/release/silkjs-jit-shell`,
`N24=<dir>/node_modules/node-linux-x64/bin/node` (`npm install node-linux-x64@24` in a new
directory), `E=docs/jit/2026-11-30-evidence`, `R=docs/jit/step05/rebaseline`,
`export SILKJS_PREPARSE_THREADS=0; unset NODE_OPTIONS BUN_OPTIONS`, and
`ENGINES=(opt="$SH --jit-opt=20 --jit-threshold=20" baseline="$SH --jit-baseline" interp="$SH" node22=/opt/node22/bin/node node24-maglev=$N24)`.

The warm runners are not kept here; they regenerate byte for byte:

```sh
mkdir -p /tmp/warm && python3 $E/tools/make_warm.py modules/jit/prof/bench/fixed /tmp/warm
python3 $R/tools/make_rms.py /tmp/warm && python3 $R/tools/make_phases.py /tmp/warm
```

sha256 of what was run: `w-richards.js` fb0844d1, `w-deltablue.js` ec391c3d, `w-crypto.js`
f21f3e26, `w-raytrace.js` fc1d3868, `w-earley-boyer.js` bab2e826, `w-regexp.js` a216bd85,
`w-splay.js` ca46369a, `w-navier-stokes.js` 99d1ba79, `w-splay-rms.js` 099fb680,
`w-splay-phases.js` 4c07ca93.

```sh
python3 $R/tools/steady.py --rounds 15 --cpu 1 --warm /tmp/warm --out $R/steady.json "${ENGINES[@]}"
FIXED=modules/jit/prof/bench/fixed python3 $E/tools/engines.py --rounds 15 --cpu 1 --out $R/cold.json "${ENGINES[@]}"
python3 $R/tools/micro.py --rounds 15 --cpu 1 --model $E/model --out $R/micro.json "${ENGINES[@]}"
python3 $R/tools/rusage.py --rounds 7 --cpu 1 --fixed modules/jit/prof/bench/fixed --out $R/rusage.json \
  opt="$SH --jit-opt=20 --jit-threshold=20" node22=/opt/node22/bin/node node24-maglev=$N24
python3 $R/tools/tables.py $R
```

Splay extras (15 runs each, engines interleaved per run). SplayRMS, with the driver added at U4
(the 30 November runs used the same loop by hand):

```sh
python3 $R/tools/rms.py --rounds 15 --cpu 1 --warm /tmp/warm --out $R/u4/splay-rms.json \
  opt="$SH --jit-opt=20 --jit-threshold=20" node22=/opt/node22/bin/node node24-maglev=$N24
```

The U4 cold table and the warm V8 columns (U6) in one session:

```sh
FIXED=modules/jit/prof/bench/fixed python3 $E/tools/engines.py --rounds 15 --cpu 1 --out $R/u4/cold.json "${ENGINES[@]}" \
  node22@warm="env NODE_COMPILE_CACHE={cache} /opt/node22/bin/node" node24-maglev@warm="env NODE_COMPILE_CACHE={cache} $N24"
```

```sh
taskset -c 1 $SH --jit-opt=20 --jit-threshold=20 /tmp/warm/w-splay-phases.js   # and node22, node24
taskset -c 1 node --trace-gc --require $R/tools/threadcpu.js modules/jit/prof/bench/fixed/x20-splay.js
taskset -c 1 node --single-threaded-gc --require $R/tools/threadcpu.js modules/jit/prof/bench/fixed/x20-splay.js
valgrind --tool=callgrind --dump-instr=yes --callgrind-out-file=cg.splay $SH --jit-opt=20 --jit-threshold=20 --jit-dump \
  modules/jit/prof/bench/fixed/x20-splay.js 2> err.splay > /dev/null
python3 $E/tools/breakdown.py err.splay cg.splay --json $R/splay-breakdown-opt.json
```

Cachegrind, per benchmark and engine (run from `modules/jit/prof/bench/fixed`, three at a time on
cores 0, 2 and 3; counts, not times):

```sh
valgrind --tool=cachegrind --cache-sim=yes --I1=32768,8,64 --D1=49152,12,64 --LL=2097152,16,64 \
  --cachegrind-out-file=cg.<engine>.<bench> <engine command> x20-<bench>.js
python3 $R/tools/cgsum.py <dir of cg.*> $R/rusage.json $R/cachegrind.json
```

Maglev check: `$N24 --trace-opt x20-<bench>.js 2>&1 | grep 'completed compiling' | grep -c MAGLEV`.
