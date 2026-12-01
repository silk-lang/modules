# Step 0.5: do the front end's guards carry over to Step 1?

30 November 2026, 14:50 to 16:00 (America/Sao_Paulo). The plan's first risk
([`../../plan-2026-11-30.md`](../../plan-2026-11-30.md), section 7): slot moves and counts alone do not
explain Richards going from 1,445M optimized-code instructions to model A's 574M, and Step 1 assumes the
existing SSA front end carries over. This study reads the optimizer's real SSA and machine code for
Richards, DeltaBlue and Crypto's `am3`, counts what runs per loop iteration by SSA operation and by
guard, compares that with the hand-compiled target code, and predicts what Step 1's register backend
would execute.

## 1. Answer

**650M on Richards is not reachable with Step 1's backend alone.** On today's SSA a register backend
with uncounted frames (1b) predicts **876M** optimized-code instructions (841M to 912M over the
model's parameters), and **964M** with 10% spill code: the stop zone (above 800M). With the
temporary count templates (1a) it is 1,010M to 1,111M. Step 1 design section 10 expects about 700M
after increment 5b; the SSA does not support that without front-end work.

**With five front-end items (F1 to F5, section 6) the prediction is 675M** (648M to 701M), 742M with
10% spills: the gray zone. Adding one backend selection rule (F6, fused tag tests) gives **638M**
(612M to 665M), 702M with 10% spills. So the 650M pass needs F1 to F6 and a hot loop with almost no
spill code; the central expectation is 640M to 740M.

**The risk is confirmed and sized.** Of the 221 instructions per schedule-loop iteration between
today's code (353) and model A (132):

| Removed by | Per iteration | Over the run |
| --- | ---: | ---: |
| Values in registers (16-byte slot moves gone) | 91.0 | 389M |
| Uncounted frames (retain, release, the +1 of owned reads) | 29.7 | 127M |
| Other backend effects (no code for boxes and constants, fused compares and branches, fewer jumps and register moves) | 27.8 | 119M |
| **Step 1 backend alone, total** | **148.5** | **635M** |
| Front-end items F1 to F5 (constant globals, prototype watches, exotic tests, probed method reads, callee tests) | 47.0 | 201M |
| F6: tag test fused into the read | 8.6 | 37M |
| Left over model A (polls, overflow checks, store sequences, slot-pointer reloads, branch shapes) | 16.7 | 72M |

Slot moves and counts are 121 of the 221. The guards the model does not have are 47 more, and they
come from method calls (exotic-flag, prototype-watch and callee tests, cache probes) and from global
"constants" read as variables, not from shape or tag tests on data: those are the same set as the
model's.

**am3:** Step 1's backend alone executes 118 to 136 instructions per inner iteration against the
gate's 48.0 (1.25x of `kernels.c` KINDCHK=1, 38.4). With Step 1's own representation and hoisting
passes (design 5.3, 5.4) it is about 86. Reaching 48 takes range and truncation analysis for the
multiplies, load CSE, bounds-check hoisting over the counted loop and elements-pointer hoisting: about
48, at the line. Not reachable without front-end work.

**DeltaBlue:** the hot loop (`Plan.execute`) runs 749 instructions per iteration against V8's 20 to
21. It is decided by a polymorphic call the recompile left general (plus `jitGetField`, G2), not by
guards or slots. A register backend moves it to about 566; F1 to F6 to about 419. Step 1 cannot
change DeltaBlue's standing; the work is polymorphic inlining and site shapes.
Reproduced exactly on 1 December (section 5.1); at the branch head `14e650d` the loop runs 599 per
iteration, with the general call and its 191.7 of `jitGetField` unchanged.

## 2. What was run

Release JIT shell from `ece792f` (`build/x86_64-unknown-linux-gnu/release/silkjs-jit-shell`), no
build. `--jit-dump` already prints what this needs: `jit: optimized ssa` is the SSA after
`ssa_opt.pipeline` and `verify`, exactly what `backend.lowerOnFrame` receives (`x64_lower.silk`,
`lowerEntry`); `jit: optimized map` gives each SSA instruction's machine offset; `jit: optimized code
at` gives the bytes. The shape facts of `ssa_shapes.analyze` are not printed, but the machine code
shows them: a proven site has no test.

```sh
export SILKJS_PREPARSE_THREADS=0; S=build/x86_64-unknown-linux-gnu/release/silkjs-jit-shell
cd silkjs/modules/jit/prof/bench/fixed
taskset -c 2 valgrind --tool=callgrind --dump-instr=yes --callgrind-out-file=cg-richards.out \
  $S --jit-opt=20 --jit-threshold=20 --jit-dump --jit-stats x20-richards.js 2> cg-richards.err
# the same for x20-deltablue.js, and for am3.js: model/kernels.js up to timeIt, then
# crypto(200); crypto(1000)   (1,642,800 inner iterations)
python3 tools/opclass.py cg-richards.err cg-richards.out --iters 3830889 --region 8 --json r8.json
python3 tools/regmodel.py cg-richards.err r8.json [--counted]
python3 tools/frontend.py cg-richards.err r8.json [--alpha A --beta B --spill S]
```

Run totals: Richards 1,843M instructions, 1,511M in optimized code (the branch measured 1,445M; the
port is 4.6% worse). DeltaBlue 6,869M, 4,043M optimized. `am3.js` 520M, 477M optimized.

Tools (`tools/`):

- `opclass.py` splits optimized code by SSA instruction. An SSA instruction's executions are the
  count of its first machine instruction. Each executed machine instruction gets a role: frame move
  (an `[rsp]` operand: the 16-byte slots), heap move, register move, compare, branch, jump, count
  update, arithmetic. A conditional branch whose target never ran is a **check**; its kind comes from
  the compare in front of it: tag (`cmp tag, k` with k <= 16), shape (version compare), class (the
  object's exotic flag or an Array's class word), holder (a watched prototype's flag), callee,
  overflow (`jo`), bounds, count (the last-release test of `release`, the old-value test of a store),
  other (the compares inside an in-code cache probe).
- `regmodel.py` is the register lowering model of section 4; `frontend.py` applies F1 to F6 on top.
- `cclass.py` does the same role split for a C model's machine code (non-PIE build, callgrind).
- `richards_counters.py` adds counters to `model/richards.c` (results in `results/richards-model-A.txt`).
- `callers.py` sums a function's inclusive cost by the JIT call site that called it.
- `deltablue_loop.py` gives section 5's per-iteration split of `Plan.execute` in one run (follow-up
  U4): the loop region's own code, the inclusive cost of every call it makes by SSA instruction,
  and the general call split into the callee's code and the rest.

Iterations: Richards' schedule loop ran 4,268,800 times over 400 runs (counted in the model); 3,830,889
of them in function 9 (`runRichards` with `schedule()` and every task body inlined, 1,353.7M), the
first 41 runs in function 2 (`schedule` compiled alone, 144.9M). Per-iteration numbers below are
function 9's. Converting back to the run: total = per iteration x 4.277M (1,511.4M / 353.35), so the
650M gate is 152.0 per iteration and 800M is 187.0. Model A's loop (`schedule` and the four functions
clang kept out of line) is 132.45 per iteration, 565M over 4,268,800 iterations (the whole model
program is 574M).

## 3. Richards

Dumps: [`dumps/richards-schedule-loop.txt`](dumps/richards-schedule-loop.txt) (the loop head with
`cur.isHeldOrSuspended()` inlined, SSA and machine code, a counted store, a probed method read).
Full tables: [`results/richards-opclass.txt`](results/richards-opclass.txt).

### 3.1 Per-iteration counts, real SSA against model A

SSA operations executed per schedule-loop iteration, and what model A does for the same work
(`results/richards-model-A.txt`, counters over 400 runs):

| Class | Real SSA (per iteration) | Model A (per iteration) |
| --- | --- | --- |
| Field reads | `get.field` 15.32: data 10.50 (8.39 proven, 1.09 shape-tested, 1.02 tag- and shape-tested), copies 1.03, method reads 3.79 (0.45 of them probe the cache) | `gint` 4.57 + `gobj` 5.35 = 9.92 (0.75 read null); method reads are the shape check |
| Global variables | `get.var` 3.87 | 0 (constants) |
| Field stores | `put.field` 4.74 | `sint` 2.41 + `sobj` 2.33 = 4.74 |
| Elements | `get.elem` 0.40, `put.elem` 0.09 | 0.40 reads, 0.09 stores |
| Explicit guards | `unbox.i32` 5.37, `check.callee` 0.83, `check.shape` 0.62, `check.tag` 0.35, `equals` 0.95 | in the reads |
| Counts | `retain` 1.84, `release` 5.56 | +1 on 1.61 stores of an object, -1 test on 1.60 heap old values |
| Control | `branch` 6.67, `jump` 4.53 | about 13.4 conditional branches |
| Arithmetic | 3.43 (`and` 1.19, `ne` 1.00, `add` 0.57, `or` 0.44, `sub`, `sar`, `xor`) | about 5 instructions |
| Boxes, constants | `box.i32` 1.23, `const.i32` 0.23 | none |
| Calls | 0 (no call on the hot path) | clang's own calls into 4 outlined functions |
| Polls | 1.07 | 0 |

Machine instructions per iteration by role:

| Role | Real | Model A |
| --- | ---: | ---: |
| Frame-slot moves | 91.01 | 0.39 |
| Heap loads and stores | 75.49 | 46.60 |
| Register moves | 31.44 | 7.68 |
| Checks (compare + branch) | 70.15 | 30.78 |
| Other compares | 27.26 | 16.39 |
| Other conditional branches | 24.43 | 13.35 |
| Jumps | 9.82 | 5.58 |
| Count updates | 13.58 | 2.81 |
| Arithmetic | 10.17 | 5.09 |
| Calls, push, pop | 0.01 | 3.78 |
| **Total** | **353.35** | **132.45** |

Checks per iteration by kind (dynamic, each one a compare and a branch that never went the other way):

| Kind | Real | Model A |
| --- | ---: | ---: |
| Tag | 12.19 | 8.40 |
| Shape (version compare) | 6.52 | 4.21 (its task dispatch compares are taken branches, 1.64) |
| Count (last-release and store old-value tests) | 6.26 | (store tests are taken branches) |
| Exotic flag | 3.79 | 0 (its 0.49 class checks are the Array checks) |
| Prototype watch | 2.82 | 0 |
| Callee | 1.65 | 0 |
| Cache-probe compares | 1.36 | 0 |
| Overflow | 0.66 | 0 (the model has none) |
| Bounds | 0.40 | 0.40 |
| Other (null tests, state compares that never failed) | 0.01 | 1.90 |
| Total | 35.66 | 15.40 |

### 3.2 The guards the real SSA keeps that the model does not

Each tag test was traced to the instruction that produced its operand (through `retain` copies).

| Guard (per iteration) | Real | Model | Class | What removes it |
| --- | ---: | ---: | --- | --- |
| Tag tests of a value a field or element read just produced (`unbox.i32` 3.44, receiver of a read 3.83, `equals` 0.95, `check.tag` 0.35, `get.elem` 0.40, store 0.09) | 9.06 | 8.40 (9.92 in the source, one per read) | Required | F6 makes each one instruction cheaper |
| Tag tests of a block parameter | 0.25 | 0 | Existing passes once values are in registers | Step 1's narrowing and edge unboxing (design 5.4) |
| Tag tests of a global read: `unbox.i32` of `get.var` 1.93, the second test of `equals` against one 0.95 | 2.88 | 0 | New front-end work | F1 |
| Shape tests | 6.52 | 4.21 + 1.64 | Required, already the model's set | `ssa_shapes` does this today |
| Exotic-flag tests in method reads | 3.79 | 0 | New front-end work | F3 |
| Prototype-watch tests in method reads | 2.82 | 0 | New front-end work | F2 |
| Callee tests (`check.callee`, 2 compares each) | 1.65 | 0 | New front-end work (follows F4) | F5 |
| Cache-probe compares (0.45 reads of about 41 instructions) | 1.36 | 0 | New front-end work | F4 |
| Last-release tests of `release` | 4.66 | 0 | Step 1 (1b, `ssa_uncount`) | |
| Store old-value count tests | 1.60 | 1.60 | Required while stores count | |
| Overflow | 0.66 | 0 | Required (no range analysis; V8 keeps them too) | |
| Bounds | 0.40 | 0.40 | Required | |
| Polls | 1.07 | 0 | Required (V8 has its interrupt check) | |

Check hoisting out of the loop matters little on Richards: the loop's body works on `cur`, which
changes every iteration, and the invariant tests (the scheduler's shape, the watches) sit in inlined
bodies that do not run every iteration, so the hoist pass may not move them (a guard must dominate
every latch). `get.var` is not hoisted today for another reason: any `put.field` in the loop blocks it
(`ssa_opt_hoist.silk`: "a global is a property, so any store for `get.var`").

### 3.3 Lowering cost model

`regmodel.py` takes every SSA instruction that ran, with its measured machine code, and rewrites it the
way design section 6.9 lowers it:

- every value is in a register: frame-slot moves go; a compare against a slot becomes a compare
  against a register (kept); a load of an object pointer out of a slot becomes a register operand;
- uncounted frames (1b): `retain` and `release` go, and so does the owned read's `cmp tag, 6; ja;
  add [payload], 1`; stores keep their counts (old value test, `dec`, new value `inc`), as model A
  does. `--counted` (1a) keeps `retain` at 2.5 and `release` at 3;
- `box.*`, `const.i32`, `imm`: no code; a compare read only by a branch fuses into it (1); a branch on
  a bool is one `jcc`; a null or undefined test of an `optref` is `test` and `jcc` (2);
- register moves kept at ALPHA (0.5), jumps at BETA (0.5); SPILL (10%) on the result.

What that gives per execution (Richards):

| SSA op | Today | Register | Notes |
| --- | ---: | ---: | --- |
| `get.field`, proven slot | 6.0 | 3.0 | slots pointer, tag, payload |
| `get.field`, shape-tested | 9.3 | 6.2 | + shape pointer, version compare, `jne` |
| `get.field`, tag- and shape-tested | 11.0 | 8.2 | + `cmp tag, 6; jne` |
| `get.field`, method read (tag, exotic, shape, watch) | 13.0 | 11.5 | 12.3 for an owned read that materializes the closure |
| `get.field`, cache probe | 41 to 44 | 33 | hashes the version and atom in machine code |
| `get.field`, copy of an earlier read | 2.5 | 0 | |
| `put.field` | 12.4 | 10.1 | old tag, heap test, store, new heap test, counts |
| `get.var` | 5.1 | 2.6 | address, tag, payload |
| `unbox.i32` | 3.0 | 2.1 | `cmp tag, 7; jne` |
| `equals` | 12.0 | 7.5 | two tag tests, payload compare |
| `get.elem` | 19.4 | 14.4 | class, bounds, tag (no `check.array` hoisting on Richards) |
| `check.callee` | 5.0 | 4.5 | |
| `check.shape` | 4.0 | 3.0 | |
| `poll` | 3.0 | 3.0 | realm pointer from its home slot, `sub`, `jle` |
| `branch` | 4.0 | 2.2 | |
| `jump` | 3.2 | 0.4 | |
| `retain`, `release` | 2.8, 3.5 | 0 | 1b |
| `box.i32` | 5.0 | 0 | |

A check of the templates: costing model A's own operation counts with them (a read 4 to 5, a store
7 to 10, a shape check 3, an element access 12, plus its branches and arithmetic) gives about 135 per
iteration, against the 132.45 clang's code measures.

### 3.4 Prediction

| | Per iteration | Over the run |
| --- | ---: | ---: |
| Today | 353.35 | 1,511M |
| (i) Step 1 backend, 1b, on today's SSA | 204.83 (196.53 to 213.13) | 876M (841M to 912M) |
| (i) with 10% spills | 225.31 (up to 234.44) | 964M (up to 1,003M) |
| (i) 1a, counted, with 0% / 10% spills | 236.11 / 259.72 | 1,010M / 1,111M |
| (ii) + F1 to F5 | 157.81 (151.61 to 164.00) | 675M (648M to 701M) |
| (ii) + F1 to F5, 10% spills | 173.59 (up to 180.40) | 742M (up to 772M) |
| (ii) + F1 to F6 | 149.18 (142.98 to 155.37) | 638M (612M to 665M) |
| (ii) + F1 to F6, 10% spills | 164.09 (up to 170.91) | 702M (up to 731M) |
| Model A | 132.45 | 567M |
| Gate / stop | 152.0 / 187.0 | 650M / 800M |

Ranges are ALPHA = BETA = 0.25 to 0.75 (`results/richards-sensitivity.txt`). Savings per item, per
iteration (`results/richards-frontend.txt`): F1 15.51, F4 12.67, F2 8.45, F6 8.63, F3 6.68, F5 3.72.

What is left after F1 to F6, against the model: `get.field` 57.8 for 15.3 reads (method reads still
test the receiver's tag and shape, and every read reloads the slots pointer), `put.field` 47.9 for
4.7 stores, branches 14.9, polls 3.2. Step 2's in-cell slots remove the slots-pointer loads; they are
not Step 1's.

## 4. Crypto `am3`

Dump: [`dumps/am3-loop.txt`](dumps/am3-loop.txt) (SSA with counts, the loop's machine code, and
clang's 38-instruction loop). Today 290.4 instructions per inner iteration.

The reference: `kernels.c` ELEM=1, built with the evidence flags, is **38.4 instructions per inner
iteration with KINDCHK=1 and also with KINDCHK=0** (525,400,000 instructions for 13,690,000
iterations either way). clang folds the old-tag test of the store because the loop read the same
element as an Int a few instructions earlier. KINDCHK=1 only costs in `lin_solve` (44.4M to 49.3M).
So the gate's line is 1.25 x 38.4 = **48.0**.

What the loop does today: `i`, `j` and `c` travel the back edge as boxed values (seven block
arguments, six `box.i32` per iteration, three `unbox.i32` at the top); each element access tests the
array's tag and class word every iteration; each `mul` carries `jo` and a -0 test (`or`, `test`,
`jne`); shift counts go through `cl` with `rcx` saved and restored; the two reads of `this_array[i]`
are two reads.

| SSA op (per iteration) | Execs | Today | (i) register, today's SSA | Step 1 with its repr and hoisting | + front-end |
| --- | ---: | ---: | ---: | ---: | ---: |
| `unbox.i32` of `i`, `j`, `c` | 3.05 | 11.2 | 6.1 | 0 (edge unboxing) | 0 |
| `get.elem` x3 | 3.00 | 59.0 | 47.5 | 21 (`check.array` and `to.ref` hoisted) | 8 (CSE of `this_array[i]`, bounds hoisted, values pointer hoisted) |
| `put.elem` | 1.00 | 24.0 | 18.5 | 8 | 2 (old tag known Int, index shared) |
| `mul.i32` x4 | 4.00 | 40.6 | 25.6 | 22 | 7 (3 cannot overflow; no use sees -0) |
| `add.i32` x8 | 8.00 | 32.0 | 16.5 | 18 | 15.5 (`i + 1`, `j + 1` bounded) |
| `and`, `sar`, `shl` | 7.06 | 33.2 | 13.6 | 9 (immediate counts) | 9 |
| `box.i32`, `const.i32` | 9.05 | 39.1 | 0 | 0 | 0 |
| loop test (`sub`, `ge`, `branch`) | 3.06 | 12.9 | 4.1 | 4 | 2 |
| back edge (`jump`, 7 arguments) | 1.00 | 27.2 | 0.6 | 1 | 1 |
| `poll` | 0.97 | 2.9 | 2.9 | 3 | 3 |
| `retain`, `release` | 3.16 | 6.5 | 0 | 0 | 0 |
| per call (`arg`, `this`, `get.field`, `return`) | | 1.9 | 0.8 | 0.5 | 0.5 |
| **Total** | | **290.4** | **136.2** (149.8 with 10% spills; 118 from the templates) | **86.5** | **48** |

The front-end column needs: integer range analysis (`x & 0x3fff` is in [0, 16383], `x >> 14` of an
int32 is in [-131072, 131071], so three of the four products fit in int32), truncation analysis (every
use of a product is an `add` with an int that is never -0, or a bitwise op, so -0 is unobservable),
load CSE (no store between the two reads of `this_array[i]`), bounds-check hoisting over a counted
loop (`n` known on entry), elements-pointer hoisting (`put.elem` over an existing element does not
reallocate), and folding the store's old-tag test from the earlier read. clang does all of these on
the C model. Without them Step 1 lands at 1.8x to 2.8x of the gate's line.

## 5. DeltaBlue

Dump: [`dumps/deltablue-plan-execute.txt`](dumps/deltablue-plan-execute.txt) (Plan.execute and the
callee it calls most, SSA with counts, and V8's loop).

`Plan.execute` (function 26) was compiled three times; after two deopts the recompile kept the
`c.execute` read and the call general (`jit: kept general: 29`, `34`). Per loop iteration (4,046,603):

| Part | Per iteration |
| --- | ---: |
| Plan.execute's own code | 270.1 |
| `jitGetField` for the `c.execute` read (775.8M, `results/deltablue-jitGetField-callers.txt`) | 191.7 |
| The call: the callee's code (EqualityConstraint.execute with `output()`, `input()` inlined) | 259.8 |
| The call: stubs | 27.0 |
| **Total** | **748.6** |
| V8 TurboFan, the EqualityConstraint arm | 20 to 21 |

Inside the two functions, checks per iteration: tag 14.0, shape 11.0, exotic and Array class 7.0,
callee 8.0, cache-probe compares 12.9 (four method reads of `this.v.size`, `this.v.at`, `output`,
`input` that probe the cache, about 41 instructions each), count 5.0, watch 2.0, bounds 1, overflow 1.
V8's loop keeps a bounds test, a Smi test of the element, one map compare that picks the arm, the
interrupt check, and the `direction` compare; it does not test the maps of `v1` and `v2` or the
`value` field's type (field type tracking).

| | Per iteration |
| --- | ---: |
| Today | 749 |
| Step 1 backend on today's SSA (169.3 + 154.6, the helper, stubs and prologue unchanged) | about 566 |
| + F1 to F6 (89.9 + 86.4 + 242.4 unchanged) | about 419 |

Step 1 does not decide DeltaBlue. What does, in order: (D1) a recompile that widens a deopted method
site into a shape dispatch over the receivers seen and inlines each target, instead of leaving it
general (the branch at `d74b8e9` inlined both constraint kinds and ran 221 per iteration); (D2) G2,
the cached sites that miss into `jitGetField` (1,038M on the run, 15%); (D3) once the loop has no
call, the existing hoist pass moves `this.v`, `elms` and the length out; (D4) field type tracking to
drop the `v1`/`v2` shape tests V8 does not have. With D1 to D3 and F1 to F6 the loop would be a few
tens of instructions; that is Step 4's and Step 2's business more than Step 1's.

### 5.1 Reproduced, and the branch at `14e650d` (follow-up U4, 1 December 2026)

The verification of 30 November did not rerun this section. A fresh callgrind run of the same
`ece792f` release shell (sha256 `083afd90...4e0b35`, kept as `~/bin/sjs-u4-ece792f`), with the
section 2 command line on `x20-deltablue.js`, reproduces it exactly: the run is 6,868,160,829
instructions, 4,042.6M in optimized code; `opclass.py --region 29` and `--region 24` and
`callers.py ... jitGetField` print files identical to `results/deltablue-r29-opclass.txt`,
`results/deltablue-r24-opclass.txt` and `results/deltablue-jitGetField-callers.txt`. The loop ran
4,046,603 iterations again. `tools/deltablue_loop.py cg.err cg.out` gives the split in one step:

| Part, per iteration | `ece792f` (Step 0.5) | `ece792f`, rerun | `14e650d` (branch head, M3 and MF45) |
| --- | ---: | ---: | ---: |
| Plan.execute's own code (SSA map ranges, `opclass.py`) | 270.1 | 270.1 | 191.7 |
| the same with its out-of-line exit code | | 270.4 | 192.1 |
| `jitGetField` for the general `c.execute` read | 191.7 | 191.7 | 191.7 |
| the call: callee's code (EqualityConstraint.execute, function 27) | 259.8 | 259.8 | 187.7 |
| the call: stubs and the rest | 27.0 | 27.0 | 27.0 |
| the back edge's call into the engine (`js_libc_services`) | not counted | 0.6 | 0.6 |
| **Total** | **748.6** | **749.5** | **599.2** |

So the 749 holds: it is 748.6 by the four parts the section names and 749.5 counting everything
the loop region executes or calls. On the branch head the loop is 599 per iteration: increment
F45 (records from the site cache for probed method reads, F4, and callee tests folded after a
known read, F5) removed the cache-probe compares (6.0 per iteration in `Plan.execute`, 5.9 of 6.9
in the callee) and the callee tests (4.0 in each), and the probed reads became method reads with
a prototype-watch test (holder checks 2.0 to 4.0 in `Plan.execute`, 0 to 4.0 in the callee).
`get.field` in `Plan.execute` fell from 167.6 to 103.3 per iteration. The run is 6,083.4M instructions, 3,300.4M in optimized code.
What section 5 calls decisive is unchanged: `Plan.execute` is still compiled three times, its
`c.execute` read and call are still kept general (`jit: kept general: 29`, `34`), and
`jitGetField` from that one site is still 775,845,915 instructions (191.7 per iteration, 12.8% of
the whole run at `14e650d`). That is the figure G2 (increment 5a) is sized against.

## 6. What Step 1 must include

Front-end items, by size of saving on Richards:

| Item | Saving (Richards, per iteration / run) | Where | Kind of work |
| --- | --- | --- | --- |
| F1 constant globals: a `get.var` of a top-level binding no code writes after compilation becomes a constant under a binding dependency (or one guard hoisted to function entry); its `unbox.i32` and one tag test of `equals` against it go | 15.5 / 66M | `ssa_translate` or a new `ssa_consts` pass, engine binding watch | new front end + runtime dependency |
| F4 method reads with site shapes: a method read in an inlined body that has no recorded shapes (lowered as `cachedFieldSlot`, about 41 instructions) gets its receiver's shapes from feedback and becomes a tag and shape test | 12.7 / 54M | `jit_runtime` site shapes for inlined targets, `ssa_shapes` | front end and feedback; same family as G2 |
| F2 prototype watches as code dependencies: the `movabs; test [holder + roles], watched; je` per watched prototype in `knownShapes` goes; unwatching invalidates the code (lazy deopt at the next entry or poll) | 8.5 / 36M | `x64_backend.knownShapes` and its successor, engine watch path, Step 6 `Emitter.link` table | new runtime dependency |
| F3 ordinary objects by shape: the exotic-flag test in `knownArms` goes when an exotic object never shares a shape with an ordinary one (or the test becomes an explicit guard op that common values removes per object) | 6.7 / 29M | engine shape contract, or `ssa` guard op | engine contract or front end |
| F5 callee tests after known reads fold (`FACT_KNOWN`) | 3.7 / 16M | `ssa_shapes`, follows F4 | existing pass, extended |
| F6 (backend) tag tests of a fresh read compare the tag byte in memory | 8.6 / 37M | `x64_opt` templates | Step 1 instruction selection |

For `am3`, Step 1's own passes (narrowing and edge unboxing, `check.array` hoisting, immediate shift
counts) are necessary but give about 86; the gate needs range and truncation analysis, load CSE,
bounds hoisting over counted loops and elements-pointer hoisting on top (section 4). These belong in
Step 1's scope if the `am3` gate stays as written; otherwise the gate should be restated against
what Step 1 builds (about 2.2x of KINDCHK=1).

## 7. Limits of this estimate

- The register model rewrites measured machine code; it is not a backend. Its free parameters (kept
  register moves, kept jumps, spills) move Richards by +-8 per iteration and +-35M without spills.
  Spills are the largest unknown: the schedule loop has no call on its hot path, but a `value` takes
  two registers and the inlined bodies are long.
- F1 to F5 savings assume each item is complete on these sites. F4 assumes the sites have one
  receiver shape each; the dump shows a single callee per site.
- The C model has no polls, no overflow tests and constant globals; the gap of 16.7 per iteration
  left after F6 includes those.
- Richards per-iteration numbers are from function 9 (90% of the run's optimized code); function 2
  runs the same loop for the first 41 runs and is scaled with it.

## 8. Files

- `dumps/`: the trimmed dumps quoted above.
- `results/`: tool outputs (`*-opclass.txt` per SSA op and check kind; `*-register-*.txt`,
  `*-frontend.txt`, `richards-sensitivity.txt` the model; `richards-model-A.txt` the C model's roles,
  checks and operation counters; `deltablue-loop-*.txt` the split of section 5.1 at `ece792f` and
  `14e650d`, `deltablue-14e650d-*-opclass.txt` the branch head's two regions).
- `tools/`: the scripts; they need `pip install capstone` (5.0.7 here) and read the evidence pack's
  conventions (`--jit-dump` stderr plus callgrind `--dump-instr=yes`).
