# Step 0.5 spike: heap value width, the Step 3 allocator, and the reference numbers

Measured 30 November 2026, 15:20 to 16:20 (America/Sao_Paulo), for the Step 0.5 row of
[`../../plan-2026-11-30.md`](../../plan-2026-11-30.md) (section 6) and the risk it names in section 7:
"Splay / EarleyBoyer dominated by 16-byte cache footprint or RC freeing". Same host and engines as
[`../rebaseline/README.md`](../rebaseline/README.md): 4-core Xeon at 2.1 GHz (2 MiB L2 per core,
260 MiB shared L3, no PMU), the release JIT shell built from `ece792f` (sha256 `083afd90...`),
node 22.23.5 (V8 12.4, Maglev off) and node 24.22.3 (V8 13.6, Maglev on). d8 was not run (see the
re-baseline). Every timed run is pinned to core 1, cells interleaved, order rotated each round,
15 rounds; figures are median (fastest). Instruction and miss counts are single cachegrind runs
with the re-baseline's cache model (D1 48 KiB 12-way, LL = one core's 2 MiB L2), so "LL misses"
are data misses beyond L2.

## Decisions

**(a) Keep 16-byte heap values for Steps 1 to 3. Do not pivot.** In the models, halving the value
width changes the Splay steady state by 4%, Boyer by 1%, and costs 9% more instructions (boxing).
What moves both benchmarks is the size of a cell: SilkJS's 48-byte object header, its 8-slot inline
tail on constructor objects and its separate element blocks. Slimming the cell (16-byte header, exact
slots, inline elements) at 16-byte values takes 31% off the Splay steady state and 19 to 22% off
Boyer. The pivot itself would touch 14,381 uses of `ValueBits` in 439 engine files and the
contract's 16-byte stack cells, argument cells and `MAP_VALUE` entries; it would buy less than the
cell layout, which keeps the value width.

**(b) Step 3 allocates from size-class free-list runs.** Against runs, the non-moving Immix
line/block allocator under reference counts (RC Immix) costs 73 to 82% more instructions on Splay
and is 40% slower in its run phase, with a footprint up to 80% larger on Boyer at 48 kept results,
and it does not reduce beyond-L2 misses (5.90M against 5.56M on Splay). Immix with a tracing
collector instead of counts gives Splay pauses of 55 ms at Octane's size and 218 ms at 32,000 nodes
(RMS pause 3.0 to 6.2 ms against 0.24 to 0.31 for counts), makes Setup 1.7 to 2.5x slower, and
doubles Boyer's time once 48 results are kept. It wins only on Boyer at Octane's heap size (617
against 630 ms with SilkJS cells, 344 against 454 with slim 8-byte cells).

**(c) Reference numbers** (section 5): `alloc.c` `STRAT=3` 8.93 (fastest) / 9.03 (median) ns and
111.4 instructions per iteration without escape analysis, 3.39 / 3.43 ns and 47.9 with it;
`kernels.c` `ELEM=1 KINDCHK=1` `am3` 2.53 / 2.55 ns and 38.4 instructions per inner iteration. So
the Step 3 gate reads at most 11.3 ns and 139 instructions per iteration without escape analysis,
5.1 ns and 72 with it, and the Step 1 gate at most 48.0 `am3` instructions per inner iteration.
clang folds `KINDCHK=1`'s old-tag test into the tag test of the read of `w[j]` just before it, so
`KINDCHK=1` costs `am3` nothing; a JIT that cannot fold it pays 42.4 instructions and 2.89 ns.

**What the plan should expect.** With SilkJS's cells and counts, the target-code models put Splay's
steady state at 1.78x V8 and Boyer at 1.85x at Octane's sizes, so the Step 4 pivot trigger (1.35x)
would fire on both. With slim cells Splay drops to 1.23x and Boyer to 1.49x at 16-byte values
(1.33x at 8). Boyer's remaining gap is counting and freeing, not footprint. Read
these as ranges: section 4 puts the model's error against V8 at a factor of 0.4 to 1.2 for Splay
and about 1.0 for Boyer.

## 1. The real engines as the heap grows

The x20 Splay runner with `kSplayTreeSize` = 1,000, 8,000 (Octane) and 32,000
(`tools/make_splay_sized.py`), and the x20 EarleyBoyer runner reduced to Boyer with the rewritten
term of the last K runs kept alive (`tools/make_boyer_sized.py`; K = 0 is Octane). Full tables in
appendix A.1 and A.2.

| | SilkJS opt | SilkJS interp | node22 | node24 |
| --- | ---: | ---: | ---: | ---: |
| Splay bytes per tree entry (RSS slope 2,000 to 8,000 / heapUsed slope) | 16,900 | | 5,718 | |
| Splay 80 runs, N = 1,000 / 8,000 / 32,000 (ms) | 139 / 147 / 161 | 90 / 106 / 117 | 138 / 140 / 413 | 101 / 112 / 115 |
| Splay steady state, same sizes (ms) | 101 / 141 / 152 | 88 / 103 / 116 | 31 / 28 / 416 | 24 / 28 / 41 |
| Splay Setup, same sizes (ms) | 29 / 162 / 1,005 | 19 / 158 / 977 | 19 / 139 / 582 | 18 / 137 / 585 |
| Splay system CPU at 32,000 (ms), peak RSS (MB) | 329, 659 | 231, 545 | 139, 286 | 159, 303 |
| Boyer 40 runs, keep 0 / 8 / 48 (ms) | 1,981 / 2,488 / 2,481 | 1,918 / 1,968 / 2,084 | 341 / 521 / 538 | 358 / 567 / 571 |

- SilkJS's Splay run phase barely notices the heap: 32 times more entries cost the optimizer 16%
  and the interpreter 30%. node 22's run phase triples at 32,000 entries (its steady state goes
  from 28 to 416 ms, collections landing in every chunk); node 24 holds.
- Where the footprint shows is Setup: at 32,000 entries SilkJS takes 1,005 ms against V8's 582,
  and 329 ms of it is system time for first-touch page faults on a 659 MB heap (V8: 286 MB).
  SilkJS's per-entry footprint is 3.0x V8's: objects 5.6 KB against 2.6, arrays 8.4 KB against 1.0
  (V8 shares the literal's elements copy-on-write; SilkJS gives each `[0..9]` 256 bytes), strings
  0.1 to 3.3 KB against 2.1 (measured by removing arrays, strings or both from the payload; SilkJS's
  string figure depends on whether the arrays are there).
- Boyer: keeping 48 results (about 85 MB in V8, 290 MB in SilkJS) slows the interpreter 9% and
  V8 by 58 to 60%. The optimizer's 25% at keep 8 is not footprint (the interpreter moves 3%); the
  likely cause, not investigated, is that the extra call in the hot path changes what it compiles.
- Beyond-L2 misses (cachegrind): SilkJS opt Splay 3.84M / 8.25M / 38.2M at the three sizes,
  node 22 4.03M / 8.71M / 28.3M; Boyer keep 0 / 48: SilkJS 29.9M / 50.6M, node 22 8.9M / 17.2M.

So today SilkJS's 16-byte, counted heap is not what makes Splay or Boyer slow: the run phases are
flat in heap size and the gap to V8 is the mutator (re-baseline: 22% VM calls and frames, 15%
baseline code, `arrayAt` 8% of Splay). The models below ask the question the plan asks: once
Steps 1 to 4 have removed the mutator gap, does the layout or the reclamation decide?

## 2. The models

`mm.h` is a runtime shared by two models, compiled the way the target JIT would emit inline code
(registers, guarded field access, tag tests on loaded values, inline allocation and inline counts):

- **`splay.c`** is Octane Splay itself: the same keys (base.js's seeded `Math.random`, checked
  against node), the same operation mix (Setup inserts N nodes; 80 runs of 80 insert,
  `findGreatestLessThan`, remove; TearDown exports the keys and drops the tree), the dummy node of
  every `splay_`, the payload of every insert (31 inner `{left, right}` objects, 32 leaves
  `{array, string}`, each a 10-element int array and a 46-character string built from `String(key)`),
  parent allocated before children as the literal bytecode does, node fields `left`/`right` added
  in either order so their slot comes from the shape, as a polymorphic inline cache does.
- **`eb.c`** reproduces what nboyer does to the heap, measured on node 22: 256,160 two-field pairs
  per run (node: 256,604), 40 runs, list terms headed by 64 shared long-lived symbols, a 4-pair
  unification alist per step that dies at once, half the candidate terms accepted into the run's
  result (which shares subterms with earlier accepted terms, is walked by a tautology pass, and
  dies whole at the end of the run: the cascade), peak live set about 100,000 pairs. It does not
  rewrite real lemmas and does not model Earley (8,703 pairs and 106 vectors per run against
  Boyer's 256,604 pairs). KEEP > 1 keeps earlier results alive in a ring to grow the heap
  without changing the work per run.

Variants (compile-time):

| Macro | Values |
| --- | --- |
| `VW` | 16: `{tag, payload}` (SilkJS); 8: NaN-boxed (ints tagged high, doubles offset by 2^49, pointers bare) |
| `HDR` | 0: SilkJS cells: 8-byte `HeapHeader` + 40-byte `ObjectData` (flags, weak count, shape, `ThinList`, payload tag), shape counted and census bumped per object, 8-slot inline tail for constructor objects (`planInline`), arrays with a separate element block; 1: slim cells: 16-byte header (count/kind word, shape), exact slot counts, elements inline after a 24-byte array header |
| `MM` | 1: counts + size-class free-list runs over 16 KiB single-class arenas (LIFO reuse; Step 3's design); 2: tracing, non-moving Immix (32 KiB blocks, 128-byte lines, bump into free lines, overflow block for medium cells, full mark at a safepoint once allocation since the last mark exceeds the live bytes it found (growth factor 2, floor 8 MiB), exact line marks, sweep by line scan, no counts, no barrier); 3: counts + Immix bump allocation (RC Immix: per-line live counts, a freed cell decrements its lines, blocks with a free line are queued for reuse) |
| `DRC` | 0: every local assignment of a reference counts (frames today); 1: deferred: locals uncounted, a heap decrement to zero queues the cell on a zero-count table drained at the next safepoint, a fresh cell that never escaped is freed inline at its last use (`rc == 0 && mark == 0`, Step 3 rule F2) |

Bytes per Splay entry (model, live after Setup / N): 15,453 for 16-byte SilkJS cells (the real
engine's RSS slope is 16,900, the rest being allocator metadata and the real `Node`'s 216 bytes),
11,823 at 8-byte values with SilkJS cells, 11,298 for 16-byte slim cells, 7,445 for 8-byte slim
cells (V8, with 4-byte compressed pointers and copy-on-write elements: 5,718). Pairs: 80 bytes with
SilkJS cells at 16-byte values (the real `sc_Pair` measures 86 with metadata), 64 at 8, 48 slim at
16 bytes, 32 slim at 8. Every run checks its result: the tree is sorted and has N keys,
and every counted variant ends with every cell freed.

## 3. Model results

Selected rows (the full tables, with Setup, TearDown and the counted locals variants, are in
appendix A.3 and A.4). ms, median (fastest) of 15.

### Splay, Octane's size (N = 8,000)

| Variant | 80 runs | steady | Setup | collector (max pause) | RMS pause | footprint MB | Ir | LL misses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 16 B, SilkJS cells, RC runs, deferred | 52.3 (47.7) | 50.0 (46.4) | 70.5 | 0 | 0.31 | 118 | 297M | 5.56M |
| 8 B, SilkJS cells, RC runs, deferred | 49.9 (47.7) | 48.2 (46.6) | 52.4 | 0 | 0.28 | 90 | 324M | 4.19M |
| 16 B, slim cells, RC runs, deferred | 35.1 (33.4) | 34.5 (32.8) | 48.7 | 0 | 0.21 | 86 | 271M | 4.08M |
| 8 B, slim cells, RC runs, deferred | 35.5 (31.1) | 34.2 (30.9) | 34.9 | 0 | 0.20 | 57 | 294M | 2.67M |
| 16 B, SilkJS cells, RC Immix, deferred | 73.2 (70.2) | 73.9 (71.4) | 72.4 | 0 | 0.41 | 125 | 540M | 5.90M |
| 16 B, SilkJS cells, tracing Immix | 116.6 (110.6) | 60.1 (57.8) | 117.1 | 105 (55.3) | 2.99 | 218 | 359M | 7.66M |
| 8 B, slim cells, tracing Immix (nearest V8) | 70.6 (66.0) | 32.6 (30.8) | 67.2 | 70 (38.1) | 2.04 | 100 | 317M | 3.73M |
| V8 real, node 22 / node 24 | 140 / 112 | 28.0 / 28.1 | 139 / 137 | | 2.77 / 3.26 | | 1.79G / | 8.71M / |

### Splay beyond L3 (N = 32,000; 16-byte SilkJS cells: 473 MB)

| Variant | 80 runs | steady | Setup | collector (max pause) | RMS pause | footprint MB | LL misses |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 16 B, SilkJS cells, RC runs, deferred | 61.7 | 61.4 | 303 | 0 | 0.26 | 473 | 17.7M |
| 8 B, SilkJS cells, RC runs, deferred | 58.5 | 57.3 | 224 | 0 | 0.21 | 362 | 13.4M |
| 16 B, slim cells, RC runs, deferred | 42.1 | 41.3 | 212 | 0 | 0.18 | 346 | 13.1M |
| 8 B, slim cells, RC runs, deferred | 45.2 | 43.3 | 152 | 0 | 0.16 | 228 | 8.65M |
| 16 B, SilkJS cells, RC Immix, deferred | 84.7 | 85.3 | 320 | 0 | 0.31 | 487 | 18.5M |
| 16 B, SilkJS cells, tracing Immix | 67.9 | 67.3 | 743 | 440 (218) | 6.22 | 582 | 25.8M |
| 8 B, slim cells, tracing Immix | 204.7 | 37.7 | 333 | 334 (167) | 4.75 | 263 | 13.0M |

### Boyer (40 runs; keep 1 is Octane's heap, keep 48 about 370 MB at 16-byte SilkJS cells)

| Variant | keep 1 | keep 8 | keep 48 | slowest run, keep 48 | footprint MB, keep 48 | Ir, keep 1 | LL misses, keep 1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 16 B, SilkJS cells, RC runs, deferred | 630 (576) | 630 | 533 | 16.4 | 366 | 1,630M | 17.5M |
| 8 B, SilkJS cells, RC runs, deferred | 624 (554) | 689 | 528 | 15.8 | 292 | 1,770M | 9.3M |
| 16 B, slim cells, RC runs, deferred | 508 (489) | 507 | 413 | 13.0 | 219 | 1,534M | 10.8M |
| 8 B, slim cells, RC runs, deferred | 454 (432) | 458 | 378 | 11.0 | 146 | 1,648M | 5.3M |
| 16 B, SilkJS cells, RC Immix, deferred | 657 (575) | 729 | 749 | 25.3 | 661 | 2,687M | 18.9M |
| 16 B, SilkJS cells, tracing Immix | 617 (566) | 1,129 | 1,141 | 309.8 | 801 | 1,958M | 34.1M |
| 8 B, slim cells, tracing Immix (nearest V8) | 344 (327) | 764 | 729 | 206.8 | 346 | 1,419M | 10.2M |
| V8 real, node 22 / node 24 (keep 0, 8, 48) | 341 / 358 | 521 / 567 | 538 / 571 | 47.2 / 52.7 | | 2,781M / | 8.9M / |

What the models say:

- **Value width.** 16 to 8 bytes with SilkJS cells: Splay runs -5% at both sizes, Setup -26%,
  footprint -24%, beyond-L2 misses -25%, instructions +9%; Boyer -1% at keep 1 and 48 and +9% at
  keep 8, within the noise. Splay's
  run phase touches the tree path (one node per level, one cache line each whatever the width) and
  the payload it frees; neither gets denser at 8 bytes because the 48-byte header dominates small
  cells.
- **Cell layout.** SilkJS to slim cells at 16 bytes: Splay runs -33% (8,000) and -32% (32,000),
  Setup -31%, TearDown -30%; Boyer -19% (keep 1) to -22% (keep 48); instructions -9%, misses -27%
  to -38%. Most of it is footprint (misses); the rest is the header stores, the shape count and the
  census bump that a SilkJS cell pays per object.
- **Deferred against counted locals.** Within 8% either way on every cell (Splay runs 52.3 against
  55.8; Boyer 630 against 682 at keep 1, 533 against 513 at keep 48). Deferral removes 30% of
  Splay's increments and half its decrements, and the zero-count table gives part of it back. The
  value of uncounted frames is in compiled code (Step 1), not in reclamation.
- **RC Immix against runs.** More instructions everywhere (Splay +82% at 8,000, +73% at 32,000;
  Boyer +65%): every allocation and free updates one to three line counts, and hole search runs
  per refill. It does not buy locality: beyond-L2 misses are the same or higher (Splay 5.90M
  against 5.56M; Boyer 18.9M against 17.5M), because Splay and Boyer free and reallocate cells of
  the same classes at once, which is the LIFO free list's best case. Lines that keep one live cell
  stay unusable, so the footprint grows (Boyer keep 48: 661 MB against 366).
- **Tracing Immix against counts.** Cheaper per operation (no counts) but every mark walks the
  whole live heap with no generations: Splay's Setup is 1.7x (8,000) and 2.5x (32,000) slower, the
  run phase carries 55 ms (8,000) and 218 ms (32,000) pauses, and Boyer takes 1.8x the time at
  keep 8 and 2.1x at keep 48, with pauses of 56 and 294 ms. Its one win is Boyer at keep 1 (617 against 630 ms with SilkJS cells, 344 against 454 with
  slim 8-byte cells, which is V8's own figure), where most pairs die before a mark. A generational, incremental non-moving tracer (sticky mark bits,
  a write barrier) is what would make tracing competitive, and that is a larger project than
  Step 3.
- **Latency.** The free-list variants keep SplayRMS's pause at 0.16 to 0.33 ms at every size; the
  real SilkJS measures 0.96 ms and V8 2.77 to 3.26 ms.

## 4. Calibration: how far to trust the models

**Footprint** matches: model 15,450 bytes per Splay entry with SilkJS cells, the real engine
16,900 (RSS slope, so including allocator metadata), -9%.

**Misses** are under-counted against the real engine: the model with SilkJS cells and counts takes
5.56M beyond-L2 misses at 8,000 entries and 17.7M at 32,000, the real SilkJS optimizer 8.25M and
38.2M (67% and 46%); the real engine also misses in its own metadata, frames and baseline code.
The model nearest V8 (slim 8-byte cells, tracing) takes 3.73M and 13.0M against node 22's 8.71M
and 28.3M.

**Time against V8**, the model nearest V8 against node (steady state for Splay, the 40 runs for
Boyer):

| | Splay N = 1,000 | Splay N = 8,000 | Splay N = 32,000 | Boyer keep 1 | Boyer keep 8 | Boyer keep 48 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| model (8 B, slim, tracing Immix), ms | 10.5 | 32.6 | 37.7 | 344 | 764 | 729 |
| node 22 / node 24, ms | 31.4 / 24.1 | 28.0 / 28.1 | 416 / 41.4 | 341 / 358 | 521 / 567 | 538 / 571 |
| model / V8 | 0.33 to 0.44 | 1.16 | 0.91 (node 24) | 1.00 | 1.35 to 1.47 | 1.28 to 1.36 |

The Splay model is 2.3 to 3.0x faster than V8 at a small heap, 16% slower at Octane's size and 9%
faster than node 24 at 32,000 entries. V8 compacts: its copying scavenger moves surviving nodes together, and its nodes are 28
bytes with compressed pointers, so the splay path stays in cache as the tree grows; a non-moving
heap cannot do that. The Boyer model is V8's speed at Octane's heap, and slower beyond it, where
V8's generations help and the model's full marks do not. So, unlike `alloc.c` (3.1 to 3.6x faster
than V8 for the same strategy, re-measured below as 3.4x), these models are not upper bounds, and
the factor between model and V8 runs from 0.33 to 1.47 with the heap size. An absolute prediction
against V8 is good to that factor, not to the 1.35x of a gate.

**Ratios between variants** are what to trust: same code, same keys, only the layout or the
reclamation changes, measured interleaved. The spread between fastest and median is 3 to 10%,
so differences under 10% (value width on Boyer, deferral) are not decisions.

**A machine fit** over the 64 model cachegrind runs, user CPU = 0.153 ns per instruction + 20.0 ns
per beyond-L2 miss (an L3 hit at 2.1 GHz is about 40 cycles), has a median error of 21% (largest
63%, tracing Boyer). Applied to the real engines it over-predicts by 28 to 76% (their code retires
more instructions per cycle than the models'), and attributes 34 to 48% of SilkJS's Splay time and
18 to 26% of its Boyer time to beyond-L2 misses. `tools/calib.py` prints it.

**Not modelled:** Earley, DeltaBlue and RegExp; the real engine's cycle collector (Splay and Boyer
make no cycles); SilkJS's superlinear Setup at 32,000 entries beyond its page faults; a
generational or incremental tracer; copy-on-write literal elements and compressed pointers, which
are most of V8's footprint advantage after the cell header.

## 5. Reference numbers for the Step 1 and Step 3 gates

`model/alloc.c` and `model/kernels.c` from the evidence pack, unchanged, `clang -O2
-fno-strict-aliasing -march=x86-64-v2 -g`. Each process prints its best of 5 timed repetitions;
15 interleaved processes per variant (`results/refruns.json`). Instructions are the kernel
function's own (callgrind, `results/callgrind-ref.json`) over its iterations: `kernel` 10.1M
(warm-up 100,000 + 5 x 2M), `am3` 136.9M inner iterations (5 x 20,000 x 37 x 37, call overhead
included), `lin_solve` 65.5M (5 x 40 x 20 x 128 x 128).

| `alloc.c` | ns per iteration, fastest / median | instructions per iteration |
| --- | ---: | ---: |
| `STRAT=1 EA=0` (RC, 80-byte leaf) | 7.57 / 7.69 | 90.3 |
| `STRAT=1 EA=1` | 3.23 / 3.28 | 46.9 |
| `STRAT=2 EA=0` (tracing, copying nursery) | 6.51 / 6.70 | 111.5 |
| `STRAT=2 EA=1` | 2.04 / 2.06 | 23.3 |
| **`STRAT=3 EA=0`** (SilkJS 176-byte cell, RC) | **8.93 / 9.03** | **111.4** |
| **`STRAT=3 EA=1`** | **3.39 / 3.43** | **47.9** |
| V8 `alloc.js`, node 22: default / `--no-turbo-escape` | 11.74 / 12.02, 22.01 / 22.63 | |
| V8 `alloc.js`, node 24: default / `--no-turbo-escape` | 12.18 / 12.47, 16.18 / 17.55 | |

| `kernels.c` | `am3` ns, fastest / median | `am3` instr. per inner iteration | `lin_solve` ns, fastest / median | `lin_solve` instr. per iteration |
| --- | ---: | ---: | ---: | ---: |
| `ELEM=1 KINDCHK=0` | 2.53 / 2.56 | 38.38 | 5.54 / 5.58 | 27.10 |
| **`ELEM=1 KINDCHK=1`** | **2.53 / 2.55** | **38.38** | **5.55 / 5.57** | **30.10** |
| `ELEM=1 KINDCHK=1`, old tag reloaded (not folded) | 2.83 / 2.89 | 42.38 | 5.40 / 5.54 | 31.10 |
| `ELEM=2` (8-byte boxed), `KINDCHK` 0 or 1 | 2.51 / 2.53 to 2.55 | 40.49 | 5.83 / 5.87 to 5.89 | 36.11 |
| `ELEM=3` (raw elements), `KINDCHK` 0 or 1 | 2.34 / 2.36 to 2.37 | 33.35 | 5.53 / 5.57 to 5.58 | 10.07 |
| V8 `kernels.js` (re-baseline), node 22 / node 24 | 3.23 / 3.08 | | 6.07 / 6.04 | |

The reload row is `kernels.c` with the `KINDCHK` test reading the old tag through a `volatile`
load (one `sed`, below), timed in a second 15-round session (`results/refruns-kindchk.json`,
where `STRAT=3 EA=0` read 8.84 / 8.93 ns).

Notes on the numbers:

- `KINDCHK=1` is free in `am3`: the store to `w[j]` follows the read of `w[j]` in the same
  iteration, whose tag test already proves the old value is an int, and clang drops the second
  test (the two `am3` bodies are identical). In `lin_solve` the stored element was not read in that
  iteration, so the test stays: +3 instructions per iteration, no time (`lin_solve` is bound by the
  `lastX` dependency chain, which is also why raw elements cut it to 10 instructions without
  changing its time). A JIT that does not prove the old kind from the preceding guard pays
  +4 instructions and +14% time in `am3`; that is the number to hold Step 1 to if its redundancy
  elimination cannot see across the arithmetic.
- clang also specialises `am3` on its constant arguments (`n` = 37, `i` = 0) despite `noinline`, so
  the bounds test and the trip count are constants; this is per call, under 1 instruction per
  inner iteration.
- Calibration against V8 for the one shared strategy: V8 without escape analysis is 3.4x (node 22)
  and 2.6x (node 24) slower than `STRAT=2 EA=0`; with escape analysis 5.8x slower than
  `STRAT=2 EA=1`. The kernels are close to V8: V8's `am3` is 1.27x (node 22) and 1.21x (node 24)
  `kernels.c`'s.
- So the Step 3 gate as written (at most 1.25x `STRAT=3`: 11.3 ns without escape analysis, 5.1 ns
  with it) asks for 0.94x V8's escape-analysed figure before Step 3 has escape analysis, and 0.43x
  after. The plan's gates are relative to the models by design; if they should instead be relative
  to V8 at the models' measured calibration, V8 parity is 12.0 ns (escape analysis on) and 22.6 ns
  (off, node 22).

## 6. Recommendation and what would change it

1. **Keep 16-byte values through Step 3.** The pivot costs an engine-wide rewrite of `ValueBits`
   and of the contract's 16-byte cells and buys at most 5% on Splay and Boyer in steady state
   (26% on Splay's Setup). Change this if Step 4 measures Splay or EarleyBoyer above 1.35x V8
   *and* a callgrind split of the remaining gap puts more than half of it in beyond-L2 misses of
   value-carrying cells rather than in counting, freeing or call overhead; or if Silk gains a
   NaN-boxed layout for tagged unions, so that the width changes without touching 14,381 uses.
2. **Treat the cell layout as the footprint lever.** It is worth about 30% of Splay and 20% of
   Boyer in the models, at either value width, and it keeps the ABI. It is an engine change
   (plain objects without a `ThinList` and payload tag, inline slot counts sized by slack tracking
   instead of a fixed 8, inline or copy-on-write literal elements) that Step 2's `check.layout`
   already has to describe. It belongs to its own measured step, not to Steps 1 to 3.
3. **Step 3 uses size-class free-list runs.** Change this if a Step 3 measurement shows refill or
   fragmentation in runs costing more than 10% of the allocation kernel, or if the engine adopts
   tracing for young objects (then an Immix nursery with sticky mark bits is the design to model,
   and the non-relocating stack maps still forbid copying).
4. **Expect Boyer to be the benchmark that tests counting.** At SilkJS cells the model puts it at
   1.85x V8, and with slim cells still 1.33 to 1.49x: the counts and the cascade (about 22
   instructions per pair more than marking, with slim 8-byte cells) are the cost, not the bytes. Step 3's inline `LOCAL`
   drop and escape analysis are what reduce it; if they do not bring EarleyBoyer within 1.35x, the
   choice at Step 4 is a young-generation tracer, not 8-byte values.
5. **Where 16-byte RC already beats V8:** heaps far beyond L3 (Boyer at keep 48: the model with
   SilkJS cells 533 ms against V8's 538 to 571; node 22's Splay run phase at 32,000 entries,
   413 ms against SilkJS's 161) and latency (SplayRMS 0.96 ms against 2.77 to 3.26). A tracing
   design would give both up.

## 7. Files and commands

| File | Contents |
| --- | --- |
| `mm.h` | Values, cells, counts, free-list runs, RC Immix and tracing Immix of the models |
| `splay.c`, `eb.c` | The Splay and Boyer models |
| `tools/make_splay_sized.py`, `tools/make_boyer_sized.py` | Sized runners of the real benchmarks |
| `tools/matrix.py` | Interleaved, pinned, fail-fast timing of any command list, with `wait4()` resource use |
| `tools/refruns.py` | Interleaved timing of the `alloc.c` / `kernels.c` binaries |
| `tools/rrun.py` | One pinned run with `wait4()` resource use (the footprint slopes) |
| `tools/cgsum.py`, `tools/tables.py`, `tools/calib.py` | Cachegrind totals, the appendix tables, the machine fit |
| `results/model-time.json`, `results/real-splay.json`, `results/real-boyer.json` | Every timed run (raw) |
| `results/cachegrind.json` | Instructions, D1 and beyond-L2 misses of 64 model runs and 10 real runs |
| `results/refruns.json`, `results/refruns-kindchk.json`, `results/callgrind-ref.json`, `results/v8alloc.txt` | Section 5 |

From `silkjs/`, with `SP=docs/jit/step05/spike`, `E=docs/jit/2026-11-30-evidence/model`,
`SH=../build/x86_64-unknown-linux-gnu/release/silkjs-jit-shell`, `CC=$HOME/llvm-22.1.8/bin/clang`,
`B` and `W` two empty directories, `export SILKJS_PREPARSE_THREADS=0; unset NODE_OPTIONS BUN_OPTIONS`:

```sh
# models: 2 programs x 16 variants
for m in splay eb; do for v in "16 0" "8 0" "16 1" "8 1"; do for d in "1 0" "1 1" "2 1" "3 1"; do set -- $v $d
  $CC -O2 -fno-strict-aliasing -march=x86-64-v2 -g -DVW=$1 -DHDR=$2 -DMM=$3 -DDRC=$4 -o $B/${m}_v$1h$2m$3d$4 $SP/$m.c
done; done; done
$B/splay_v16h0m1d1 8000 80     # N, runs: prints one MODEL line
$B/eb_v16h0m1d1 1 40           # KEEP, runs
# real sized runners
python3 $SP/tools/make_splay_sized.py modules/jit/prof/bench/fixed $W 1000 8000 32000 2000:0 8000:0
python3 $SP/tools/make_boyer_sized.py modules/jit/prof/bench/fixed $W 0 8 48
# timing: a JSON list of {"name", "cmd", "env"} cells, 15 rounds on core 1
python3 $SP/tools/matrix.py --rounds 15 --cpu 1 --out model-time.json cells.json
# reference binaries
for s in 1 2 3; do for e in 0 1; do $CC -O2 -fno-strict-aliasing -march=x86-64-v2 -g -DSTRAT=$s -DEA=$e -o $B/alloc_s${s}_ea$e $E/alloc.c; done; done
for el in 1 2 3; do for k in 0 1; do $CC -O2 -fno-strict-aliasing -march=x86-64-v2 -g -DELEM=$el -DKINDCHK=$k -o $B/kern_e${el}_k$k $E/kernels.c; done; done
sed 's/if (KINDCHK \&\& (uint8_t)a\[i\].tag <= 6)/if (KINDCHK \&\& (uint8_t)*(volatile uint64_t *)\&a[i].tag <= 6)/g' $E/kernels.c > $B/kernels-reload.c
$CC -O2 -fno-strict-aliasing -march=x86-64-v2 -g -DELEM=1 -DKINDCHK=1 -o $B/kern_e1_k1reload $B/kernels-reload.c
python3 $SP/tools/refruns.py --rounds 15 --cpu 1 --bin $B --out refruns.json
valgrind --tool=callgrind --callgrind-out-file=clg.alloc_s3_ea0 $B/alloc_s3_ea0 && callgrind_annotate clg.alloc_s3_ea0
# counts (not times; cores 0 and 3)
valgrind --tool=cachegrind --cache-sim=yes --I1=32768,8,64 --D1=49152,12,64 --LL=2097152,16,64 \
  --cachegrind-out-file=cg.splay_v16h0m1d1.8000 $B/splay_v16h0m1d1 8000 80
python3 $SP/tools/cgsum.py $SP/results/cachegrind.json cg.*
python3 $SP/tools/tables.py $SP/results; python3 $SP/tools/calib.py $SP/results
```

Real-engine cachegrind runs use the same flags on `$SH --jit-opt=20 --jit-threshold=20 $W/s-splay-N.js`
and `node $W/s-splay-N.js`, named `cg.real-<engine>-s-splay-N` (and `s-boyer-K`). The bytes per
entry come from `tools/rrun.py 1 $SH --jit-opt=20 --jit-threshold=20 $W/s-splay-N-r0.js` at
N = 2,000 and 8,000 (peak RSS slope) and from `node --expose-gc` on the same files (`heap`).

## Appendix A. Full tables

### A.1 Real Splay, sized (ms, median (fastest) of 15)

| Engine | N | Setup | 80 runs | steady | TearDown | CPU | sys | peak RSS MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| opt | 1000 | 29 (27) | 139 (126) | 101.4 (91.0) | 9 (9) | 195 (178) | 20 (8) | 67 |
| opt | 8000 | 162 (156) | 147 (135) | 140.7 (124.4) | 34 (31) | 380 (357) | 73 (48) | 163 |
| opt | 32000 | 1005 (907) | 161 (146) | 152.0 (138.9) | 119 (115) | 1493 (1391) | 329 (289) | 659 |
| interp | 1000 | 19 (19) | 90 (86) | 87.6 (85.1) | 3 (3) | 118 (115) | 8 (4) | 40 |
| interp | 8000 | 158 (152) | 106 (102) | 103.1 (100.2) | 25 (24) | 324 (314) | 64 (24) | 154 |
| interp | 32000 | 977 (934) | 117 (114) | 115.6 (112.8) | 109 (106) | 1348 (1311) | 231 (183) | 545 |
| node22 | 1000 | 19 (15) | 138 (129) | 31.4 (25.8) | 0 (0) | 192 (182) | 44 (32) | 109 |
| node22 | 8000 | 139 (130) | 140 (131) | 28.0 (25.7) | 22 (21) | 337 (322) | 63 (32) | 155 |
| node22 | 32000 | 582 (534) | 413 (125) | 416.0 (73.8) | 46 (14) | 1147 (955) | 139 (111) | 286 |
| node24 | 1000 | 18 (17) | 101 (91) | 24.1 (22.1) | 1 (1) | 168 (155) | 44 (28) | 118 |
| node24 | 8000 | 137 (133) | 112 (61) | 28.1 (25.3) | 3 (2) | 296 (238) | 73 (56) | 178 |
| node24 | 32000 | 585 (304) | 115 (45) | 41.4 (34.1) | 8 (7) | 842 (410) | 159 (103) | 303 |

### A.2 Real Boyer, sized (ms, median (fastest) of 15)

| Engine | keep | 40 runs | steady | slowest run | CPU | peak RSS MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| opt | 0 | 1981 (1810) | 1874 (1803) | 79.2 (60.0) | 1990 (1828) | 40 |
| opt | 8 | 2488 (2173) | 2421 (2227) | 94.9 (61.0) | 2537 (2242) | 76 |
| opt | 48 | 2481 (2285) | 2396 (2177) | 201.4 (191.7) | 2728 (2545) | 287 |
| interp | 0 | 1918 (1723) | 1843 (1701) | 73.3 (51.5) | 1911 (1739) | 38 |
| interp | 8 | 1968 (1769) | 1861 (1765) | 75.9 (49.4) | 2011 (1822) | 71 |
| interp | 48 | 2084 (1920) | 1866 (1773) | 160.6 (152.2) | 2269 (2102) | 194 |
| node22 | 0 | 341 (290) | 234 (191) | 49.0 (45.6) | 380 (329) | 83 |
| node22 | 8 | 521 (496) | 490 (459) | 47.6 (43.0) | 588 (561) | 156 |
| node22 | 48 | 538 (500) | 498 (467) | 47.2 (45.0) | 679 (621) | 156 |
| node24 | 0 | 358 (320) | 284 (201) | 45.5 (41.4) | 412 (368) | 125 |
| node24 | 8 | 567 (508) | 244 (202) | 47.3 (41.0) | 669 (612) | 244 |
| node24 | 48 | 571 (530) | 246 (204) | 52.7 (43.4) | 770 (731) | 258 |

### A.3 Model Splay (ms, median (fastest) of 15; counts: one cachegrind run)

| Variant | N | Setup | 80 runs | steady | TearDown | collector ms (max pause) | RMS pause | footprint MB | Ir | D1 / kI | LL / kI |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 16 B, SilkJS cells, RC runs, counted locals | 1000 | 7.7 (7.4) | 28.3 (27.0) | 25.7 (24.3) | 1.9 (1.7) | 0 | 0.297 | 15 | | | |
| 16 B, SilkJS cells, RC runs, deferred | 1000 | 6.1 (5.7) | 22.9 (21.9) | 22.4 (21.9) | 1.7 (1.6) | 0 | 0.237 | 15 | | | |
| 16 B, SilkJS cells, RC Immix, deferred | 1000 | 7.1 (6.5) | 48.1 (45.2) | 53.2 (50.1) | 4.2 (3.5) | 0 | 0.484 | 22 | | | |
| 16 B, SilkJS cells, tracing Immix | 1000 | 7.2 (7.0) | 52.0 (44.6) | 20.9 (17.1) | 0.1 (0.1) | 27 (4.9) | 1.006 | 30 | | | |
| 8 B, SilkJS cells, RC runs, deferred | 1000 | 4.8 (4.7) | 22.2 (21.5) | 22.0 (21.0) | 1.8 (1.7) | 0 | 0.226 | 11 | | | |
| 8 B, SilkJS cells, RC Immix, deferred | 1000 | 5.4 (5.1) | 41.5 (37.7) | 43.1 (40.1) | 3.5 (3.2) | 0 | 0.416 | 12 | | | |
| 8 B, SilkJS cells, tracing Immix | 1000 | 6.5 (6.2) | 43.3 (38.9) | 15.9 (13.6) | 0.1 (0.0) | 25 (4.5) | 0.896 | 23 | | | |
| 16 B, slim cells, RC runs, deferred | 1000 | 4.5 (4.3) | 17.8 (17.1) | 17.3 (16.9) | 1.3 (1.2) | 0 | 0.184 | 11 | | | |
| 16 B, slim cells, tracing Immix | 1000 | 5.9 (5.6) | 37.7 (34.5) | 14.4 (13.0) | 0.1 (0.0) | 21 (3.7) | 0.761 | 22 | | | |
| 8 B, slim cells, RC runs, counted locals | 1000 | 3.7 (3.4) | 17.7 (16.8) | 17.1 (16.4) | 1.2 (1.1) | 0 | 0.182 | 7 | | | |
| 8 B, slim cells, RC runs, deferred | 1000 | 3.3 (3.2) | 17.4 (16.6) | 16.7 (16.3) | 1.2 (1.1) | 0 | 0.177 | 7 | | | |
| 8 B, slim cells, RC Immix, deferred | 1000 | 3.8 (3.7) | 32.6 (30.2) | 34.4 (32.1) | 2.8 (2.4) | 0 | 0.325 | 8 | | | |
| 8 B, slim cells, tracing Immix | 1000 | 3.1 (3.0) | 27.5 (26.1) | 10.5 (10.1) | 0.0 (0.0) | 14 (3.2) | 0.562 | 15 | | | |
| 16 B, SilkJS cells, RC runs, counted locals | 8000 | 68.7 (66.7) | 55.8 (53.1) | 54.3 (51.1) | 39.5 (36.0) | 0 | 0.325 | 118 | 304M | 19.89 | 18.26 |
| 16 B, SilkJS cells, RC runs, deferred | 8000 | 70.5 (67.4) | 52.3 (47.7) | 50.0 (46.4) | 38.1 (35.3) | 0 | 0.313 | 118 | 297M | 20.36 | 18.69 |
| 16 B, SilkJS cells, RC Immix, deferred | 8000 | 72.4 (69.8) | 73.2 (70.2) | 73.9 (71.4) | 57.4 (55.8) | 0 | 0.410 | 125 | 540M | 12.14 | 10.93 |
| 16 B, SilkJS cells, tracing Immix | 8000 | 117.1 (111.0) | 116.6 (110.6) | 60.1 (57.8) | 1.0 (0.9) | 105 (55.3) | 2.989 | 218 | 359M | 22.51 | 21.34 |
| 8 B, SilkJS cells, RC runs, deferred | 8000 | 52.4 (51.3) | 49.9 (47.7) | 48.2 (46.6) | 40.2 (37.5) | 0 | 0.283 | 90 | 324M | 14.29 | 12.95 |
| 8 B, SilkJS cells, RC Immix, deferred | 8000 | 58.4 (57.0) | 75.0 (70.4) | 72.8 (69.7) | 61.5 (59.1) | 0 | 0.417 | 93 | 552M | 8.84 | 7.99 |
| 8 B, SilkJS cells, tracing Immix | 8000 | 122.6 (111.8) | 99.6 (93.4) | 31.8 (29.3) | 0.8 (0.7) | 124 (56.0) | 3.250 | 136 | 407M | 16.38 | 15.44 |
| 16 B, slim cells, RC runs, deferred | 8000 | 48.7 (47.3) | 35.1 (33.4) | 34.5 (32.8) | 26.6 (24.9) | 0 | 0.211 | 86 | 271M | 16.66 | 15.04 |
| 16 B, slim cells, tracing Immix | 8000 | 106.5 (98.6) | 86.0 (80.2) | 29.3 (27.4) | 0.8 (0.7) | 103 (47.9) | 2.743 | 125 | 352M | 18.77 | 17.78 |
| 8 B, slim cells, RC runs, counted locals | 8000 | 35.7 (34.7) | 36.3 (32.9) | 35.2 (31.3) | 26.3 (21.4) | 0 | 0.203 | 57 | 299M | 10.09 | 8.90 |
| 8 B, slim cells, RC runs, deferred | 8000 | 34.9 (33.2) | 35.5 (31.1) | 34.2 (30.9) | 26.5 (20.9) | 0 | 0.199 | 57 | 294M | 10.28 | 9.07 |
| 8 B, slim cells, RC Immix, deferred | 8000 | 41.8 (39.6) | 56.5 (53.0) | 56.4 (53.6) | 44.0 (41.0) | 0 | 0.304 | 58 | 476M | 6.74 | 5.92 |
| 8 B, slim cells, tracing Immix | 8000 | 67.2 (58.1) | 70.6 (66.0) | 32.6 (30.8) | 0.6 (0.6) | 70 (38.1) | 2.035 | 100 | 317M | 12.68 | 11.75 |
| 16 B, SilkJS cells, RC runs, counted locals | 32000 | 311.3 (294.4) | 69.2 (64.1) | 67.6 (63.1) | 168.9 (159.2) | 0 | 0.272 | 473 | 823M | 23.11 | 21.57 |
| 16 B, SilkJS cells, RC runs, deferred | 32000 | 303.1 (292.9) | 61.7 (58.8) | 61.4 (58.5) | 164.2 (157.1) | 0 | 0.256 | 473 | 803M | 23.67 | 22.10 |
| 16 B, SilkJS cells, RC Immix, deferred | 32000 | 319.8 (310.5) | 84.7 (79.3) | 85.3 (79.2) | 228.2 (217.2) | 0 | 0.305 | 487 | 1386M | 14.42 | 13.33 |
| 16 B, SilkJS cells, tracing Immix | 32000 | 742.6 (717.1) | 67.9 (65.8) | 67.3 (64.0) | 5.0 (4.4) | 440 (218.3) | 6.217 | 582 | 1269M | 21.25 | 20.35 |
| 8 B, SilkJS cells, RC runs, deferred | 32000 | 224.2 (216.9) | 58.5 (55.9) | 57.3 (55.4) | 173.3 (161.6) | 0 | 0.214 | 362 | 873M | 16.67 | 15.39 |
| 8 B, SilkJS cells, RC Immix, deferred | 32000 | 261.2 (251.0) | 89.5 (82.4) | 87.2 (81.3) | 257.4 (236.0) | 0 | 0.293 | 370 | 1427M | 10.58 | 9.77 |
| 8 B, SilkJS cells, tracing Immix | 32000 | 542.4 (510.2) | 53.7 (51.5) | 53.5 (51.0) | 4.0 (3.7) | 295 (152.2) | 4.292 | 445 | 975M | 17.17 | 16.11 |
| 16 B, slim cells, RC runs, deferred | 32000 | 211.5 (200.0) | 42.1 (39.9) | 41.3 (39.6) | 115.9 (111.3) | 0 | 0.175 | 346 | 731M | 19.47 | 17.94 |
| 16 B, slim cells, tracing Immix | 32000 | 492.9 (456.4) | 52.1 (48.0) | 50.7 (47.8) | 4.4 (3.7) | 259 (131.8) | 3.713 | 423 | 856M | 19.64 | 18.61 |
| 8 B, slim cells, RC runs, counted locals | 32000 | 156.1 (149.2) | 46.1 (41.6) | 43.3 (41.2) | 116.6 (111.4) | 0 | 0.163 | 228 | 807M | 11.86 | 10.71 |
| 8 B, slim cells, RC runs, deferred | 32000 | 151.7 (145.9) | 45.2 (41.6) | 43.3 (41.7) | 126.2 (113.3) | 0 | 0.155 | 228 | 791M | 12.10 | 10.93 |
| 8 B, slim cells, RC Immix, deferred | 32000 | 190.8 (176.9) | 66.2 (63.6) | 66.8 (62.6) | 182.5 (171.8) | 0 | 0.221 | 232 | 1230M | 8.10 | 7.34 |
| 8 B, slim cells, tracing Immix | 32000 | 332.9 (308.3) | 204.7 (184.3) | 37.7 (35.8) | 3.5 (3.2) | 334 (167.1) | 4.747 | 263 | 1158M | 11.96 | 11.24 |

### A.4 Model Boyer (ms, median (fastest) of 15; counts: one cachegrind run)

| Variant | keep | 40 runs | steady | slowest run | collector ms (max pause) | footprint MB | Ir | D1 / kI | LL / kI |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 16 B, SilkJS cells, RC runs, counted locals | 1 | 682.0 (561.7) | 710.2 (592.4) | 24.5 (15.8) | 0 | 15 | 1569M | 15.23 | 11.04 |
| 16 B, SilkJS cells, RC runs, deferred | 1 | 630.3 (575.5) | 641.0 (586.9) | 21.8 (16.0) | 0 | 15 | 1630M | 14.81 | 10.72 |
| 16 B, SilkJS cells, RC Immix, deferred | 1 | 656.5 (574.5) | 628.7 (563.0) | 22.4 (19.5) | 0 | 27 | 2687M | 8.92 | 7.04 |
| 16 B, SilkJS cells, tracing Immix | 1 | 617.0 (565.7) | 592.1 (560.2) | 21.2 (19.6) | 296 (6.5) | 32 | 1958M | 18.96 | 17.41 |
| 8 B, SilkJS cells, RC runs, deferred | 1 | 624.1 (554.2) | 666.1 (571.7) | 23.0 (15.9) | 0 | 12 | 1770M | 7.06 | 5.28 |
| 8 B, SilkJS cells, RC Immix, deferred | 1 | 564.2 (490.7) | 537.9 (486.9) | 19.6 (16.6) | 0 | 22 | 2764M | 6.49 | 5.18 |
| 8 B, SilkJS cells, tracing Immix | 1 | 589.2 (549.0) | 597.5 (561.1) | 19.3 (16.3) | 285 (6.1) | 25 | 2001M | 13.34 | 12.33 |
| 16 B, slim cells, RC runs, deferred | 1 | 507.9 (488.7) | 538.4 (515.4) | 15.8 (14.1) | 0 | 9 | 1534M | 11.69 | 7.05 |
| 16 B, slim cells, tracing Immix | 1 | 432.1 (418.0) | 413.7 (397.1) | 14.7 (12.9) | 192 (5.2) | 21 | 1609M | 13.03 | 11.82 |
| 8 B, slim cells, RC runs, counted locals | 1 | 444.3 (427.9) | 470.0 (454.4) | 13.8 (12.0) | 0 | 6 | 1597M | 7.10 | 3.28 |
| 8 B, slim cells, RC runs, deferred | 1 | 453.7 (431.6) | 466.6 (453.8) | 12.8 (11.7) | 0 | 6 | 1648M | 6.97 | 3.21 |
| 8 B, slim cells, RC Immix, deferred | 1 | 451.5 (418.9) | 437.0 (414.4) | 15.4 (12.2) | 0 | 13 | 2608M | 3.74 | 2.99 |
| 8 B, slim cells, tracing Immix | 1 | 344.0 (326.7) | 351.5 (345.3) | 10.1 (9.2) | 123 (4.1) | 16 | 1419M | 8.23 | 7.15 |
| 16 B, SilkJS cells, RC runs, counted locals | 8 | 643.6 (609.4) | 721.1 (698.0) | 20.3 (18.8) | 0 | 68 | | | |
| 16 B, SilkJS cells, RC runs, deferred | 8 | 630.2 (615.5) | 720.5 (688.4) | 22.8 (18.7) | 0 | 68 | | | |
| 16 B, SilkJS cells, RC Immix, deferred | 8 | 729.3 (697.5) | 715.0 (685.4) | 24.0 (23.3) | 0 | 122 | | | |
| 16 B, SilkJS cells, tracing Immix | 8 | 1129.3 (1080.3) | 541.8 (517.2) | 68.4 (63.5) | 701 (56.0) | 150 | | | |
| 8 B, SilkJS cells, RC runs, deferred | 8 | 688.6 (636.7) | 786.8 (721.9) | 26.3 (19.5) | 0 | 54 | | | |
| 8 B, SilkJS cells, RC Immix, deferred | 8 | 674.1 (640.3) | 656.5 (631.3) | 22.0 (20.8) | 0 | 98 | | | |
| 8 B, SilkJS cells, tracing Immix | 8 | 1174.6 (1105.7) | 513.4 (471.7) | 71.9 (66.0) | 764 (59.9) | 113 | | | |
| 16 B, slim cells, RC runs, deferred | 8 | 507.0 (482.1) | 564.2 (545.5) | 17.5 (14.8) | 0 | 40 | | | |
| 16 B, slim cells, tracing Immix | 8 | 906.3 (847.9) | 406.5 (384.5) | 55.1 (49.4) | 565 (45.6) | 94 | | | |
| 8 B, slim cells, RC runs, counted locals | 8 | 438.3 (418.0) | 491.8 (469.0) | 13.6 (12.4) | 0 | 27 | | | |
| 8 B, slim cells, RC runs, deferred | 8 | 458.1 (434.9) | 498.1 (491.7) | 16.4 (13.1) | 0 | 27 | | | |
| 8 B, slim cells, RC Immix, deferred | 8 | 505.5 (487.7) | 496.0 (479.7) | 16.2 (15.2) | 0 | 57 | | | |
| 8 B, slim cells, tracing Immix | 8 | 764.2 (673.6) | 334.2 (307.1) | 47.5 (41.7) | 478 (37.6) | 62 | | | |
| 16 B, SilkJS cells, RC runs, counted locals | 48 | 512.8 (486.2) | 499.3 (481.1) | 15.9 (14.4) | 0 | 366 | 3169M | 9.59 | 7.39 |
| 16 B, SilkJS cells, RC runs, deferred | 48 | 532.5 (488.7) | 510.0 (485.1) | 16.4 (14.6) | 0 | 366 | 3287M | 9.44 | 7.21 |
| 16 B, SilkJS cells, RC Immix, deferred | 48 | 749.4 (681.5) | 714.9 (667.9) | 25.3 (22.7) | 0 | 661 | 5304M | 8.47 | 6.53 |
| 16 B, SilkJS cells, tracing Immix | 48 | 1141.0 (1087.4) | 564.4 (547.8) | 309.8 (286.8) | 1424 (294.2) | 801 | 4390M | 18.98 | 17.73 |
| 8 B, SilkJS cells, RC runs, deferred | 48 | 528.4 (507.3) | 528.1 (492.1) | 15.8 (14.4) | 0 | 292 | 3580M | 6.13 | 4.74 |
| 8 B, SilkJS cells, RC Immix, deferred | 48 | 656.7 (631.6) | 645.3 (617.5) | 22.4 (20.6) | 0 | 530 | 5485M | 6.15 | 4.83 |
| 8 B, SilkJS cells, tracing Immix | 48 | 1095.0 (1052.5) | 508.6 (485.1) | 314.0 (299.7) | 1409 (301.9) | 611 | 4425M | 13.49 | 12.71 |
| 16 B, slim cells, RC runs, deferred | 48 | 412.6 (395.3) | 404.4 (395.7) | 13.0 (11.4) | 0 | 219 | 3088M | 6.05 | 4.20 |
| 16 B, slim cells, tracing Immix | 48 | 847.3 (798.9) | 352.9 (344.6) | 236.1 (225.3) | 1008 (225.9) | 508 | 3829M | 12.96 | 12.06 |
| 8 B, slim cells, RC runs, counted locals | 48 | 379.8 (357.6) | 367.8 (354.4) | 10.9 (10.0) | 0 | 146 | 3240M | 3.64 | 2.10 |
| 8 B, slim cells, RC runs, deferred | 48 | 378.3 (363.8) | 374.8 (361.4) | 11.0 (10.2) | 0 | 146 | 3338M | 3.65 | 2.08 |
| 8 B, slim cells, RC Immix, deferred | 48 | 516.1 (498.7) | 500.5 (492.0) | 17.1 (15.2) | 0 | 305 | 5173M | 3.46 | 2.79 |
| 8 B, slim cells, tracing Immix | 48 | 728.8 (703.4) | 338.4 (326.1) | 206.8 (200.6) | 918 (198.8) | 346 | 4091M | 8.26 | 7.40 |

