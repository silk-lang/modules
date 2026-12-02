# Products whose sign of zero nothing reads (`zero`)

2 December 2026, lane B (remote machine), for Julia. Item 2 of the coordinator's am3 list:
drop the -0 test of an `i32` product when nothing after it can tell -0 from +0, reading the
bytecode's uses after each exit. Design: the step 1 register backend design, section 5.9
(new). Commit `6e2213e2`.

## What was wrong

An `i32` multiply in the optimized code tested two things: overflow, and a zero result from
a negative operand (the result must then be the double -0). am3 multiplies four times an
iteration. After the counted-loop pass, three of those products kept both tests (a `jo`,
then a compare and a jump for zero), although am3 only masks, shifts and adds the products. A sum with an
`Int` turns -0 into +0, and a mask or a shift ignores the sign, so the -0 test can never
change what the program prints.

## What changed

- **The range pass splits the two tests.** When the range of a product fits in 32 bits but
  may be -0, `ssa_range` marks it `MUL_ZERO_ONLY` (no overflow test). `mul.i32` now has four
  kinds: both tests, `I32_PROVEN` (neither), `MUL_ZERO_ONLY` and `MUL_OVERFLOW_ONLY`. The
  lowering (`x64_opt_numbers`) emits `jo` only when the overflow test is kept, and stops
  after it when only that test is kept. The SSA printer shows `zero.only` and
  `overflow.only`; the verifier allows the two new kinds only in the uncounted form.
- **`ssa_zero.truncate`** (new pass, `jit/src/ssa_zero.silk`). It runs after `counted`,
  behind `PASS_ZERO`; the shell switch `--jit-no-zero` turns it off. It takes up to 64
  products that still have a -0 test, and finds for each the values that may carry its -0:
  the product itself, a sum only if both operands may, a difference if the left one may,
  another product, and block parameters through edge arguments. Then it looks for any
  reader:
  - an operation other than integer arithmetic, bitwise operations, shifts and compares
    (an index into `get.elem` or `put.elem` does not read the sign either);
  - an exit. A local, an argument slot or a frame of an inlined call reads the sign, since
    the interpreter or the debugger may see it. On an exit that only guards name, stack
    slots are followed through the bytecode from the exit's pc: an abstract stack, forked
    at branches, up to 256 steps a path. Integer arithmetic carries the taint, signless
    operations and `add_imm`, `inc` and `dec` clear it, and `return`, a call, a store, a
    division or any opcode not modelled reads it. A function with a `catch`, `gosub` or
    `ret` gets no stack walk, so all its slots read.

  A product with no reader loses its -0 test: `MUL_ZERO_ONLY` becomes `I32_PROVEN` and loses
  its exit, a product with both tests becomes `MUL_OVERFLOW_ONLY`. The pass then compacts
  and simplifies the function.

## Decisions

- **Locals in exits always read.** In am3, `xh*l` and `h*xl` make `m`, a local the poll and
  later guards name. The interpreter does not read `m` again before it is stored, but the
  debugger can show the frame after an exit, so these two products keep their -0 test. Only
  the operand stack, which the debugger cannot see, is followed through the bytecode.
- **A bounded walk, not a dataflow over the whole bytecode.** Each exit's walk stops at 256
  steps and treats a stop as a read. Exits in loops reach the taint's last use within a few
  instructions in every kernel I looked at, and an unbounded walk would need a fixed point
  over stack shapes the bytecode does not promise.
- **The range part is not behind `--jit-no-zero`.** It is part of the range pass, whose
  result was a weaker test than it could prove. The switch measures the new pass alone.

## Measurements

am3 as in the counted-loop note: `--jit-opt=20 --jit-threshold=20`, 1,642,800 inner
iterations, region 0.

| Shell | am3 per iteration | `mul.i32` per iteration |
| --- | ---: | ---: |
| cnt7 (before this change) | 81.0 | 18.26 |
| nz2 with `--jit-no-zero` (the range part only) | 79.0 | 16.26 |
| nz2 | 76.3 | 13.64 |

The two products that cannot overflow lose their `jo` (2.0). `xh*h` keeps its overflow test
and loses its -0 test (a compare and a jump, 2.6 instructions with the moves around them).
The checks left in the loop: 4.11 overflow tests of `add.i32`, 1.00 of `xh*h`, 2.00 tag
tests of the elements read, and the -0 tests of `xh*l` and `h*xl`.

Richards: function 9 219.9 an iteration and code:opt (`breakdown.py`) 924,167,311, both as on
cnt7 (it multiplies nothing).

G3 (callgrind, eight benchmarks at x20), nz2 against cnt7:

| Benchmark | cnt7 | nz2 | Change |
| --- | ---: | ---: | ---: |
| richards | 1,260,698,419 | 1,260,748,150 | +0.00% |
| deltablue | 4,973,198,087 | 4,975,012,558 | +0.04% |
| crypto | 12,235,795,475 | 11,982,182,478 | -2.07% |
| raytrace | 21,550,862,579 | 21,552,076,498 | +0.01% |
| earley-boyer | 20,233,620,751 | 20,233,645,900 | +0.00% |
| regexp | 15,104,101,645 | 15,104,439,983 | +0.00% |
| splay | 1,806,066,650 | 1,806,072,371 | +0.00% |
| navier-stokes | 14,017,831,734 | 14,017,831,162 | -0.00% |

I have not traced deltablue's +1.8 million (0.04%). Its optimized code has no hot product,
so the likely cause is the pass's own work at compile time. No engine file changed, so the interpreter rule
does not apply.

## Tests and checks

- `ssa_tests.uncountedProductsWithoutZeroTests` (new): of a kernel's products, the ones read
  only by a mask, a shift, a compare or an index lose their -0 test, and the ones returned or
  kept in a local keep it.
- The am3 golden (`U_AM3`) and the allocation golden (`AM3_ALLOCATION`) were updated after
  I read their diffs: the product kinds, and constants the simplify run merges.
- `tests/baseline/t113.js` (new): looped kernels whose products are read only by a mask, a
  shift, a compare, an index, a sum with an `Int`, and one that overflows; then products read
  by a return, a division, `Object.is`, a store, a sum with a double and a kept local; then
  differences, carried values, products of products, all run on inputs that make -0 and
  printed through their sign.
- Results on this change (shell nz2, on `fd3aa909`):
  - `silk test` in jit: 154 passed, 0 failed.
  - baseline scripts: 89 scripts agree at thresholds 1, 5, 60 and in both stress modes.
  - differential, 8 configurations x 1500 (seed 86001): 1500 agree.
  - flavours intloop, numloop, elements, intops, conversions x 1500 (seed 87001): 1500 agree.
  - `gen_ranges`, `gen_watches`, `gen_calls`, `gen_arms`, 600 programs each (seed 42001):
    0 failed.
  - memcheck of t113 in the dev shell, plain and both stress modes: 0 errors.
- After merging the branch (`7e731427`, lane A's shared check registers and the held mode;
  shell nz3): `silk test` 155 passed; 93 baseline scripts agree in all five modes;
  differential, 8 configurations x 500 (seed 88001): 499 agree, and seed 88388 differs on
  time only (a regexp that backtracks for 40 to 60 seconds in every mode, against the
  script's 60-second limit, on a loaded machine; run alone, the interpreter, baseline and the
  optimizer print the same); the int and element flavours x 500 (seed 89001): 500 agree;
  `gen_ranges` and `gen_counted`, 300 programs each (seed 43001): 0 failed. am3 76.2 an
  iteration on the merged tree.

## Verification

A separate session checked `6e2213e2` and found one bug. The bytecode walk treated `throw`
as dropping the stack, so a tainted value on top went unread although the catch reads it. In
`throw a * b + o.x`, with `o.x` a double -0, the exit at the add left the sum on the stack, and
the optimized code threw +0 where the interpreter throws -0. Fixed in the commit after it:
`throw` reads its operand as `return` does (`throw_error` pops nothing), and t113 has the case.

Its other probes agreed with the interpreter and with `--jit-no-zero` at thresholds 1, 5, 20
and 60 and in both stress modes:
- exits into a return or a division, `Object.is`, `Math` functions, stores and literals, string
  conversion, compares, `typeof`, switches and the logical operators;
- `arguments`, closures, try/catch and try/finally, compound stores, generators and for-in;
- sums carried around a back edge.

It also reviewed the shuffles of `shuffleOf`, the exit slot layout, the lowering of both
single-test kinds and the range proof behind `zero.only`, and found nothing else. It added
`tests/baseline/t116.js` (62 kernels, 38 single-test products under `--jit-dump`), commit
`a367aafb`.

After the fix (shell zf1, on `a367aafb`): `silk test` 155 passed; 95 baseline scripts agree in
all five modes; the int, number, conversion, throw and catch flavours x 500 (seed 93001):
500 agree; `gen_ranges` 300 programs (seed 45001): 0 failed; am3 76.2.
