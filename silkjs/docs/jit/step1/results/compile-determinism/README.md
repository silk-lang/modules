# Compile decisions that do not depend on addresses (`compile-determinism`)

3 December 2026, lane C (remote machine). Asked after Crypto's x20 run
(`jit/prof/bench/fixed/x20-crypto.js`, `--jit-opt=20 --jit-threshold=20`) showed whole-run
counts up to 230M apart on one shell, all of it compiler work, with 170, 175 or 180 compile
attempts. The brief put it down to the memory layout: the compiler read the interpreter's
field cache, whose slot is `site & 4095` of the bytecode operand's address.

That reading of the field cache is real and is fixed here: no compile-time decision reads
`RuntimeState.fieldCache` any more, and a test compiles the same script under seven layouts
with the same work and the same code. Crypto's spread has a second cause, which this change
does not remove and which turned out to be the one Crypto shows: `Math.random` is seeded
from the clock, and the benchmark draws from it before it installs its own generator.

## Cause

### The field cache in the compiler (layout)

The compiler asked four things of a `get_field2` site: what it read (`siteShapes`, for
shape tests), which method it read from a prototype (`methodTargets`, `methodTarget`), which
prototypes to watch (`watchSite`, `knownMethod`, through `pairAt`) and, for a site with no
record, what its cache entries held (`recordFromCache`). Four of them fell back to the
field cache when the site had no record in `CompiledTable.siteShapes`:

- `methodTarget` read `fieldCache[site & 4095]`: the latest method a site read, when the
  entry was still the site's. Another site at the same slot made it answer nothing ("no
  inline target: the site cache entry is another site's", the first divergence lane C found
  in the dumps).
- `methodMiss` said why, from the same entry.
- `pairAt` and `siteShapes` fell back to the entry when the table had no record.
- `recordFromCache` copied the primary and spare entries into the table for a site the
  interpreter had filled from `polyFields` (those fills recorded nothing).

And the table itself was address-indexed: two ways per site (`siteShapeIndex`,
`siteShapeSecond`), a third site evicting the first. Which sites had records depended on
where the bytecode lay. Records of destroyed bytecode were never dropped, so later bytecode
at the same address read another function's record.

The test below shows it: on the code before this change, `compilesDoNotDependOnLayout`
fails with "the same compile attempts in every layout".

### The clock (Crypto)

`js_intrinsic_install` seeds `Math.random` with `clock.nowMicroseconds()`. Octane Crypto
fills its entropy pool from `Math.random` when the script loads (`rng_pool`, line 1805 of
the x20 file), before the first `BenchmarkSuite.ResetRNG()` replaces `Math.random`. The pool
decides the RSA padding, so the numbers the benchmark computes differ from run to run. That
reaches the compiler through the interpreter's tier-up timing:

- `bnpClamp` is a leaf whose `while` loop a frameless run cannot take (a backward `goto8`):
  a run declines when the loop iterates, which depends on the digits, and each decline is a
  framed call charged to the interrupt counter (`js_vm.enterCallWith`, `js_vm_leaf.miss`).
- A function is reported hot at the poll where the counter runs out (`js_hotness.loopPoll`),
  so which function is reported, and when, moves with the data.

Evidence:

- The shell before this change (`6bdff0e3`), the same `setarch -R` command three times in a
  row: 170, 170 and 180 attempts.
- With the leaf declines and the interrupt polls printed (a temporary build, not
  committed; without a JIT this change does not touch the interpreter's paths), the
  interpreter alone under `setarch -R`: three runs, three different sequences. The first
  difference is a decline of a 99-byte leaf whose body is `bnpClamp`'s
  (`this[this.t-1] == c`, `--this.t`, a `goto8` back).
- The shell before this change on Crypto with `Math.random` replaced by a seeded LCG in a
  first line: 172 attempts and 405 inlined sites in 6 runs with ASLR, under `setarch -R`,
  and under `setarch -R` with `top_pad=1048576`.

So the "reproducer pair" was two samples of a clock-driven spread: `setarch -R` alone is not
deterministic, and `top_pad` moves the heap by a multiple of 4,096, which leaves every
`site & 4095` where it was. This change leaves the seed alone (see Decisions).

## Design

- **`siteShapes` never evicts** (`js_core_types.noteSiteShape`). Open addressing with linear
  probing from a multiplicative hash of the site (`siteShapeIndex`), so the operands of one
  function, a few bytes apart, start far apart. A site not recorded yet takes the first free
  entry on its probe while the table holds fewer sites than half its entries, and nothing
  after. `CompiledTable.siteShapeCount` counts them. Which sites are recorded follows from
  the order sites are first noted in; addresses decide only where a record sits. A lookup
  (`siteShapeAt`) probes to the site or to an entry no site ever held.
- **Destroyed bytecode drops its records** (`js_gc.destroyBytecode`, `forgetSiteShape`):
  the entry becomes `SITE_SHAPE_GONE`, which a lookup probes past and a new site may take,
  and the count drops. Without it, bytecode at a reused address read a dead function's
  record.
- **Every fill of a site's cache entry by the engine records it.** The interpreter's fills
  from `polyFields` (`refillFieldCached`) now record the own key, or the prototype key with
  the holder's version, the holder, where the walk starts and the epoch
  (`notePrototypeFill`), as the walk does (`readPrototypeField`). The refresh of a stale
  prototype entry records deep holders too (`noteRefreshed`), as the walk would. Otherwise a
  site's record depended on whether the site kept its entry (a kept entry is hit, a lost one
  is refilled and recorded). `readFieldCachedNoting` existed to record what the interpreter
  did not; it is gone, and baseline and compiled code call `readFieldCachedAt`.
- **The compiler reads only the record.** `recordFromCache` and `methodTarget` are removed,
  with `js_shapes.hashedShapeOf` that only the first used. `pairAt` and `siteShapes` have no
  field cache fallback. `methodMiss` answers from the record (nothing recorded, more shapes
  than recorded, or what is wrong with the first pair), and the dump text says so.
- **`siteSeen` answers `SITE_SHAPES + 1` for any count past `SITE_SHAPES`.** Past four
  shapes the count is how often shapes the record no longer held were refilled, which
  depends on which entries the site kept. Every reader already treated every value above
  `SITE_SHAPES` alike (`jit_runtime.left`, `compileOptimized`); the dump now prints 5.
- `watchHolder` still rewrites both the field cache entries and the records of a holder
  whose version it changes: that is the interpreter's state, kept consistent.
- `--jit-stats` gains `ssa-work` (the sum of `ssa.Function.work` up to the backend, new
  `Cost.work`), `code-hash` (below) and `site-entries` (entries a site took).

### Decisions

- **A site with no record, or with more shapes than the record holds, has no inline
  target.** The field cache gave the latest method such a site read. The record cannot say
  which method is latest in a way that does not depend on addresses: past four shapes, the
  pairs replaced depend on how often each shape was refilled. `methodTargets` already
  answers the site with one to four shapes (one target, or several tested in turn), which
  is what `methodTarget` added for a site with a record. The cost is a megamorphic site's
  guess; DeltaBlue inlines more, not less (365 to 500 sites), because sites the interpreter
  filled from `polyFields` now have records.
- **Half the 4,096 entries.** The x20 runs take 32 (Navier-Stokes) to 777 (RegExp) entries
  (`site-entries`), so `SITE_SHAPE_ENTRIES` stays 4,096 and the table stays 704 KB.
- **The seed of `Math.random` is not changed.** It is ECMAScript's randomness, the
  engine's, and other lanes' G3 baselines were measured on the same fixture; a fixed seed
  for benchmarks (a shell flag, or Crypto's fixture calling `ResetRNG()` first) is a
  separate decision for whoever owns the fixtures.
- **Not changed, address-mixed indexes the compiler does not read:** `literalCacheIndex`
  (object literals, `site ^ site >> 8`), the baseline's `elementIndex` (element sites), the
  field cache itself (interpreter, baseline and optimized code probe it by `site & 4095` at
  run time), and the transition memo (`js_shapes.memoSet`, hashed by the base shape's
  address). The memo index reaches compiled code: a site's inline add key names its memo
  entry, which `addInPlace` addresses directly, so code bytes carry it.
- **Not changed, a fill that records nothing:** optimized code's inline probe of
  `polyFields` (`x64_opt_objects.polyProbe`, lane A's file) refills a cached site's entry
  without a record. A shape first read there is recorded only if the site later misses in
  the engine, which depends on whether it kept the entry. A follow-up can have the probe's
  cached refill call the engine instead.

## The test

`jit_engine_tests.compilesDoNotDependOnLayout` runs a script on a fresh runtime with the
JIT, seven times. Before each run it takes 0, 1, 7, 23, 61, 150 or 333 blocks of 40 bytes
from the allocator the runtime uses, which moves the bytecode. The script makes forty
classes by one `eval`, each with a prototype method that calls another, and a function
calling both in a loop, plus a function whose sites see three shapes, then forty: at least
forty optimized functions, with bytecode many times the field cache's 4,096 entries. Every
run must agree with the first on the answer, compile attempts, optimized functions, inlined
sites, `Cost.work`, code bytes and `Jit.codeHash`; at least three of the six moved runs must
put `use0`'s code at another address modulo 4,096.

`Jit.codeHash` is FNV-1a over each optimized code's bytes before linking, and its
relocations' offsets, symbols and addends, in the order the code was made. The bytes a link
writes an address into are still zero, so cells, the runtime and code addresses are out of
it. One thing in code bytes still comes from addresses and is not masked: the transition
memo index above. Across ASLR runs of Crypto with a seeded `Math.random` the hash differs
while everything else agrees; the differing bytes are 32-bit displacements from the
runtime register to one entry's fields, the shape of a memo entry. The test's optimized
functions add no properties, so its hash carries none.

On the code before this change the test fails ("the same compile attempts in every
layout"); after it, it passes.

## Before and after

Crypto x20, `--jit-opt=20 --jit-threshold=20`, `--jit-stats`, 8 native runs with ASLR on, then
`setarch -R` and `GLIBC_TUNABLES=glibc.malloc.top_pad=1048576 setarch -R`:

As the brief ran it (`x20-crypto.js` as it is; columns are attempts / inlined sites):

| run | before (`6bdff0e3`) | after |
| --- | --- | --- |
| 1 | 170 / 405 | 170 / 405 |
| 2 | 180 / 457 | 170 / 413 |
| 3 | 180 / 458 | 180 / 457 |
| 4 | 170 / 405 | 170 / 405 |
| 5 | 180 / 457 | 180 / 457 |
| 6 | 180 / 457 | 180 / 457 |
| 7 | 180 / 457 | 170 / 405 |
| 8 | 170 / 405 | 170 / 405 |
| `setarch -R` | 180 / 457 | 180 / 457 |
| `top_pad` + `setarch -R` | 170 / 405 | 180 / 458 |

Still bimodal after the change, as the clock predicts: the pair flips with the time of the
run, not with `top_pad`. With `Math.random` replaced in a first line by a seeded LCG (the
file otherwise unchanged), the same ten runs:

| shell | attempts | inlined | `ssa-work` |
| --- | --- | --- | --- |
| before | 172 in all 10 | 405 in all 10 | (not counted) |
| after | 172 in all 10 | 405 in all 10 | 16,331,756 in all 10 |

The before shell is as steady there: Crypto's compiles never depended on the field cache's
slots in these layouts, so the brief's spread was the clock's alone. The layout dependence
is real all the same, and the test shows it where it bites.

## Compile cost

Callgrind of the x20 runs with `--jit-dump` (which `breakdown.py` needs), JIT compiler share by
`2026-11-30-evidence/tools/breakdown.py`, whole run beside it. Before is `6bdff0e3`.

| benchmark | compiler before | compiler after | whole before | whole after |
| --- | ---: | ---: | ---: | ---: |
| Richards | 315,766,694 | 318,568,892 | 1,272,863,469 | 1,275,063,695 |
| DeltaBlue | 696,799,022 | 785,852,961 | 5,089,156,860 | 4,479,395,592 |
| Crypto (clock-seeded, each its own mode) | 2,081,925,724 | 2,389,640,368 | 12,446,342,050 | 12,771,840,578 |
| Crypto, seeded `Math.random` (172 attempts in both) | 2,102,633,423 | 2,146,052,746 | 12,467,700,934 | 12,494,159,916 |

Richards compiles the same 13 functions with the same 114 inlined sites: +2.8M (+0.9%) is
the cost of the records the interpreter now writes and the probes that read them. DeltaBlue
inlines 500 sites where it inlined 365 (sites the interpreter filled now have records), so it
compiles more (+89M) and runs 610M fewer instructions in all. Crypto's plain pair compares two
modes of the clock; with the seed fixed the compile is the same and costs +43M (+2.1%), the
whole run +26M (+0.2%).

## G3

`~/g3.sh` (pointed at this worktree), `--jit-opt=20 --jit-threshold=20`, whole-run callgrind:

| benchmark | M0 (`025179d`) | before (`6bdff0e3`) | after | after against M0 |
| --- | ---: | ---: | ---: | ---: |
| Richards | 1,763,212,466 | 1,211,947,256 | 1,214,575,057 | -31.1% |
| DeltaBlue | 6,684,639,549 | 4,949,142,543 | 4,322,718,897 | -35.3% |
| Crypto | 25,081,521,822 | 12,161,248,584 | 12,188,153,264 | -51.4% |
| RayTrace | 21,060,710,464 | 21,012,719,343 | 21,035,297,607 | -0.1% |
| EarleyBoyer | 19,330,370,898 | 19,446,590,534 | 19,447,986,568 | +0.6% |
| RegExp | 15,583,885,735 | 15,017,643,552 | 14,970,930,756 | -3.9% |
| Splay | 1,773,529,495 | 1,775,340,867 | 1,782,391,070 | +0.5% |
| NavierStokes | 14,016,975,112 | 14,017,849,189 | 14,017,991,026 | +0.0% |

No benchmark is more than 5% above M0. Crypto's two columns are one sample each of a
bimodal run.

## Interpreter budget

`python3 scripts/v8bench.py --instructions ~/bin/engine-de946cf ~/bin/engine-lcdet01` with both
build slots held, nothing else running:

| benchmark | `de946cf` | this change | |
| --- | ---: | ---: | ---: |
| Richards | 515,948,381 | 515,656,996 | -0.06% |
| DeltaBlue | 730,286,433 | 711,068,305 | -2.63% |
| Crypto | 3,160,683,744 | 3,164,524,722 | +0.12% |
| RayTrace | 1,051,615,941 | 1,049,178,294 | -0.23% |
| EarleyBoyer | 1,072,571,650 | 1,075,966,553 | +0.32% |
| RegExp | 1,165,547,489 | 1,169,042,938 | +0.30% |
| Splay | 1,080,418,119 | 1,084,751,839 | +0.40% |
| NavierStokes | 1,138,502,957 | 1,140,551,247 | +0.18% |

Every benchmark within 0.5%; worst Splay +0.40% (+0.37% at the last ledger row). The
interpreter pays one load and a branch where it fills an entry from `polyFields`, and the
same in `destroyBytecode` per atom operand. Ledger row MCX.

## Checks

- `silk check` in engine (both slots), jit, jit/shell and jit/embed-smoke: clean.
- `silk test --timeout 900` in jit: 157 passed (the new test among them; the old test
  `inlinedMethodSitesRecordTheirShapes` now expects the interpreter's `polyFields` fill to be
  recorded).
- Engine `scripts/check.py --skip-bench` with `SILKJS_ENGINE` the release engine: all checks
  passed.
- `baseline_scripts.py`: 96 scripts at thresholds 1, 5, 60, `--jit-opt-stress=3` and
  `--jit-reconcile-every-safepoint`, all agree.
- `regexp_scripts.py` (7 scripts) and `regexp_corpus.py` (107,060 lines): all agree.
- `gen_calls.py` and `gen_watches.py`, 300 programs each, seeds 7301 to 7600: 0 failed.
- `differential.py --no-minimize`, configs plain, observed, baseline, baseline-eager, opt,
  opt-eager, opt-stress, opt-reconcile, 500 programs from seed 9101: 500 agree.
- No new baseline script, so no memcheck run.
