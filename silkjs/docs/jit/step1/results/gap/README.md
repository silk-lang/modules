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
operand lives on, about 1.3 (done in the second commit, below).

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

## (c) Slots pointers kept in registers

A keyed `get.field` or `put.field` loaded its object's slot list (`mov reg, [obj + 0x18]`) every
time, even when the access before it had just loaded the same list. In function 9 on the branch
head after (d) (`50baf8c`) that was 22.5 loads at offset 0x18 an iteration, of which about 3 are
reads of a slot's payload at that offset and 19.4 loads of a slot list; 16.3 field accesses an
iteration follow an access to the same object in the same block with no call between, the upper
bound of what keeping the list could save.

**What changed.** A new operation `slots a` (`Op.Slots`, of a new type `slots`) gives the list of
the ref `a` an SSA value, and every keyed field access of the uncounted form reads its slot
through one, named in a new instruction field `Inst.slots`. New pass `ssa_slots.silk`, last in
`pipelineUncounted`, places them: walking the blocks in order, a keyed access reuses the `slots`
value of an earlier access whose object has the same root (`ssa.objectRoot`, through `to.ref`,
`to.optref`, `nonnull.ref`, `check.array` and the boxes), and gets its own, placed right before
it, otherwise. Every instruction between the two must be one that cannot move any slot list:
arithmetic, constants, boxes and narrowings, tag, shape, callee and dependency guards,
`inline.frame`, an owned variable cell's read, and field accesses that have no helper (keyed, a
site's recorded shapes that never left, a known method's read). Anything else ends all the lists
held, for every object at once, so two values that may be one object need no care: calls, polls,
`equals` (its helper is on the general path), element accesses, a store that may add a property,
a read that may take its helper. A block starts with the lists that every block it is entered
from leaves held, the same value from each; a loop header starts with none. At most four lists
are held at a time. The templates take the operand for granted: `get.field` and `put.field` in
their keyed form read the slot through the list's register (or its spill slot) and trap if the
operand is missing, or present on another form. With `--jit-no-slots` (PASS_SLOTS) each keyed
access gets its own `slots` right before it.

Decisions:

- **A field of its own, not `b` or `k`.** `get.field` leaves `b` free, but `put.field` uses `a`
  and `b`, and its `k` is the counted form's flag, while every pass reads operands by the
  operation (`readsA`, `readsB`, `readsK`). A named field keeps each reader explicit and the
  counted form untouched (the verifier rejects it there). It makes an instruction 48 bytes
  instead of 44, which costs the compiler on its own: a build of `50baf8c` with only the field
  added reads Crypto's compiler at 2,060.1M against 2,049.5M (+0.5%).
- **A type of its own, not `ref`.** A ref is held by the stack map scan; a slot list is no cell.
  Hull intervals can make a `slots` value look live across a safepoint in a block laid out
  between its definition and its use; it is then left out of the map, as an `i32` is, which is
  right since no path that uses it crosses one.
- **The facts the pass needs come from `ssa_shapes`.** The first loop of `analyze` (keys, recorded
  shapes, FACT_HEDGED, FACT_KNOWN, atoms, adds) is now `ssa_shapes.forms`, and whether a field
  access may call its helper is `Shapes.calls`, which the backend's needs and the pass both use,
  so the two cannot disagree. `keyedRead` became `keyedAccess` (reads and stores).
- **Nothing runs after the pass.** `ssa_simplify` would merge two `slots` of one object without
  seeing what moved the list between them.
- **`loadValue` writes last the word whose register is the base.** The slot list now dies at the
  read, so the read's tag word can land in the list's own register.
- **The repr line does not count `slots` values**: they stand for no value of the program.
- **No block parameters at joins.** Where the blocks before a join each hold the object's list in
  a different value, the join loads it again (below).

**Measured** (release shells, the method above):

| | head after (d), `50baf8c` | first version | this commit |
| --- | ---: | ---: | ---: |
| Richards optimized code over the run (`code:opt`) | 1,036.1M | 1,009.1M | 1,006.9M |
| whole run (with `--jit-dump`) | 1,506.8M | | 1,498.4M |
| JIT compiler (with `--jit-dump`) | 341.6M | | 358.6M |
| function 9, per schedule-loop iteration | 246.9 | 240.3 | 239.8 |
| of which slot list loads | 19.4 | 12.8 | 11.6 |
| of which heap moves (the loads above among them) | 77.0 | 70.3 | 69.2 |
| of which frame moves | 24.5 | 24.8 | 25.5 |

The first version (dev shell, same optimized code) shared a list within a block and into a block
with one way in, and took every field access that is not keyed for one that ends the lists; the
commit adds the joins and the field accesses without a helper. Holding two or eight lists at a
time instead of four reads 239.9 and 239.8. Opclass file:
[`opclass-richards-r8-c1.txt`](opclass-richards-r8-c1.txt).

So it bought 7.8 slot list loads an iteration of the 16.3 the bound suggested, 7.1 instructions
net (the lists that now live longer cost about one frame move), 29.3M of optimized code over the
run. Of the 11.6 loads left:

- 4.2 at joins whose blocks before do not hold the same list. At bytecode 194 (1.0) both blocks
  before loaded v4's list, each its own, which a block parameter of type `slots` could carry;
  the others follow the dispatch, whose general arm calls, or an `equals` (its helper ends the
  lists).
- 3.4 at an object's first keyed access after a known method read of it (`v73` at bytecode 2 of
  frame 2, `v92` of frame 3): the known read tests the shape and loads no list, so there is none
  to reuse, though the bound counts them.
- 3.0 at the start of a block entered with nothing: the loop header (v4's list, 1.0, entered by
  the back edge) and objects read there for the first time.
- 0.9 after reads that may take their helper, 0.3 after element reads. An element read of a
  checked fast Array has no helper and could keep the lists (0.3).

The compiler pays for the new instructions (Richards' function 9 gets 106 `slots`) and for the
pass's `forms` and compaction: Crypto, DeltaBlue and Splay come out 0.2% slower in G3 than (d)
was, Richards 0.7% and RayTrace 0.1% faster.

### Check (full level; no engine file changed)

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | pass, no warnings |
| `silk test --timeout 900` in `jit` | 137 passed, 0 failed (3 new: `ssa_slots_tests`; the uncounted texts of `ssa_tests` and the am3 allocation of `x64_ra_tests` now show the `slots` values, the allocation with the same homes and spills) |
| `baseline_scripts.py`, release shell | 82 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| memcheck, dev shell, `t102` at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 3 runs, output equal to the release shell's and node's |
| the eight `x20-<bench>.js` | all print `done` |
| differential, the eight configurations, 1,500, seeds 86001 to 87500 | 1,500 agree; register backend in `opt` 9,469 compiles, `opt-eager` 14,660, `opt-stress` 19,940, `opt-reconcile` 14,656 |
| flavours `fields,method,protos,aliases,hoists`, 500, seeds 87001 to 87500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 6,010 compiles |
| G3 | every benchmark within 5% of M0 (below) |
| interpreter budget, `scripts/check.py` | not run: no engine file changed |

Script [`t102`](../../../../modules/jit/tests/baseline/t102.js): keyed reads and stores of one
object with, between them, properties added to the same object through another name (which grows
and reallocates its slot list) in line and in a called function, a setter and a getter that add
properties, an element store, a join whose arms both read the object, and a loop that adds every
fourth turn. Tests: `ssa_slots_tests` (one list serves reads and a store across a branch and its
join; a call between, or an add to another object that may be the same one, makes the next access
load its own; every keyed access and no other has the operand).

**G3, by instruction count**, M0's shell `~/bin/sjs-m0-025179d` run beside this commit's on the
same path in the same session; (d)'s column is from its own session:

| benchmark | M0 | (d) `50baf8c` | this commit | against M0 | against (d) |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 1,799,104,677 | 1,441,241,336 | 1,431,159,928 | -20.45% | -0.70% |
| deltablue | 6,731,993,439 | 5,019,427,536 | 5,028,457,923 | -25.31% | +0.18% |
| crypto | 25,289,744,767 | 13,979,599,119 | 14,013,197,136 | -44.59% | +0.24% |
| raytrace | 21,115,632,327 | 21,596,562,757 | 21,572,285,932 | +2.16% | -0.11% |
| earley-boyer | 19,389,694,366 | 20,277,986,869 | 20,278,492,821 | +4.58% | +0.00% |
| regexp | 15,625,587,528 | 15,745,854,820 | 15,748,172,393 | +0.78% | +0.01% |
| splay | 1,810,591,080 | 1,842,796,865 | 1,845,715,780 | +1.94% | +0.16% |
| navier-stokes | 14,052,886,093 | 14,055,646,812 | 14,055,648,911 | +0.02% | +0.00% |

Read side by side in this session with `--jit-dump` (`code:opt`, JIT compiler): DeltaBlue
3,146.6M and 683.9M on `50baf8c`, 3,143.7M and 694.8M with this commit; Crypto 6,983.2M and
2,049.5M, 6,988.6M and 2,076.6M (in Crypto's `am3` the list of `this.array` takes the register
`this` was in, which is then read from its home once more per call).

## Compile cost, the gate finding

The 5b note recorded the JIT compiler at +59% over M0 on Richards, and the coordinator's reading at
the branch head had it at +80% (358.6M against 198.9M); the plan allows 30% at the gate (plan
5.4). This item finds where the growth is and removes what is waste, without changing any
emitted code.

**How it is measured, and a correction.** The `jit-compiler` category of `breakdown.py` matches
`silkjs-jit:` and so also counts the runtime helpers that compiled code calls (`jit_helpers`,
`jit_runtime`), and with `--jit-dump` it counts the dump's formatting too. On Richards at the head,
`jitDisplaced` alone is 35.2M of that category (0.25M at M0, where no register code called it).
The numbers below are therefore taken without `--jit-dump`, `valgrind --tool=callgrind $S
--jit-opt=20 --jit-threshold=20 x20-<bench>.js`, summing the functions the category's pattern
matches and leaving out `jit_helpers.silk` and `jit_runtime.silk`. Decision: this is the compile
cost the gate compares; the category as it was is given in the last column for Richards, so the
earlier figures can be followed.

Where the growth was, Richards, head `3d90fb3` against M0 (self cost): `x64_ra` +46.6M, with
`Assignment.coversStart` 15.0M (every edge and every arm's jump asked every value of the function
whether it lives into the target), `liveAcross` 6.5M (every safepoint walked every value);
`ssa_simplify` and `Function.compact` +50M together (the uncounted pipeline simplifies and
compacts more often, and every compaction copies every exit slot); `ssa_opt_hoist.hoist` +8.0M,
almost all of it `closureOf`, which looked through the whole loop for an inlined callee's
`inline.frame` once for every instruction of that callee's body in the loop.

Three changes, each leaving every byte of code the same:

1. `x64_ra`: per block, the roots live where it starts, built once from the intervals (a root
   covers the starts of a run of blocks in the layout order, found by binary search);
   `edgeMoves` and `jumpTo` walk that list (`coveringCount`, `coveringAt`), and `coversStart`
   (which lane B's `knownArms` asks, merged after this commit) halves it. The liveness pass walks the set bits of the live set where it walked every value, and
   takes each header's loop end from one pass over the edges where it searched every block per
   block.
2. `x64_ra.liveAcross` walks the roots by the start of their interval and stops at the position
   asked about, then puts what it found in value order, the order the spills and stack maps use.
3. `ssa_opt_hoist`: per loop, the answer of the search for each inlined callee's `inline.frame`
   is kept (`frameIn`) and thrown away when an `inline.frame` moves out of the loop; whether its
   closure is defined outside the loop is still asked each time, since that changes as the walk
   moves instructions out.

JIT compiler instructions, millions, by the measure above:

| benchmark | M0 `025179d` | head `3d90fb3` | this commit | against M0 before | after |
| --- | ---: | ---: | ---: | ---: | ---: |
| richards | 180.9 | 269.0 | 218.7 | +48.7% | +20.9% |
| deltablue | 307.4 | 358.0 | 346.5 | +16.5% | +12.7% |
| crypto | 1,560.4 | 1,939.6 | 1,866.5 | +24.3% | +19.6% |
| raytrace | 816.3 | 884.7 | 883.3 | +8.4% | +8.2% |
| earley-boyer | 517.9 | 546.9 | 546.7 | +5.6% | +5.6% |
| regexp | 287.8 | 252.9 | 252.9 | -12.1% | -12.1% |
| splay | 115.8 | 140.8 | 137.9 | +21.6% | +19.1% |
| navier-stokes | 260.4 | 261.1 | 261.1 | +0.3% | +0.3% |

On Richards the three steps read 238.9M, 234.9M and 218.7M; the category as `breakdown.py`
counts it (with the helpers, no dump) reads 182.5M at M0, 306.0M at the head, 255.7M now.

**Same code.** `--jit-dump` of the eight x20 runs with address randomization off
(`setarch -R`), the `jit: cost` timing lines left out, compared with the head's shell: equal on
seven. Crypto's dump differs, and differs between two runs of the head's shell too (which
functions tier up when depends on timing), so it says nothing either way.

**What is left.** Richards' remaining growth is the uncounted pipeline's simplify rounds and
compactions (`simplifyFrom` 16.3M self, `compact` 36.0M, `copySlots` 11.2M, `fixSlots` 9.0M;
each compaction and each `fixSlots` rewrites every exit slot) and the allocator's `scan` (5.5M).
Fewer compactions would need each pass of `ssa_repr.narrow` and `simplifyFrom` to say whether it
changed anything; that is not done here, since the gate is met with room.

Checks on this commit:

| check | result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | clean |
| `silk test --timeout 900` in `jit` | 149 passed, 0 failed (the allocator tests read the same homes and spills through `coveringAt`) |
| `baseline_scripts.py`, release shell | 85 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| memcheck, dev shell, `t79` and `t102` at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 6 runs, output equal across modes |
| the eight `x20-<bench>.js` | all print `done` |
| differential, the eight configurations, 1,500, seeds 1 to 1,500 | 1,500 agree; register backend in `opt` 9,734 compiles, `opt-eager` 14,954, `opt-stress` 20,212, `opt-reconcile` 14,947 |
| flavours `loop,hoists,method,frames,calls`, 500, seeds 9001 to 9500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 3,892 compiles |
| G3 | every benchmark within 5% of M0 (below) |
| interpreter budget, `scripts/check.py` | not run: no engine file changed |

**G3, by instruction count**, against the M0 readings of `~/bin/sjs-m0-025179d` above:

| benchmark | M0 | this commit | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,799,104,677 | 1,302,939,632 | -27.58% |
| deltablue | 6,731,993,439 | 5,022,814,090 | -25.39% |
| crypto | 25,289,744,767 | 12,791,912,562 | -49.42% |
| raytrace | 21,115,632,327 | 21,576,388,309 | +2.18% |
| earley-boyer | 19,389,694,366 | 20,284,130,444 | +4.61% |
| regexp | 15,625,587,528 | 15,192,004,258 | -2.77% |
| splay | 1,810,591,080 | 1,844,955,729 | +1.90% |
| navier-stokes | 14,052,886,093 | 14,055,852,225 | +0.02% |

## (b) Register moves, second commit: checks that only test

On the branch after the compile cost commit and lane B's handover 2 (the arms' method values as
constants), `ffc6a7f` (its shell built at `581a8d5`, the same code), Richards reads 923.0M of optimized code over the run (`code:opt`) and 219.6 instructions an
iteration in function 9, of which 16.03 register moves. The last item of (b)'s list was `nonnull.ref` and `check.array`:
each copied its operand's pointer into its result's register when the operand lived on, and
`nonnull.ref` stored the copy to its own home slot where the operand already had one.

Both results are the operand's word, which the instruction only tests. The allocator now treats
them as it treats a box (`x64_ra.SHAPE_ALIAS`): the result's root is the operand's root, so it
has no unit, no interval and no home slot of its own; `placeAt` gives it the operand's place
and an exit record at a safepoint names the operand's home. The templates test and write
nothing, and ask for no hint.

| | `ffc6a7f` | this commit |
| --- | ---: | ---: |
| Richards optimized code over the run (`code:opt`, breakdown.py) | 923.0M | 917.7M |
| function 9 over the run (opclass, per iteration x 3,830,889) | 841.4M | 836.9M |
| function 9, per schedule-loop iteration | 219.6 | 218.5 |
| of which register moves | 16.03 | 14.95 |
| `nonnull.ref`, an iteration | 3.78 | 2.64 |
| `check.array`, an iteration | 2.43 | 1.94 |
| JIT compiler (the compile cost measure) | 221.1M | 220.5M |

The first version of this table, and the commit message of `dcfcf2a`, gave function 9's total
(841.4M to 836.9M) the label of `code:opt`; the rows above now give both.

One merged interval can hold a register longer than the two did, but the operand was live over
the result's whole range already in every case measured: Crypto's `am3` allocation spilled 10 values where it spilled 12 before lane B's
counted loops, and with them merged spills 13 where it spilled 14, its homes taking 168 bytes
where they took 176 (the golden text in `x64_ra_tests` is updated; the two checked arrays have
no intervals, and `v27` and `v29` stay in r10 and r9 until the loop's first safepoint). Tests: `checkedArraysShareTheirOperand` (the result has the operand's root and no
interval; it fails with the alias off), script [`t109`](../../../../modules/jit/tests/baseline/t109.js)
(array checks and null checks whose operand is read again after them, across back edges and
calls, with a non-array, a holey array and a list that ends early taking the exits).

Checks on this commit:

| check | result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | clean |
| `silk test --timeout 900` in `jit` | 153 passed, 0 failed |
| `baseline_scripts.py`, release shell | 88 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| memcheck, dev shell, `t79`, `t102` and `t109` at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 9 runs, output equal across modes |
| the eight `x20-<bench>.js` | all print `done` |
| differential, the eight configurations, 1,500, seeds 4,001 to 5,500 | 1,500 agree; register backend in `opt` 9,773 compiles, `opt-eager` 14,997, `opt-stress` 20,121, `opt-reconcile` 15,007 |
| flavours `elements,loop,fields,tests,equality`, 500, seeds 5,001 to 5,500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 2,899 compiles |
| G3 | every benchmark within 5% of M0 (below) |
| interpreter budget, `scripts/check.py` | not run: no engine file changed |

**G3, by instruction count**, against the M0 readings above:

| benchmark | M0 | this commit | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,799,104,677 | 1,289,235,757 | -28.34% |
| deltablue | 6,731,993,439 | 5,023,623,918 | -25.38% |
| crypto | 25,289,744,767 | 13,046,764,584 | -48.41% |
| raytrace | 21,115,632,327 | 21,604,531,188 | +2.32% |
| earley-boyer | 19,389,694,366 | 20,282,871,217 | +4.61% |
| regexp | 15,625,587,528 | 15,146,797,357 | -3.06% |
| splay | 1,810,591,080 | 1,845,487,403 | +1.93% |
| navier-stokes | 14,052,886,093 | 14,055,869,141 | +0.02% |

Merged with lane B's counted loops (`dc98bda`), the light check again: `silk check` clean in the
four packages, 154 tests passed, 91 scripts agree at the three thresholds and both stress modes,
the eight `x20` runs print `done`, and the differential on the eight configurations, 500, seeds
6,001 to 6,500, agrees.

## (d) Branch shapes, second commit: a null test on a field read branches on the tag

`if (x.next === null)` and `while (t !== null)` on a field read are `to.optref` (the field's
value as a reference or null, any other tag exits), `is.null` of it, and a `branch` on that.
The backend tested the tag twice: `to.optref` compared it with Object and with null and wrote
the pointer, then `is.null` compared the pointer with zero for the branch. In Richards' function
9 that was 3.53 `to.optref`s an iteration, 10.33 instructions.

When the `to.optref` is made right before the `is.null` (nothing with code between them) and
read by nothing else, and the `is.null` fuses into its branch, the branch now takes both
(`x64_opt.nullDispatch`): it compares the tag with Object and jumps to the not-null edge,
compares it with null and leaves through the `to.optref`'s exit when it differs, and otherwise
takes the null edge. An edge with moves gets them after a label of its own. A tag the backend
already knows picks the edge, or the exit, with no compare. Nothing runs between the two
instructions, so the registers at the branch still hold what the exit record names. A
`to.optref` that is read again (the list walk that steps `t = t.next` after testing it) keeps
its own code.

Measured on the pushed (b), merged with lane B's counted loops (`ddb75bb`):

| | `ddb75bb` | this commit |
| --- | ---: | ---: |
| Richards optimized code over the run (`code:opt`, breakdown.py) | 918.9M | 899.8M |
| function 9 over the run (opclass, per iteration x 3,830,889) | 838.0M | 820.5M |
| function 9, per schedule-loop iteration | 218.7 | 214.2 |
| `to.optref`, an iteration (executions) | 10.33 (3.53) | 4.45 (1.53) |
| `branch`, an iteration | 17.37 | 18.76 |
| JIT compiler (the compile cost measure) | 223.0M | 223.0M |

The two `to.optref`s an iteration that go into their branches take 5.9 instructions out of
`to.optref` and add 1.4 to `branch`. Test: script
[`t110`](../../../../modules/jit/tests/baseline/t110.js) (`=== null` and `!== null` on fields of
array elements in loops, values passed to the join on both edges, and a field that later holds
a number, a string, `undefined` and a function, which take the exit; swapping the two edges in
`nullDispatch` changes its output).

Checks on this commit:

| check | result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | clean |
| `silk test --timeout 900` in `jit` | 154 passed, 0 failed |
| `baseline_scripts.py`, release shell | 92 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| memcheck, dev shell, `t79`, `t109` and `t110` at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 9 runs, output equal across modes |
| the eight `x20-<bench>.js` | all print `done` |
| differential, the eight configurations, 1,500, seeds 7,001 to 8,500 | 1,500 agree; register backend in `opt` 9,505 compiles, `opt-eager` 14,693, `opt-stress` 20,314, `opt-reconcile` 14,696 |
| flavours `branch,tests,equality,fields,loop`, 500, seeds 8,001 to 8,500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 3,262 compiles |
| G3 | every benchmark within 5% of M0 (below) |
| interpreter budget, `scripts/check.py` | not run: no engine file changed |

**G3, by instruction count**, against the M0 readings above:

| benchmark | M0 | this commit | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,799,104,677 | 1,273,920,207 | -29.19% |
| deltablue | 6,731,993,439 | 5,023,252,973 | -25.38% |
| crypto | 25,289,744,767 | 12,253,845,312 | -51.55% |
| raytrace | 21,115,632,327 | 21,603,829,379 | +2.31% |
| earley-boyer | 19,389,694,366 | 20,282,868,606 | +4.61% |
| regexp | 15,625,587,528 | 15,146,731,364 | -3.06% |
| splay | 1,810,591,080 | 1,845,139,922 | +1.91% |
| navier-stokes | 14,052,886,093 | 14,055,868,306 | +0.02% |

Merged with lane C's held mode (`6f8e14a`, which changes engine files), engine and shell rebuilt,
the light check again: `silk check` clean in the four packages, 154 tests passed, 93 scripts
agree at the three thresholds and both stress modes, the eight `x20` runs print `done`, and the
differential on the eight configurations, 500, seeds 9,001 to 9,500, agrees.

## X: values read in a loop only by exit records stay in their home

Lane C's pressure spike (`../spike-pressure/README.md`) found that many of the values holding a
register through Richards' hot loops are read there by nothing but exit records: their last read
by code is behind them, or the loop that read them has ended. Each of those still held a
register to the end of its interval, and under pressure the scan spilled something else, with
moves at the loop's edges.

The allocator now finds each value's last read by code (operands, `imm` slots and edge arguments;
exit records and `inline.frame` do not count). From there to the end of the interval is the
value's tail; a tail that starts inside a loop starts at the end of that loop instead, since the
value is read again on the next turn. The tail's part of the unit is in the value's home from
the start (its segments are pre-spilled), and the exits there name the home. A value with a tail
is stored at its definition.

Decision: a value gets a tail only when it is defined before a loop its tail reaches (lane C's
"X outer" rule). For a value defined inside the loop, the store at the definition would run on
every turn and cost what the register saved; for one defined before it, the store runs once
outside. The rule applies to every class, `f64` and value pairs included, because the exit only
reads the home and the store is one move per word either way.

Measured on the pushed `d1d1a9b` (the (d) commit merged with lane C's held mode):

| | `d1d1a9b` | this commit |
| --- | ---: | ---: |
| Richards optimized code over the run (`code:opt`, breakdown.py, gate lines 650M/800M) | 899.8M | 873.3M |
| function 9 over the run (opclass, per iteration x 3,830,889) | 820.5M | 794.3M |
| function 9, per schedule-loop iteration (gate lines 152.0/187.0) | 214.2 | 207.3 |
| frame moves an iteration | 24.13 | 17.97 |
| register moves an iteration | 15.06 | 14.37 |
| JIT compiler (the compile cost measure) | 223.0M | 223.4M |
| `am3` golden, spills (homes) | 13 (168) | 8 (160) |

Each measure against its own line: the `code:opt` total, 873.3M, is still above the 800M line;
function 9 per iteration, 207.3, is still above its 187.0 line. Function 9's total over the run
(794.3M) has no line of its own and is not compared with 800M.

Tests: `x64_ra_tests.exitOnlyTailsStayHome` (a value read before a loop and then only by the
loop's exits takes no register there: no spills, the exits name its home; it fails with tails
off) and script [`t111`](../../../../modules/jit/tests/baseline/t111.js) (an object, a string, a
double, a `value` pair, a block parameter joined before the loop and a value live across calls,
each read before a loop and then named by its exits; the loops leave on an overflow, a field
that changes type, an element that is not an int32 and a replaced call target; its output
matches node).

Checks on this commit:

| check | result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | clean |
| `silk test --timeout 900` in `jit` | 155 passed, 0 failed |
| `baseline_scripts.py`, release shell | 94 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| the eight `x20-<bench>.js` | all print `done` |
| memcheck, dev shell, `t79`, `t110` and `t111` at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 9 runs, output equal across modes |
| differential, the eight configurations, 1,500, seeds 10,001 to 11,500 | 1,499 agree; seed 10,472 is kept because `plain` and `observed` time out at 60 s while every JIT configuration finishes (the interpreter needs 67.5 s; run without the limit, `plain`, `opt` and `opt-stress` print the same output). Register backend in `opt` 9,684 compiles, `opt-eager` 14,967, `opt-stress` 20,386, `opt-reconcile` 14,970 |
| flavours `loop,frames,calls,fields,elements`, 500, seeds 11,001 to 11,500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 4,810 compiles |
| G3 | every benchmark within 5% of M0 (below) |
| interpreter budget, `scripts/check.py` | not run: no engine file changed |

**G3, by instruction count**, against the M0 readings above:

| benchmark | M0 | this commit | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,799,104,677 | 1,254,340,492 | -30.28% |
| deltablue | 6,731,993,439 | 4,999,087,497 | -25.74% |
| crypto | 25,289,744,767 | 12,426,257,198 | -50.86% |
| raytrace | 21,115,632,327 | 21,064,933,408 | -0.24% |
| earley-boyer | 19,389,694,366 | 19,508,301,316 | +0.61% |
| regexp | 15,625,587,528 | 15,060,187,565 | -3.62% |
| splay | 1,810,591,080 | 1,814,514,847 | +0.22% |
| navier-stokes | 14,052,886,093 | 14,055,885,939 | +0.02% |

Merged with lane B's -0 pass (`d85fdfb`; the `am3` golden regenerated on the merge, still 8
spills and 160 homes), shell rebuilt, the light check again: `silk check` clean in the four
packages, 156 tests passed, 96 scripts agree at the three thresholds and both stress modes, the
eight `x20` runs print `done`, and the differential on the eight configurations, 500, seeds
12,001 to 12,500, agrees.

## The 5b CD handover: the test on a call's return path

5b left one `check.deps` in Richards' function 9 ([`../5b/README.md`](../5b/README.md), item 8):
the scheduler's method call at bytecode 142 has three inlined arms and a general arm that
calls, and the arms meet at a join. A call can end a watch, so `ssa_consts` put the test
before the first instruction with an exit after the call, which was past the join (the known
read at bytecode 194): every iteration ran it, though the general arm never runs in Richards.
A test on the call's own path needs an exit with the state after the call, which the SSA does
not have.

It has one in the exit the join's path reaches. Where a block's last instruction that can end
a watch is a call and the block ends in a `jump`, the test now goes before the jump
(`ssa_consts.returns`). It copies the exit of the first instruction with an exit along the
jumps, reached through instructions that change nothing an exit records (frames, constants,
boxes, `retain`), with the jumps' arguments in place of the parameters of the blocks they
enter (the call's result for the join's). The `release`s an inlined body makes as it returns
on that path become the copy's drops, which `jitFrameExit` releases after the slots of the
inlined bodies the exit leaves, as it does after the frame's own. A path that crosses anything
else, or whose exit names a value made on the way or a value the path releases, keeps the
test where it was. The join then starts tested, and the register backend's lowering (F2)
drops the test there.

Decision: the drops go on an exit that leaves inlined bodies part way, which the translator
never makes. The runtime reads release entries after the inlined bodies' slots whatever the
frames, so this needed no change there, and without it Richards' path (its exit is in the
inlined frame 1) would keep its test.

Measured on the pushed `033d20e`:

| | `033d20e` | this commit |
| --- | ---: | ---: |
| Richards optimized code over the run (`code:opt`, breakdown.py, gate lines 650M/800M) | 873.3M | 865.7M |
| function 9 over the run (opclass, per iteration x 3,830,889) | 794.3M | 786.6M |
| function 9, per schedule-loop iteration (gate lines 152.0/187.0) | 207.3 | 205.3 |
| `check.deps` an iteration, executions (instructions) | 1.00 (2.00) | 0.00 (0.00) |
| JIT compiler (the compile cost measure) | 223.4M | 223.3M |

Against their own lines, the `code:opt` total is still above 800M and function 9 per
iteration is still above 187.0.

Test: script [`t150`](../../../../modules/jit/tests/baseline/t150.js) (a method call with
four inlined targets and a calling arm, in a function with no loop inlined into a loop and in
a loop compiled again after a new receiver; the receiver only the calling arm runs rewrites
the globals and replaces the methods that the code past the join reads as known, so the test
before the arm's jump fails and the interpreter resumes past the join with the call's result;
its output matches node).

Checks on this commit:

| check | result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` | clean |
| `silk test --timeout 900` in `jit` | 156 passed, 0 failed |
| `baseline_scripts.py`, release shell | 97 scripts at thresholds 1, 5, 60 and both stress modes: all agree |
| memcheck, dev shell, `t79`, `t111` and `t150` at `--jit-opt=2 --jit-threshold=1`, plain and both stress modes | 0 errors in 9 runs, output equal across modes |
| the eight `x20-<bench>.js` | all print `done` |
| differential, the eight configurations, 1,500, seeds 13,001 to 14,500 | 1,500 agree; register backend in `opt` 9,356 compiles, `opt-eager` 14,480, `opt-stress` 19,811, `opt-reconcile` 14,455 |
| flavours `constglobals,calls,frames,fields,loop`, 500, seeds 14,001 to 14,500, `plain,opt,opt-eager,opt-stress,opt-reconcile` | 500 agree; register backend in `opt` 4,765 compiles |
| G3 | every benchmark within 5% of M0 (below) |
| interpreter budget, `scripts/check.py` | not run: no engine file changed |

**G3, by instruction count**, against the M0 readings above (Crypto's whole-run count moves by
up to 1.9% between runs of one shell, from address-dependent work in the optimizer that lane C
is on; its row is not a reading of this change):

| benchmark | M0 | this commit | against M0 |
| --- | ---: | ---: | ---: |
| richards | 1,799,104,677 | 1,246,533,091 | -30.71% |
| deltablue | 6,731,993,439 | 4,998,697,609 | -25.75% |
| crypto | 25,289,744,767 | 11,877,806,699 | -53.03% |
| raytrace | 21,115,632,327 | 21,065,596,628 | -0.24% |
| earley-boyer | 19,389,694,366 | 19,508,315,678 | +0.61% |
| regexp | 15,625,587,528 | 15,060,165,251 | -3.62% |
| splay | 1,810,591,080 | 1,814,682,909 | +0.23% |
| navier-stokes | 14,052,886,093 | 14,055,885,870 | +0.02% |

Merged with the element-store temporaries and the counted-loop rule (`6bdff0e`), shell
rebuilt, the light check again: `silk check` clean in the four packages, 156 tests passed, 97
scripts agree at the three thresholds and both stress modes, the eight `x20` runs print `done`,
and the differential on the eight configurations, 500, seeds 15,001 to 15,500, agrees.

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
