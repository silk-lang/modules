# The backend's side of the gap, after the early stop (lane A, item 3)

2 December 2026, lane A, for Julia. The first Richards reading of increment 5b fired the early-stop
rule ([`../5b/README.md`](../5b/README.md): 1,045.4M optimized instructions with F1 to F6 merged,
above 800M), so 6N, 6R and 7 pause and the old path stays. Meanwhile this works on the backend
items that delete nothing: the gray-zone list of [`../../plan.md`](../../plan.md) 5.5 and design
section 12, in the order the reading pointed to: (a) spill placement, (b) register moves, (c)
slots pointers kept in registers, (d) branch shapes. Each item is a measured commit with a full
check, and stops when it stops paying.

**How it is measured.** The Richards x20 run under callgrind, as in the 5b readings:
`valgrind --tool=callgrind --dump-instr=yes $S --jit-opt=20 --jit-threshold=20 --jit-dump
--jit-stats x20-richards.js` from `modules/jit/prof/bench/fixed`, then
`2026-11-30-evidence/tools/breakdown.py` for the optimized code's total and
`step05/guards/tools/opclass.py ERR CG --iters 3830889 --region 8` for function 9 per
schedule-loop iteration. The tools in [`tools/`](tools/) split that further: `frames.py` (frame
moves by home slot and by instruction), `regmoves.py` (register moves by kind), `hot.py` (the
hottest instances of an operation with their machine code and counts), `opdiff.py` (two opclass
outputs, operation by operation). Readings on this machine equal the coordinator's to the
instruction: the MCD shell `d471964` reads 1,385,994,232 (323.3 an iteration), the M5b shell
`ca9b920` 1,045,446,230 (248.4), the third reading of the 5b note.

| | M5b `ca9b920` | after (b), first commit |
| --- | ---: | ---: |
| Richards optimized code over the run (`code:opt`) | 1,045.4M | 993.2M |
| whole run | 1,488.8M | 1,435.1M |
| JIT compiler | 315.6M | 315.3M |
| function 9, per schedule-loop iteration | 248.4 | 236.1 |
| of which register moves | 30.3 | 19.6 |
| of which frame moves | 24.5 | 24.5 |
| of which jumps | 10.6 | 8.9 |

Opclass files: [`opclass-richards-r8-ca9b920.txt`](opclass-richards-r8-ca9b920.txt),
[`opclass-richards-r8-b1.txt`](opclass-richards-r8-b1.txt).

## (a) Spill placement: measured, nothing lands

The 5b note read function 9's frame moves (24.5 an iteration) as mostly stores at definition of
loop values whose intervals cross the dispatch's fallback call (position 518 of function 9's
allocation, inside the loop), and design 12 proposes storing at the first hard safepoint on the
path instead. Split by slot and instruction (`tools/frames.py`), the 24.2 frame moves an
iteration are 16.5 loads and 7.7 stores:

- loads of values that live through the whole dispatch and were spilled in the segment after
  the call: v107 4.2, v4 3.8, v51 2.0 (both words), v65 1.0; the loop's back edge loads four of
  them into the registers the loop header expects, 3.4;
- the poll's realm word, 1.0;
- saves and restores around the out-of-line `jitDisplaced` leaf call of `put.field` (counted
  under `return`, the last instruction, by opclass), about 5;
- stores at definition, about 4, almost all of values that are also spilled for want of a
  register after the call.

So the stores the note attributed to the call are there because the same values are later spilled
under register pressure: about ten general registers are held through the whole dispatch by
eight values (v4, v51 a pair, v65, v88, v90, v105, v107, v108 a pair), and the allocator has no
splitting, so a value evicted once stays in memory to the end of its segment. Three changes were
measured on function 9 (dev shells, whose optimized code equals the release shell's):

1. **Store at the call, not at the definition** (a call stores what lives past it and no call
   that dominates it stored before): optimized code byte for byte the same on Richards
   (1,045,446,230), the compiler 7.8M more instructions; DeltaBlue's optimized code +0.003%.
   Every value that crosses the fallback call is also spilled, so it is stored at its definition
   anyway. Does not pay.
2. **Spill cost by the reads left, without dividing by the length left** (a value read in every
   arm of the dispatch no longer looks cheap because it lives long): 252.1 an iteration, worse.
3. **Cuts at reads** (a segment cut at a value's first read in each block, and after its last
   read in each block, the next piece hinted to the same register, a move where a piece starts):
   frame moves 23.8, but register moves +9 and more edge trampolines: 258.3 and 259.5 an
   iteration, worse.

None lands. The pressure is real; what would relieve it is fewer long values (the method values
of (b) below are two of the eight), not a different placement of the same spills.

## (b) Register moves, first commit

`tools/regmoves.py` splits the 30.3 register moves an iteration: most were not copies between
registers but constants written into registers, and three templates did work twice.

- **A known method read wrote its closure twice** (`knownArms`, `skipOrJoin`): the read's `value`
  got the closure in its payload register, then the `to.ref` that narrows it got the same
  closure again into the same register (its hint). `defineRef` now skips the second write when
  the ref's register is that payload register (its home slot, if it has one, is still
  written). 2.7 an iteration.
- **`equals` of two int32s** copied the tag word to a temporary, shifted and zero-extended it,
  compared, copied the payload to r11, compared, and jumped over the general path laid out in
  line. Now each tag byte is compared where it is (`cmp al, 7`, or the byte in memory), the
  payloads are compared with the one in a register first, and the general path (objects,
  booleans, null and undefined, then the helper) is out of line (`LATER_EQUALS_GENERAL`) and
  comes back with the flags set. Richards' hot `equals` went from 9 instructions to 5
  (3.8 an iteration), and the branches after it 3.0 an iteration less.
- **A keyed `put.field`** copied the object pointer into the temporary that then receives its
  slots pointer; it now loads the slots pointer through the object's own register
  (`mov r8, [rbx + 0x18]` for `mov r8, rbx; mov r8, [r8 + 0x18]`). 2.7 an iteration.

What remains of the register moves (19.6): known method reads that write the method's closure
(tag word and pointer) on every arm of a shape dispatch, 7.6 an iteration, for readers that are
only exit records and the dispatch's general call (handover below); `unbox.i32`'s 32-bit move
of its payload into itself, 1.9, which stays (an Int's payload is the low four bytes of the
payload word, and the upper four are not defined by the value layout); edge moves, 1.6;
`nonnull.ref` and `check.array` copying a pointer into their result's register while the
operand lives on, about 1.3.

Script [`t79`](../../../../modules/jit/tests/baseline/t79.js): equality of every kind in
optimized code (int32s with a constant on either side or in memory, objects, null and
undefined loosely and strictly, booleans, doubles, text), as values and as branch conditions,
and method calls through a shape dispatch over four shapes, then a fifth.

### Check (full level; no engine file changed), tree `b2` = this commit

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 130 passed, 0 failed |
| `baseline_scripts.py`, release shell | 78 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| memcheck, dev shell, `t79` at `--jit-opt=2 --jit-threshold=1`, plain, `--jit-opt-stress=3`, `--jit-reconcile-every-safepoint` | 0 errors in 3 runs, output equal to the interpreter's and node's |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20` | all print `done` |
| differential, the eight configurations, `--count 1500 --timeout 60`, seeds 80001 to 81500 | 1,500 agree; register backend in `opt` 9,671 compiles, `opt-eager` 14,751, `opt-stress` 19,852, `opt-reconcile` 14,755 |
| flavours `fields,method,protos,globals` (the templates changed), 500, seeds 81001 to 81500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 8,523 compiles |
| G3 | Splay +15.3% against M0, the same on the M5b shell before this work (below); every other benchmark within 5% |
| interpreter budget, `scripts/check.py` | not run: no engine file changed |

**G3, by instruction count.** Whole-process callgrind of the x20 runs (`--jit-stats`, the method
of `../m0/README.md`), this commit's release shell against M0's recorded counts; Splay and
EarleyBoyer also on the M5b shell `ca9b920`:

| benchmark | M0 | M5b `ca9b920` | this commit | against M0 |
| --- | ---: | ---: | ---: | ---: |
| richards | 1,763,213,080 | | 1,376,041,294 | -21.96% |
| deltablue | 6,684,639,785 | | 5,034,717,230 | -24.68% |
| crypto | 25,248,366,576 | | 13,967,771,583 | -44.68% |
| raytrace | 21,060,701,547 | | 21,779,182,389 | +3.41% |
| earley-boyer | 19,330,347,104 | 20,274,389,018 | 20,277,648,487 | +4.90% |
| regexp | 15,584,079,521 | | 15,745,848,824 | +1.04% |
| splay | 1,773,531,279 | 2,045,325,249 | 2,045,300,181 | +15.32% |
| navier-stokes | 14,016,951,582 | | 14,055,646,631 | +0.28% |

Splay is above G3's 5% and was before this work: the M5b shell reads the same 2,045.3M. The 5b
note measured Splay at +3.70% on `c110e4f`, before F2 merged, and noted that Splay's functions on
the register backend fell from 23 to 4 with F2 (not traced there). So the +15.3% came with F2's
merge, not with the backend changes here; it is reported to the coordinator as a G3 failure on
the branch as merged. EarleyBoyer stays just under the line (+4.90%, as at M5b's +4.88%).

## (d) Branch shapes, first commit: threading the joins of `||` and `&&`

`a || b` and `a && b` (Richards' `isHeldOrSuspended`, inlined into the scheduler's loop) end in a
join block whose parameter is the answer and whose branch tests it: the edge that tested `a`
passes `a` itself, the edge that computed `b` passes the fresh bool. The backend materialized
the answer on each way in (`sete; movzx`), moved it into the parameter and tested it again
(`test eax, eax; jne`), and the compare that made `b` could not fuse into a branch.

New pass `ssa_thread.silk`, last in `pipelineUncounted` (switch `--jit-no-thread`, PASS_THREAD):
for each edge into a block that has no code (only `inline.frame`) and ends in a branch on one of
its parameters, or in a jump to such a block, through at most eight blocks, forward edges only:

- an edge out of `branch c` that passes `c` there knows it (true on the first edge, false on
  the second) and goes straight to that branch's target for the value;
- a `jump` whose argument is what the instruction right before it computed becomes the branch
  itself, so the backend tests that instruction's flags (`equals`, the compares, `tag.is`,
  `is.callee`, `is.null` fuse into it).

An edge skips a block only when the block's parameters are used nowhere outside the blocks it
skips (instructions, edges, exit slots): the first version skipped a join whose parameter an
exit slot of a later block named (the || result held as a local), and the slot was left naming
a value no longer defined on the new path; t79's new section trapped in `fixSlots` on it before
the use check was added.

Measured on the branch after the F2 and 5b verifications (`6ac7902`; their fixes made
`check.deps` run 19.3 instructions an iteration in function 9 where it ran 2.5, handed to lane B):

| | branch head `6ac7902` | with (b), `0f8e53d` | with (d), this commit |
| --- | ---: | ---: | ---: |
| Richards optimized code | 1,115.4M | 1,063.2M | 1,036.1M |
| function 9, per schedule-loop iteration | 265.6 | 253.2 | 246.9 |

On function 9 `equals` (4.7) and `ne.i32` (3.0) go into the branches that read them; the branches
themselves cost 1.8 more, `unbox.i32` 0.65 less: 6.4 an iteration, 27.0M over the run. Files:
[`opclass-richards-r8-6ac7902.txt`](opclass-richards-r8-6ac7902.txt),
[`opclass-richards-r8-b1-6ac7902.txt`](opclass-richards-r8-b1-6ac7902.txt),
[`opclass-richards-r8-d1.txt`](opclass-richards-r8-d1.txt). Tests: `ssa_thread_tests` (an `||` and an `&&` whose value is
stored first: no branch tests a parameter afterwards; both fail with the pass off), and t79's
new section (`||` and `&&` joins as conditions and as values used after the join, with operands
of other kinds that take the exits).

### Check (full level; no engine file changed)

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 134 passed, 0 failed (2 new) |
| `baseline_scripts.py`, release shell | 81 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| memcheck, dev shell, `t79` at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 3 runs, output equal to the release shell's |
| the eight `x20-<bench>.js` | all print `done` |
| differential, the eight configurations, 1,500, seeds 84001 to 85500 | 1,500 agree; register backend in `opt` 9,882 compiles, `opt-eager` 15,031, `opt-stress` 20,452, `opt-reconcile` 15,034 |
| flavours `branch,intbranch,equality,tests,operators`, 500, seeds 85001 to 85500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree |
| G3 | every benchmark within 5% of M0 (below) |

**G3, by instruction count**, with M0's shell `~/bin/sjs-m0-025179d` run beside this commit's on
the same path in the same session (counts move with the benchmark file's path, 5a
verification):

| benchmark | M0 | this commit | change |
| --- | ---: | ---: | ---: |
| richards | 1,799,096,685 | 1,441,241,336 | -19.89% |
| deltablue | 6,730,565,469 | 5,019,427,536 | -25.42% |
| crypto | 25,123,057,250 | 13,979,599,119 | -44.36% |
| raytrace | 21,110,212,544 | 21,596,562,757 | +2.30% |
| earley-boyer | 19,389,686,361 | 20,277,986,869 | +4.58% |
| regexp | 15,947,794,240 | 15,745,854,820 | -1.27% |
| splay | 1,810,582,052 | 1,842,796,865 | +1.78% |
| navier-stokes | 14,052,878,128 | 14,055,646,812 | +0.02% |

Splay is back within the line: the F2 verification's fix (`501424b`) compiles the functions
that were refused before.

## Handovers

- **Lane B (front end), the method values of a shape dispatch.** In function 9, `v108 = get.field
  v107` is a known method read with four arms; each arm proves the callee and writes the arm's
  closure into v108's place (a pair, spilled: two `movabs` and two stores each time). v108's
  readers on an arm are the `is.callee` tests the arm already answered, `inline.frame` (no
  code) and the exit records of the inlined body; its only reader that runs is the general
  arm's fallback call. If the SSA gave each arm's readers the arm's closure as a constant (the
  exit records then name a constant, as they do for `imm`), the arms would write nothing, and
  two of the eight values that hold registers through the dispatch would go: 7.6 register
  moves and about 2.5 frame moves an iteration, about 43M over the run, plus what the freed
  registers save in (a)'s loads.
- **Lane B (F2, `ssa_consts`), repeated `check.deps`.** Since `501424b` (stores in inlined bodies
  end prototype watches) function 9 has 132 `check.deps` and runs 19.3 of their instructions an
  iteration (2.5 at M5b). The hot ones come in identical pairs with nothing between them that
  could end a watch (two `cmp byte [r12 + 0x11162], 0; jne` at bytecode 194, 2.0 an iteration
  each, and two at 159, 1.23 each). Dropping a `check.deps` that another dominates with no store,
  call or safepoint between them would take most of the 16.8 back (about 70M over the run).
