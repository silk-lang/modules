# Increment 3: the register backend's core on the integer subset (merge M3)

1 December 2026, lane A, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment 3.
Design: [`../../../designs-draft/step1-register-backend.md`](../../../designs-draft/step1-register-backend.md),
sections 3.5, 6 and 8; contract sections 1.1, 2.2.3 and 7; defaults items 4 and 5. Readings in
[`../m3/`](../m3/).

## What landed

- **Selection per function** (`x64_lower`): when `x64_opt.covers` lists every instruction of the
  translated form, the uncounted pipeline and the register backend; otherwise the counted
  pipeline and the slot backend. Covered: `arg`, `this`, `imm`, `const.i32`, `unbox.i32`,
  `box.i32`, `add`/`sub`/`mul.i32`, `cmp.i32`, `and`, `or`, `xor`, `shl`, `sar`, `not.i32`,
  `not.bool`, `branch`, `jump`, `return`, `poll` (and the counted form's `retain`/`release`,
  which the pipeline removes).
- **`x64_ra.silk`**: units (a `value` has a tag unit and a payload unit; constants, cells and
  boxes have none), hull intervals cut at hard safepoints, hints, fixed blocks, temporaries,
  spills to home slots valid from the definition on, a `value`'s two words spilled together,
  and `Assignment.print`. Positions follow a linear block order with each natural loop's blocks
  contiguous (decision 1).
- **`x64_moves.silk`**: parallel moves over registers, home slots, frame words, constants and
  argument cells.
- **`x64_safepoints.silk`**: `callOut` (link, call, unlink; the record's map), `callLeaf` (the
  `Leaf` enum: `Displaced`), map records (`MAP_REF`, `MAP_VALUE`, `MAP_OPTREF`, offsets from
  the safepoint block, equal maps once), `jitHeld` (moved from `jit_helpers`, which trapped on
  any linked frame before).
- **`x64_callsites.silk`**: step 4's 24-byte record; Step 1 fills `ret`, `pc`, `exit`, `map` and
  `flags` (`SITE_OUT`).
- **`x64_opt.silk`, `x64_opt_numbers.silk`**: `lowerOptimized`, `covers`, the `needs` table and
  the templates. The frame of contract 1.1 from the first template: the safepoint block is the
  record's `site`/`link`; below the baseline frame from rsp: the outgoing area (empty yet), the
  realm word, a status word, the home slots. A poll's slow path is a soft safepoint (D21's order:
  homes, pins, link, call, unlink, unpins, restore).
- **Exits**: kinds 11 to 16 as the plan proposed, and 17 `ENTRY_ARGUMENT` (decision 3); the
  dump is 16 general and 16 double words by register number; `jitFrameExit` follows contract
  2.2.3 with the slots (a), the native frame's identity fill (defaults item 4) and (b) empty.
- **Flags and checks**: `--jit-opt-stress=N`, `--jit-reconcile-every-safepoint`, `--jit-stats`
  `optimized-register`/`optimized-slots`, `--jit-dump` prints the backend, the `jit: repr` line
  and the allocation; differential configurations `opt-stress` and `opt-reconcile`;
  `baseline_scripts.py` runs every script in both modes too.
- **`asm_x64.data32Delta`** (data that names a label relative to another, measured after jumps
  shrink), for the call-site records. No new instruction encoding was needed.
- **Engine** (`js_vm.silk`): the poll service reconciles when its count is 1, what
  `--jit-reconcile-every-safepoint` asks. No struct field.

## Checks (full level), on `wt/laneA` at `aca835f`

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 115 passed, 0 failed (106 before; 9 new) |
| `scripts/check.py --skip-bench` (engine files changed) | all checks passed |
| `baseline_scripts.py`, release shell | 49 scripts at thresholds 1, 5, 60, and with `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint`: all agree (also on the dev shell) |
| differential `plain,observed,baseline,baseline-eager,opt,opt-eager,opt-stress,opt-reconcile`, `--count 1500 --timeout 60`, seeds 1 to 1500 | 1500 agree, 0 mismatch; register backend in `opt` 537 functions, `opt-eager` 562, `opt-stress` 511, `opt-reconcile` 562 |
| flavours `intloop,intnest,intbranch,intops,counters`, 500 programs, seeds 5001 to 5500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree, 0 mismatch; 916 functions on the register backend in `opt` |
| memcheck, dev shell, `t1` to `t20` at `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3` and `--jit-reconcile-every-safepoint` (60 runs; the increment adds no script) | 0 errors in every run |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| `optimized-register` on the x20 runs | Crypto 1, DeltaBlue 4, EarleyBoyer 1, the others 0 |
| interpreter budget | within 0.5% on all eight (below) |
| G3 | no benchmark slower than M0 by more than 5% (below) |

## Numbers

**The register model's first test** (memo, verification note): three integer kernels (a
bit-mixing loop with five carried values, a nested triangle sum, a Collatz count;
`../m3/kernels.js`) allocate with no spill (`x64_ra_tests.integerKernelsSpillNothing`), and the
sum loop's golden allocation has no spill and no move on its back edge. Under callgrind, the
kernels' optimized code runs 297.7M instructions against 597.6M on the M0 shell (-50.2%); frame
and spill moves fall from 270.2M (45.2%) to 13.7M (4.6%), and those 13.7M are the poll's load of
the realm word, one per back edge. The sum loop's body is ten instructions: two `add`/`jo`
pairs, the compare and branch, the poll's three, the back edge's `jmp`.

**Interpreter budget** (`v8bench.py --instructions`, measurement lock, both slots held):

| benchmark | de946cf | M0 | M1E | M3 (`aca835f`) | M3 / de946cf |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 515,947,382 | 514,987,656 | 514,987,560 | 514,987,341 | -0.19% |
| deltablue | 730,285,611 | 706,450,616 | 707,947,944 | 707,915,583 | -3.06% |
| crypto | 3,159,980,783 | 3,165,665,434 | 3,164,571,649 | 3,165,052,449 | +0.16% |
| raytrace | 1,051,615,042 | 1,048,102,597 | 1,048,928,535 | 1,047,699,252 | -0.37% |
| earley-boyer | 1,072,570,860 | 1,076,017,442 | 1,076,139,600 | 1,075,956,138 | +0.32% |
| regexp | 1,165,552,001 | 1,167,774,033 | 1,168,132,033 | 1,167,691,219 | +0.19% |
| splay | 1,080,417,238 | 1,084,410,284 | 1,084,456,760 | 1,084,402,844 | +0.37% |
| navier-stokes | 1,138,502,156 | 1,140,544,887 | 1,140,545,102 | 1,140,544,790 | +0.18% |

**G3** (optimizer CPU of the x20 runs, `engines.py --rounds 15 --cpu 1`, M0 and M3 shells
interleaved in one session; `../m3/g3-x20-opt-cpu.json`), median ms:

| benchmark | M0 this session | M3 | M3 / M0 | M0 pooled reference |
| --- | ---: | ---: | ---: | ---: |
| richards | 151.7 | 151.3 | 1.00 | 162.0 |
| deltablue | 736.3 | 723.7 | 0.98 | 761.9 |
| crypto | 1,955.5 | 1,890.3 | 0.97 | 1,968.9 |
| raytrace | 2,251.6 | 2,160.0 | 0.96 | 2,493.5 |
| earley-boyer | 2,179.8 | 2,157.1 | 0.99 | 2,165.2 |
| regexp | 1,742.1 | 1,755.1 | 1.01 | 1,759.3 |
| splay | 410.5 | 410.1 | 1.00 | 377.4 |
| navier-stokes | 1,083.5 | 1,055.2 | 0.97 | 1,183.1 |

Splay reads 8.7% above the pooled reference, and the M0 shell in the same session reads the
same. Under callgrind M3's x20 Splay is 1,776.3M instructions against M0's 1,773.5M (+0.16%):
the host, not the code (M0's rule: a G3 reading above 5% counts once callgrind confirms it).

**Compile cost** against M0 (`../m3/compile-cost.json`, 15 pinned runs each under the lock;
JIT compiler instructions by callgrind, `../m3/breakdown-*`):

| | Richards M0 | Richards M3 | DeltaBlue M0 | DeltaBlue M3 |
| --- | ---: | ---: | ---: | ---: |
| compile time, ms (median) | 22.3 | 22.8 | 53.7 | 56.4 |
| backend, ms | 8.5 | 8.4 | 16.3 | 17.2 |
| JIT compiler instructions | 198.8M | 202.9M (+2.0%) | 1,050.7M | 1,065.2M (+1.4%) |
| optimized code bytes | 389,120 | 406,126 (+4.4%) | 1,165,310 | 1,231,119 (+5.6%) |
| functions on the register backend | | 0 | | 4 |
| optimized code instructions | 1,513.1M | 1,513.1M | 4,028.0M | 4,027.7M |

Well inside the 30% the plan allows. The code grows because the shared exit stub now dumps
every register by number (26 stores more per function, cold); Richards' optimized code runs
exactly as many instructions as at M0.

## Decisions, and why

1. **A linear block order with each loop's blocks together** (`x64_ra.Order`). Reverse postorder
   put a loop's exit block among the loop's blocks, so hull intervals made every value live
   around the loop live over the exit block too; the first integer kernel tested spilled and
   reloaded on its back edge. Moving the blocks a loop does not contain after its last block
   (until no loop has any) keeps hull intervals and fixes it without lifetime holes; the code
   is laid out in the same order. Loop depths for the spill weights come from the natural loops.
2. **The shared files take what they need, not the slot backend's Emitter.** `x64_frame` works
   on an `Assembler` and a `Frame` (plan, symbols, labels); `x64_exits` on the entries each
   backend computes and the ways each exit is left. Each backend names the frame's external
   code by its own symbols (positional for the slot backend, link table symbols for the register
   backend), so `x64_opt` never emits a positional symbol. `frameInto` and the slot backend's poll
   tails, which read its value slots, moved back into `x64_backend.silk`.
3. **`ENTRY_ARGUMENT` (17)**, beyond the plan's 11 to 16: an `arg` read in place has no frame slot
   or register an exit could name, and the frame's argument cells sit behind
   `StackFrame.arguments`, not at a fixed frame offset. Only a function that never writes its
   argument cells reads them in place (`argumentSlots` 0), so no exit writes a cell another
   entry of the same record still reads. `ENTRY_TAGGED_PAYLOAD` takes a constant payload
   (register field 255) for the `imm` values exits name: every dead local is `imm undefined`.
   Step 3's kinds now start at 18 (plan.md and design 6.7 say so).
4. **The common exit stub takes the record in r11** and dumps every general and double register
   by number, so the register backend may allocate rax, rcx and the rest; how an exit was left
   is the stub entry (deopt, declined) or ecx, which only code whose record names no register
   uses (a poll's exit names home slots: its slow path stored every live value there). The slot
   backend's register operands became machine numbers; one dump format serves both, as the
   plan's increment 7 would otherwise have had to delete a second one.
5. **Call-site record offsets are from the record itself**: Step 1 has no code index to find a
   code's start from a block's `site`; step 4's index converts them. `asm_x64.data32Delta` writes
   them measured on the finished code.
6. **`--jit-reconcile-every-safepoint` makes every poll a safepoint**: the slow path re-arms the
   realm's counter at 1 and asks the poll service for a reconcile (count 1). With the poll as the
   only safepoint until 5b, reconciling only when the counter ran out would test almost nothing.
   The interpreter polls on every back edge in this mode too; it is a stress mode.
7. **A `value`'s two words are spilled together**: an exit names a pair in two registers or in
   its home slot; no entry kind takes one word of each.
8. **`callLeaf` saves the live caller-saved registers to a save area the caller names**; the only
   leaf call this increment makes (an unpin's `jitDisplaced`) runs in a slow path where nothing
   is live in a register, so it saves none.
9. **The calls test reads `x64_opt.silk` and `x64_opt_numbers.silk`** for the assembler's call
   forms, `engineCall` and `helperOffset`: none may appear (D5).

## Open items found

- The non-in-place `add`/`sub` computes in r11 and moves the result: 18% of the kernels'
  optimized instructions are register moves. A three-operand `lea` for an add that cannot
  overflow, or the in-place form for more operand placements, is the obvious next cut; it
  belongs with the first gate readings (5b), not here.
- Richards and RayTrace have no function on the register backend yet (objects come in 5a).
