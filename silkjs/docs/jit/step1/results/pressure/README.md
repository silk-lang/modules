# Register pressure in am3's loop (`pressure`)

2 December 2026, lane B (remote machine), for Julia. Item 3 of the coordinator's am3 list:
what the op-class split shows after the -0 pass, the overflow tests the range pass cannot
prove and the register pressure in the loop. Commits `4e306e42` (element-store temporaries)
and `7700a7fe` (the counted-loop pass takes only loops whose element accesses it proves).

## What was wrong

After the -0 pass, am3's loop spilled 13 values. Two of them, `xl` and `xh`, live through the
loop and were read from memory on every turn. They were evicted by temporaries that no
instruction used. A `put.elem` through its Array's storage that stores a box of an Int, a
bool or a double over an Int (`x64_opt_elements.overInt`) counts nothing and drops nothing,
so its code needs one register, for the element's address. It still asked the allocator for
three, and the linear scan never spills a temporary: the two spare ones took the registers of
values that live through the loop.

## What changed

- `x64_opt_elements.addressOnly`: a `put.elem` with its Array's storage (`Inst.slots`), that
  does not read the Array register and stores over an Int. It asks for one temporary, and
  `putElem` uses it for the address.
- `x64_opt_objects.overInt` takes its first two temporaries only when it counts the value
  (an unknown tag or a heap tag), so it never touches a temporary the instruction did not ask
  for.

am3 goes from 13 to 11 spills; `xl` and `xh` keep `rdx` and `rdi`. The am3 allocation golden
changes by exactly that.

## Decisions

- **The overflow tests stay.** The four `add.i32` overflow tests and the one of `xh*h` left
  in the loop depend on the values of the Array's elements (`xl`, `xh` and the carry come
  from `get.elem`). The range pass cannot bound them without speculating on element ranges,
  which step 1 does not do.
- **The counted-loop pass takes only loops whose element accesses it proves** (`7700a7fe`).
  Proving a loop's steps alone saves one overflow test a variable on each turn, and costs the
  trip count, its guard and each variable's last values in front of the loop on each entry.
  Richards' inlined bodies enter such loops often and turn them a few times, and the pass made
  Richards 0.35% slower. A loop is now taken only when it has an element access to prove and
  every access is provable (`provable`, run before anything is inserted). A loop that counts
  many times without touching an Array keeps its overflow tests; without trip counts in the
  profile I chose that over a guess. For a while I had dropped this commit, because G3 showed
  crypto 1.69% slower with it. That was the compiler's layout noise (below): in compiled code,
  crypto is the same with and without it.
- **Spill choice by reads ahead was tried and reverted.** Weighting an eviction by the reads
  still ahead instead of all reads made am3 78.2 instructions an iteration (from 76.3). I did
  not commit it.
- **What pressure remains.** `i+1` and `j+1` are stored and reloaded each turn (4
  instructions). Two things hold registers the loop does not need: `h`, `m` and `l` stay
  live up to the poll, because its exit names them as locals (step 1 keeps dead locals for the
  debugger), and the tag of the value `get.elem` reads takes `r15`, which the fast path never
  writes. Both are design questions for the coordinator, not changes in this increment.

## Measurements

Shells: zf1 is the branch head before these commits (`d85fdfb8`), rp4 adds the element-store
temporaries (the merge `13a70130`), rp5 adds the counted-loop rule (`7700a7fe`).

am3 as in the counted-loop note (`--jit-opt=20 --jit-threshold=20`, 1,642,800 inner
iterations, region 0):

| Shell | am3 per iteration | Spills in the loop's allocation |
| --- | ---: | ---: |
| zf1 | 76.2 (125,242,820) | 13 |
| rp4 | 76.2 (125,154,706) | 11 |
| rp5 | 76.2 (125,154,706) | 11 |

The two reloads of `xl` and `xh` leave the loop, and a move to free the address register comes
in their place, so the count moves by 0.05 an iteration.

Richards:

| Shell | code:opt total (`breakdown.py`; gate 650M/800M) | Function 9 per iteration (gate 152.0/187.0) |
| --- | ---: | ---: |
| zf1 | 899,834,860 | 214.2 |
| rp4 | 899,834,860 | 214.2 |
| rp5 | 898,618,112 | 213.9 |

G3 (callgrind, eight benchmarks at x20):

| Benchmark | zf1 | rp4 | rp5 | rp5 against zf1 |
| --- | ---: | ---: | ---: | ---: |
| richards | 1,242,570,530 | 1,242,571,151 | 1,238,613,871 | -0.32% |
| deltablue | 4,948,934,596 | 4,948,935,065 | 4,948,935,089 | +0.00% |
| crypto | 11,997,065,991 | 12,140,071,240 | 11,948,461,658 | see below |
| raytrace | 21,012,850,410 | 21,012,824,981 | 21,013,667,500 | +0.00% |
| earley-boyer | 19,446,420,267 | 19,446,445,041 | 19,446,445,340 | +0.00% |
| regexp | 15,017,576,314 | 15,017,446,574 | 15,017,789,299 | +0.00% |
| splay | 1,775,451,841 | 1,775,452,641 | 1,775,452,116 | +0.00% |
| navier-stokes | 14,017,848,539 | 14,017,848,390 | 14,017,849,520 | +0.00% |

## crypto's count is bimodal

crypto's whole-run count moves by up to 230 million instructions (1.9%) between runs of the
same shell. All of it is in the optimizer's own work, mostly `ssa_shapes.analyze` (181.5 or
218.9 million) and `Function.compact` (288.4 or 322.0 million). The compile counts and SSA
sizes that `--jit-stats` prints are the same in both states. Which state a run lands in
depends on malloc's layout (`GLIBC_TUNABLES=glibc.malloc.tcache_count=0` or `=3` flips it),
not on the commit. I have not found which structure in the optimizer depends on addresses.

So I compared crypto by the instructions of compiled code only (callgrind's unnamed JIT
regions), under both layouts:

| Shell | Compiled code, tcache 0 | Compiled code, tcache 3 |
| --- | ---: | ---: |
| zf1 | 9,413,377,886 | 9,408,182,270 |
| rp2 (temporaries, before the merge) | 9,395,266,577 | 9,403,025,422 |
| rp3 (rp2 with the counted-loop rule) | 9,402,815,102 | 9,397,280,223 |
| rp4 | 9,401,904,000 | 9,402,391,279 |

Compiled code moves by up to 8 million between layouts of one shell too. The temporaries
take about 9 million (0.1%) off crypto's compiled code; the counted-loop rule changes nothing
there. I had read crypto +1.69% for the rule from whole-run counts that landed in different
states, and dropped the commit for a while because of it.

The same check on the earlier notes' crypto figures holds them: in compiled code the
counted-loop pass takes 554 million off (`--jit-no-counted` 10,241 million against 9,687
million on cnt7, both layouts within 5 million), and nz2 is 256 million under cnt7, against
the -253 million whole-run figure in the -0 note.

No engine file changed, so the interpreter rule does not apply.

## Tests and checks

- The am3 allocation golden (`AM3_ALLOCATION`) changes by the two spills, read before I
  updated it.
- Full check on rp3 (both commits, before the merge): `silk test` 155 passed; 93 baseline
  scripts agree at thresholds 1, 5, 60 and in both stress modes; differential, 8
  configurations x 1500 (seed 90001), and the intloop, numloop, elements, intops and writes
  flavours x 1500 (seed 91001): all agree; `gen_counted`, `gen_ranges`, `gen_watches`,
  `gen_calls` and `gen_arms`, 600 programs each (seed 44001): 0 failed; memcheck of t108,
  t114 and t115 in the dev shell, plain and both stress modes: 0 errors.
- On rp5 (the merged tree): `silk test` 155 passed; 95 baseline scripts agree in all five
  modes; differential, 8 configurations x 500 (seed 94001), and the intloop, numloop,
  elements, writes and throws flavours x 500 (seed 94501): all agree; `gen_counted` and
  `gen_ranges`, 300 programs each (seed 47001): 0 failed.
- After merging the branch (lane A's exit-only values in their home, `033d20eb`; shell rp6):
  the am3 allocation golden regenerated (8 to 6 spills against the branch's); `silk test`
  156 passed; 96 baseline scripts agree in all five modes; differential, 8 configurations x
  500 (seed 95001): 500 agree; `gen_counted`, 300 programs (seed 48001): 0 failed. am3 76.1
  an iteration; Richards code:opt 872,097,932 and function 9 207.1 an iteration.
