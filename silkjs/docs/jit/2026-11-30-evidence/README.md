# Evidence for the plan of 30 November 2026

Everything the plan in [`../plan-2026-11-30.md`](../plan-2026-11-30.md) rests on, with the sources to
rerun it.

These numbers are the record of 30 November on `lib-silkjs` `d74b8e9`. The Step 0.5 re-baseline on the
ported shell, the spikes and the decisions taken on them are in [`../step05/`](../step05/memo.md). Measured on 30 November 2026 (America/Sao_Paulo) on a 4-core Intel Xeon at 2.1 GHz, 15 GB,
Linux 6.18, node v22.23.5, a release build of the JIT shell from `silk-lang/lib-silkjs` at
`d74b8e9` (branch `claude/project-thread-4okpcj`), Silk 0.1.0-dev.88, clang 22.1.8. Every run is
pinned to one core (`taskset -c 1`) and timed as user plus system CPU of the whole process, as
`five_engines.py` does. The host was noisy: single runs moved up to 50% while the models ran, so
model timings are the fastest and the median of 15 interleaved runs, and instruction counts
(cachegrind) back every claim that rests on a small difference.

## 1. The scoreboard today

Fixed work x20, CPU ms, median of 3 interleaved rounds (`results/eight-engines.json`, `tools/engines.py`).

| Benchmark | Interpreter | Baseline | Optimizer | V8 | Optimizer / V8 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Richards | 940 | 696 | 161 | 88 | 1.8x |
| DeltaBlue | 1,579 | 1,520 | 561 | 165 | 3.4x |
| Crypto | 4,839 | 2,345 | 1,865 | 349 | 5.3x |
| RayTrace | 2,537 | 3,006 | 2,450 | 342 | 7.2x |
| EarleyBoyer | 2,078 | 2,576 | 2,146 | 490 | 4.4x |
| RegExp | 1,970 | 1,586 | 1,590 | 645 | 2.5x |
| Splay | 704 | 763 | 620 | 350 | 1.8x |
| NavierStokes | 1,653 | 1,265 | 1,310 | 252 | 5.2x |

Process start-up, an empty script, median of 15: SilkJS 4 ms, node 26 ms.

Node 22 ships Maglev off, so V8 here is Ignition, Sparkplug and TurboFan.

## 2. Where our instructions go

Callgrind over the optimizer configuration (`--jit-opt=20 --jit-threshold=20 --jit-dump`), split by
`tools/breakdown.py` into JIT code regions and engine functions grouped by name. Full outputs:
`results/breakdown-*.txt`. Percent of all instructions of the run.

| Benchmark | Total | Optimized code | Baseline code | Calls, frames, construct | Counts and freeing | Compiler | Other |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Richards | 1.74G | 83% | 0.5% | 0.4% | 0.3% | 11% | |
| DeltaBlue | 4.24G | 58% | 3% | 5% | 8% | 12% | allocation 3% |
| Crypto | 25.2G | 72% | 18% | 0.6% | 0% | 6% | |
| RayTrace | 22.2G | 23% | 4% | 25% | 11% | 6% | `planned` (construct) 18% |
| EarleyBoyer | 19.3G | 29% | 8% | 34% | 11% | 10% | `baselineConstruct` 19% |
| RegExp | 14.5G | 0.1% | 20% | 14% | 6% | 3% | regexp 46% |
| Splay | 2.19G | 7% | 13% | 21% | 22% | 9% | allocation 7% |
| NavierStokes | 14.0G | 0% | 97% | 0% | 0% | 2% | |

Inside optimized code, by machine instruction. Count updates are the `add` and `sub` of a count
alone; the heap test and the branch around each are in the compare and branch columns.

| | Frame and spill moves | Compares and branches | Heap moves | Register moves | Count updates | Arithmetic |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Richards | 27% | 37% | 21% | 9% | 4% | 2% |
| DeltaBlue | 30% | 38% | 18% | 6% | 4% | 2% |
| Crypto | 40% | 27% | 7% | 14% | 0.4% | 12% |
| RayTrace | 35% | 34% | 17% | 8% | 3% | 2% |

DeltaBlue's hottest loop, `Plan.execute` with its constraints inlined, runs 221 of our instructions
per iteration (803M over 3.64M iterations). V8's TurboFan code for the same loop, read with
`node --print-opt-code`, is 21 instructions per iteration with the two constraint kinds inlined.
One `get.elem` of ours is 22 instructions: tag, class and fast flag, bounds, a 16-byte copy to a
stack slot and a count update. A branch that passes six block arguments is 24 moves through memory.

NavierStokes: the optimizer compiled 3 functions and refused 8, and there is no on-stack replacement
into optimized code, so 97% of its instructions stay in baseline code.

## 3. V8's steady state and warm-up

`tools/make_warm.py` splits each fixed-work loop into 20 timed chunks. In-script ms (node's 26 ms
start-up is outside), three runs each, typical values:

| Benchmark | V8 total | V8 steady state (median chunk x 20) | V8 warm-up excess |
| --- | ---: | ---: | ---: |
| Richards | 56 to 64 | 34 to 38 | 21 to 25 |
| DeltaBlue | 119 to 129 | 31 to 36 | 87 to 93 |
| Crypto (two suites) | 290 to 450 | 235 to 445 | noisy |
| RayTrace | 300 to 314 | 194 to 214 | 100 to 111 |
| EarleyBoyer (two suites) | 390 to 510 | 340 to 420 | mostly Earley |
| RegExp | 584 to 623 | 487 to 531 | 77 to 97 |
| Splay | 172 to 207 | collector-bound | |
| NavierStokes | 197 to 239 | 147 to 178 | 50 to 64 |

Our optimizer's steady state, same harness (ms resolution): Richards 120 to 140, DeltaBlue 460 to
640, RayTrace 2,400 to 3,600. Steady state for steady state, we are 3.5x (Richards) to 15x
(DeltaBlue, RayTrace) behind.

V8's young-generation collector (`--trace-gc`, pauses summed): Splay 189 ms, EarleyBoyer 68,
RayTrace 39, DeltaBlue 29, RegExp 19, the rest under 3.

## 4. V8 ablations

CPU ms, median of 3 (`results/v8-ablations.json`). A noisy round: Crypto's own V8 column moved
from 349 to 471 between runs.

| Benchmark | V8 | No inlining | No escape analysis | No inline allocation | Regexp interpreted |
| --- | ---: | ---: | ---: | ---: | ---: |
| Richards | 92 | 136 | 92 | 99 | 95 |
| DeltaBlue | 157 | 246 | 160 | 304 | 182 |
| RayTrace | 334 | 958 | 469 | 3,284 | 415 |
| EarleyBoyer | 455 | 477 | 431 | 1,588 | 457 |
| RegExp | 707 | 760 | 722 | 1,689 | 1,450 |
| Splay | 418 | 301 | 395 | 632 | 336 |
| NavierStokes | 230 | 290 | 250 | 384 | 238 |

Without inline allocation V8's RayTrace takes 3,284 ms; ours takes 2,450. Without its regexp
compiler V8's RegExp takes 1,450 ms; ours takes 1,590.

## 5. Target code, hand-compiled (`model/`)

Each model is the benchmark's code compiled the way a target optimizer would compile it: every
property access guarded on the object's shape (once per object per inlined body), every value of
unknown type tested, polymorphic calls as a guarded chain over the receiver's shape with each
target inlined, deopt paths present and never taken. `clang -O2 -fno-strict-aliasing`, so the C
compiler may not assume a slot store leaves a shape alone. Each runs against V8 on the same work.

### Richards (`model/richards.c`), 400 runs, steady state

| Variant | Instructions | ms, fastest / median of 15 |
| --- | ---: | ---: |
| Our optimizer today (optimized code only, from callgrind) | 1,445M | 120 to 140 |
| A: target code on today's layout (16-byte values, slots out of line, shape version check, counts on heap stores) | 574M | 61.6 / 64.3 |
| A without counts on heap stores | 472M | 49.5 / 51.5 |
| A with slots inside the object | 530M | 45.1 / 52.4 |
| A with inline slots, shape pointer check, no store counts (16-byte values kept) | 423M | 36.0 / 43.4 |
| B: 8-byte boxed values, inline slots, shape pointer check, a generational barrier | 397M | 34.3 / 41.2 |
| V8 steady state | | 35.3 / 42.2 |

### Numeric kernels (`model/kernels.c`, `model/kernels.js`), ns per inner iteration

| | Crypto `am3` | NavierStokes `lin_solve` |
| --- | ---: | ---: |
| V8 | 3.21 | 5.99 |
| Our optimizer today | 18.70 | 27.08 |
| Target code, today's 16-byte elements | 2.59 | 5.57 |
| Target code, 8-byte boxed elements | 2.50 | 5.83 |
| Target code, raw int32 and double elements | 2.35 | 5.58 |

### Allocation (`model/alloc.c`, `model/alloc.js`): two vector temporaries per iteration, one in eight kept

| | ns per iteration |
| --- | ---: |
| V8 | 11.8 |
| V8 without escape analysis | 22.2 |
| V8 without inline allocation | 337.5 |
| Our optimizer today | 274.0 |
| Our interpreter today | 231.5 |
| Target, reference counts, inline allocation from a size-class free list, locals uncounted | 7.6 to 9.1 |
| Target, tracing: bump allocation, copying nursery | 6.8 to 7.1 |
| Target, reference counts, with escape analysis | 3.3 |
| Target, tracing, with escape analysis | 3.3 to 3.5 |

The tracing model's nursery has one root set (the kept array), so it understates a real minor
collection; the counting model frees each dead temporary at its last use, which is what a real
deferred count does for a temporary that never reaches the heap.

### Calls (`model/calls.js`), ns per call

| | `fib` | method call on a tree |
| --- | ---: | ---: |
| V8 | 4.53 | 11.76 |
| V8 without inlining | 2.89 | 12.10 |
| Our optimizer | 8.44 | 33.57 |
| Our interpreter | 35.18 | 61.04 |

## Rerunning

From a `lib-silkjs` checkout with a release JIT shell at `$SHELL_BIN`:

```sh
FIXED=modules/jit/prof/bench/fixed python3 tools/engines.py --rounds 3 --cpu 1 --out eight.json \
  interp="$SHELL_BIN" baseline="$SHELL_BIN --jit-baseline" opt="$SHELL_BIN --jit-opt=20 --jit-threshold=20" v8=node
```

```sh
valgrind --tool=callgrind --dump-instr=yes --callgrind-out-file=cg.out "$SHELL_BIN" --jit-opt=20 --jit-threshold=20 --jit-dump x20-deltablue.js 2> cg.err > /dev/null
```

```sh
python3 tools/breakdown.py cg.err cg.out
```

```sh
clang -O2 -fno-strict-aliasing -march=x86-64-v2 -DLAYOUT=2 -o r_B model/richards.c && taskset -c 1 ./r_B 400
```

`breakdown.py` and `hot.py` need `pip install capstone`. Model variants: `richards.c` takes
`-DLAYOUT=1|2 -DINLINE=1 -DSHAPEPTR=1 -DNORC=1`, `kernels.c` takes `-DELEM=1|2|3`, `alloc.c` takes
`-DSTRAT=1|2 -DEA=0|1`.
