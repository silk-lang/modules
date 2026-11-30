# Step 0.5 decision memo

30 November 2026, 16:30 (America/Sao_Paulo), for Julia. Repository `silk-lang/modules` at `774432d`, release
JIT shell built from `ece792f`. Sources: [`rebaseline/`](rebaseline/README.md) (scoreboard, micro models,
Splay), [`spike/`](spike/README.md) (value width, allocator, reference runs), [`guards/`](guards/README.md)
(real SSA against the Richards model), and the contract audit, whose corrections are now the Errata of
[`../designs-draft/00-runtime-abi-contract.md`](../designs-draft/00-runtime-abi-contract.md).

## Outcome

- **(a) Keep 16-byte heap values** through Steps 1 to 3. No early pivot.
- **(b) Step 3 allocates from size-class free-list runs**, not a non-moving Immix bump allocator.
- **(c) Reference numbers:** `alloc.c STRAT=3` 9.03 ns and 111.4 instructions per iteration (3.43 ns,
  47.9 with escape analysis); `kernels.c ELEM=1 KINDCHK=1` `am3` 38.4 instructions per inner iteration.
- **Guard check: Step 1 as designed fails its own gate.** On today's SSA the register backend alone
  predicts 876M optimized instructions on Richards (964M with 10% spills), in the stop zone. Step 1
  has to include six front-end and selection items (F1 to F6 below) to reach 638M; `am3` needs four
  more analyses to reach its line.
- **Where we stand:** steady state is 6.40x the Maglev-active V8 (node 24) and 6.98x node 22 by
  geometric mean; cold whole-process CPU is 3.41x and 3.60x.
- **Contract frozen** with 14 errata of fact. Six proposed errata would change decisions; they wait for you (last section).
- **d8 is missing.** The canary downloaded, but this session was not allowed to execute it. node 24.22.3
  (V8 13.6) stands in as the plan's "current Node with verified active Maglev": `--trace-opt` shows
  Maglev compiling the hot functions of all eight benchmarks. node 22 cannot run Maglev at all.

## Contradictions between the results, and how they were resolved

- **V8 `fib`: 3.17 ns per call, not 5.06.** I reran the pre-fix `calls.js` (from `de946cf`) on core 1:
  2.84 ns at the old divisor, which is 3.17 ns at 635,621. The fixed harness gives 3.16 to 3.23. The old
  harness (one warm-up call, best of 5) has a slow mode: in 22 more processes on core 1, 19 read 2.75 to
  2.91 ns and 3 read 3.97 to 5.35 ns. So the 4.53 ns of 30 November most likely came from that slow mode;
  the fixed harness (best of 15) did not show it in 26 processes (2.95 to 3.48 ns). Either way the plan's
  rescaled 5.06 is stale. The Step 4 gates below use the new figure.
- **Splay 3.53G instructions per second** (plan) against 5.42G: the plan's figure was the pre-port shell's
  whole-process 2.19G over 620 ms. SilkJS's beyond-L2 miss rate on Splay (4.65 per thousand
  instructions) equals V8's (4.87, 4.35), so the plan's "memory/cache stall bound" reading does not hold.
  The steady-state gap is the mutator.
- **SilkJS Splay steady state** 131 ms (re-baseline runner) against 141 ms (spike's sized runner at
  N = 8,000): different runners and sessions; both put SilkJS at 5.0x node 22.
- **Richards optimized code** is 1,511M on the port against the branch's 1,445M (+4.6%). The gate is
  absolute (650M) and stays.
- **The spike's model error band** reads "0.4 to 1.2" in its summary and 0.33 to 1.47 in its calibration
  table; this memo uses the table.

## (a) and (b): value width and allocator

Target-code models of Splay and Boyer at Octane's sizes (spike section 3; only the ratios between rows are
decision-grade, to about 10%):

| Model variant | Splay steady ms | Boyer 40 runs ms | Splay instructions | Note |
| --- | ---: | ---: | ---: | --- |
| 16-byte values, SilkJS cells, counts, free-list runs | 50.0 | 630 | 297M | today's design |
| 8-byte values, same cells | 48.2 | 624 | 324M | width buys 4% and 1%; noise (see below) |
| 16-byte values, slim cells | 34.5 | 508 | 271M | cell layout buys 31% and 19% |
| 16-byte, SilkJS cells, counts, Immix bump | 73.9 | 657 | 540M | +82% instructions, no fewer misses |
| 16-byte, SilkJS cells, tracing Immix | 60.1 | 617 | 359M | 55 ms pauses; Boyer 2x at 48 kept |

The pivot to 8-byte values would touch 14,381 uses of `ValueBits` in 439 engine files and the contract's
16-byte cells for less than 5%. The lever is cell size (48-byte header, fixed 8-slot inline tail, separate
element blocks: a `[0..9]` literal costs 256 bytes against V8's 32), and no step owns it. The real engines
agree that footprint is not today's bottleneck: SilkJS's Splay run phase grows 16% from 1,000 to 32,000
entries while node 22's triples. SplayRMS is 0.96 ms for SilkJS against 2.77 and 3.26 ms for V8.

Checks from the verification session (11 interleaved rounds on core 1, medians; cachegrind counts match
the table exactly):
- The width gain is noise. Verification read 8-byte values 5% *slower* on Splay (51.5 against
  49.0 ms) and 2% slower on Boyer (648 against 634), with equal fastest runs (47.1 against 47.0 ms). With
  slim cells the width is worth 11% on Boyer (464 against 520 ms; spike 454 against 508) and nothing on
  Splay (33.6 against 34.0). That is a reason to measure it again with the cell layout, not to pivot now.
- The RC Immix model updates line counts on every allocation and every free: 108M of its 243M extra
  instructions on Splay (callgrind by source line). An RC Immix that counts lines only for cells that
  survive to a drain would still run about 45% more instructions than runs with no fewer misses, so (b)
  stands under the reading most favourable to Immix.

## (c) Calibrated reference numbers

15 interleaved processes on core 1; instructions from callgrind of the kernel function.

| Reference | ns, fastest / median | Instructions per iteration | Gate it sets |
| --- | ---: | ---: | --- |
| `alloc.c STRAT=3 EA=0` | 8.93 / 9.03 | 111.4 | Step 3: <= 11.3 ns, <= 139 |
| `alloc.c STRAT=3 EA=1` | 3.39 / 3.43 | 47.9 | Step 3: <= 5.1 ns, <= 72 |
| `kernels.c ELEM=1 KINDCHK=1`, `am3` | 2.53 / 2.55 | 38.4 | Step 1: <= 48.0 |

`KINDCHK=1` costs `am3` nothing because clang folds the old-tag test into the tag test of the read of
`w[j]` just before it; a JIT that does not fold it pays 42.4 instructions and 2.89 ns, still under the
line. Against V8 the Step 3 gate without escape analysis is 0.94x V8's escape-analysed 12.0 ns, by design
of the plan (gates relative to the models).

## Guard elimination: verdict and Step 1 scope

The plan's risk is real. Of the 221 instructions per Richards schedule-loop iteration between today's
code (353) and model A (132), the register backend and uncounted frames remove 148.5. The guards left
over are not shape or tag tests on data (`ssa_shapes` already reaches the model's set); they come from
method reads and globals read as variables.

| Richards, optimized code | Per iteration | Over the run |
| --- | ---: | ---: |
| Today | 353.4 | 1,511M |
| Step 1 backend, uncounted frames (1b) | 204.8 | 876M (841M to 912M; 964M with 10% spills) |
| + F1 to F5 | 157.8 | 675M (648M to 701M; 742M with spills) |
| + F1 to F6 | 149.2 | 638M (612M to 665M; 702M with spills) |
| Gate / stop | 152.0 / 187.0 | 650M / 800M |

So Step 1 must include, beyond its backend:

- **F1** constant globals under a binding dependency (saves 15.5 per iteration);
- **F4** site shapes for probed method reads in inlined bodies (12.7; same family as G2);
- **F2** prototype watches as code dependencies (8.5);
- **F3** exotic flag implied by the shape (6.7);
- **F5** callee tests folded after a known read (3.7);
- **F6** tag test fused into the read, in `x64_opt` selection (8.6).

Even with all six the pass needs almost no spill code in the hot loop; the central expectation is 640M
to 740M, the gray zone. For `am3` (290 instructions today) the backend gives 118 to 136, Step 1's own
narrowing, edge unboxing, `check.array` hoisting and immediate shifts about 86, and the 48 line further
needs range and truncation analysis for the multiplies, load CSE, bounds hoisting over counted loops,
elements-pointer hoisting and folding the store's old-tag test. DeltaBlue is not Step 1's: `Plan.execute`
runs 749 instructions per iteration against V8's 20 to 21, decided by a call the recompile left general
and by G2; Step 1 with F1 to F6 brings it to about 419.

## The gates as absolute numbers

Steady state is the median of the last 10 of 20 chunks, times 20, 15 interleaved runs on core 1. The plan
binds steady-state gates to the Maglev-active V8 (node 24 until d8 runs); node 22 is reported beside it.

| Gate | vs node 24 | vs node 22 | SilkJS today |
| --- | ---: | ---: | ---: |
| Step 1: Richards optimized instructions <= 650M (stop > 800M) | 650M | 650M | 1,511M |
| Step 1: Richards steady <= 1.85x (stop > 2.25x), ms | 64.9 (79.0) | 65.9 (80.1) | 136.5 |
| Step 1: `am3` instructions per inner iteration | <= 48.0 | <= 48.0 | 290.4 |
| Step 2: Richards steady <= 1.40x, ms (<= 1.15x with coalescing) | 49.1 (40.4) | 49.8 (40.9) | 136.5 |
| Step 3: allocation kernel, ns (instructions), no EA / EA | 11.3 (139) / 5.1 (72) | same | 266.5 |
| Step 4: `fib` / `tree-sum` <= 1.15x, ns per call | 3.73 / 9.49 | 3.65 / 9.44 | 9.15 / 30.12 |
| Step 4: Crypto / RayTrace / NavierStokes steady <= 1.15x, ms | 274 / 228 / 170 | 273 / 242 / 170 | 1,843 / 2,325 / 1,158 |
| Step 4: DeltaBlue steady <= 1.25x, ms | 72.1 | 45.6 | 580.3 |
| Step 4 pivot: Splay / EarleyBoyer steady above 1.35x, ms | 43.1 / 368 | 35.6 / 330 | 131.4 / 2,052 |
| Step 5: RegExp cold whole-process CPU 1.00 to 1.15x, ms | 705 to 811 | 715 to 822 | 1,733 |

Step 2's NavierStokes OSR gate (>= 3x over baseline in the entered loops) and the Step 6 gates stay
relative; baseline's NavierStokes steady state is 1,122 ms today. Step 4's gray zone is 0.10x above each
pass. The plan's 605 to 760 ms RegExp band and 5.82 ns `fib` line are superseded by the rows above.

The V8 columns move between sessions. A second 15-run session on core 1 read V8 medians of Richards
35.5 / 36.1 ms (node 22 / node 24), DeltaBlue 32.5 / 52.3, Splay 29.2 / 31.6 and NavierStokes 148.2 /
149.9, so the DeltaBlue gates read 40.6 / 65.4 ms there and the Splay pivot 39.4 / 42.7 ms (node 22
DeltaBlue and node 24 Richards and Splay spread widely over runs). The absolute rows are good to about 10%;
a gate report measures V8 in the same session, as the plan's relative gates already require.

Every gate report publishes the plan's three tables: steady state against node 24 (and d8 once it can
run) and node 22; cold whole-process CPU from `engines.py`, 15 fail-fast rounds (today: geometric mean
3.41x node 24, 3.60x node 22; per benchmark in `rebaseline/README.md` section 2); and warm or cached
whole-process CPU. The third table is empty at Step 0.5 because SilkJS has no cache; it starts with
Step 6 Part A, next to node's `NODE_COMPILE_CACHE`. One more fact for the reports: the interpreter
already beats the optimizer in steady state on RayTrace, EarleyBoyer, RegExp and Splay.

## What would make us revisit

- **(a)** Step 4 measures Splay or EarleyBoyer above 1.35x V8 *and* a callgrind split puts more than
  half of the remaining gap in beyond-L2 misses on value-carrying cells; or Silk gains a NaN-boxed layout
  for tagged unions. The models already predict 1.78x (Splay) and 1.85x (Boyer) with today's cells, so
  the trigger will likely fire; on these numbers the answer then is the cell layout (1.23x, 1.33 to
  1.49x), not the value width, and for Boyer the counts and the free cascade.
- **(b)** Step 3 measures refill or fragmentation in runs above 10% of the allocation kernel, or the
  engine adopts tracing for young objects (then an Immix nursery with sticky mark bits, still
  non-moving).
- **(c)** `alloc.c`, `kernels.c` or the clang version change; then rerun `spike/tools/refruns.py`.
- **Guards:** Step 1 increment 5b with F1 to F6 above 740M starts the gray-zone diagnosis (spills
  first); if F1 to F5 save under 35 of their predicted 47 per iteration, revisit the model.
- **Gates:** d8 runs, or the node versions change: rerun `rebaseline/tools/steady.py` and restate.

## For Julia

Decisions the audit or the results raise that I did not take:

1. **Interpreter budget reference commit:** `ece792f` (the port) or `de946cf` (pre-merge; Richards is
   already +0.52% against it). The contract now names the method only.
2. **Step 1 scope:** take F1 to F6 and the four `am3` analyses into Step 1 and re-size it (4 to 6 weeks
   did not include them), or restate the `am3` gate against what Step 1 builds (about 86, 2.2x the
   reference).
3. **OSR rules and the scope-cell audit:** the plan moved OSR and own scopes to Step 2, but the contract
   (6.1, 2.1) and the plan's Step 4 row still put `HOW_STEP` retain-before-drop, the `HOW_DECLINED` cap
   and the scope audit in Step 4, and step 4's OSR rests on its native-frame states. They must land with
   OSR; Step 2 then needs the parts of step 4 sections 3.1 to 3.4 an OSR frame uses.
4. **Exit order (2.2.3):** add a step after (a) for a native frame's identity fill (step 4 4.1) and widen
   (d) to every overwritten cell of an OSR frame.
5. **`FRAME_UNLINK_ON_LEAVE` encoding:** the audit proposes bit 0x20 of `state`, masked off by `bare`,
   the construct-entry compares and `osr_entry`. Related: stack-map offsets rbp-relative (integration
   note D2) or relative to the safepoint block (step 1 3.5).
6. **Test script ranges:** step 4 already uses `t80` to `t95`. Either step 4 takes `t80` to `t99` and
   step 5 keeps `jit/tests/regexp/`, or step 4 fits ten scripts. Step 6 moves to `t100` and up either way.
7. **Which V8 binds where they disagree:** DeltaBlue's node 24 steady state (57.7 ms, still partly in
   Maglev code in the last chunks) gives a 72.1 ms gate, node 22's 45.6. I would gate on the lower
   V8 time.
8. **Owners for work no gate covers:** G2 (the `polyFields` miss path, DeltaBlue 561 to 787 ms in the
   port), a guard against the other six benchmarks getting slower in Step 1 (G3), `embed-smoke` (G8),
   and the cell layout as its own measured step.
9. **d8:** allow executing the downloaded canary to add the d8 column.
