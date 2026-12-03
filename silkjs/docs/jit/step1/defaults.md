# Step 1: working answers to the memo's open items

30 November 2026, for Julia. The Step 0.5 memo (`../step05/memo.md`, "For Julia") left nine items open.
Work does not wait on them. Each answer below is the stricter or the cheaper-to-undo option, and says
what changes if you choose the other one.

| # | Item | Working answer | If you choose otherwise |
| --- | --- | --- | --- |
| 1 | Interpreter budget reference commit | `de946cf`, the engine before the merge. It is the stricter of the two, and the interpreter already meets it on all eight benchmarks after `3de5f18` (worst Splay +0.37%) | Against `ece792f` the margin grows; nothing already merged changes |
| 2 | Step 1 scope | F1 to F6 and the four `am3` analyses (increment 4x) are in Step 1, and the `am3` line stays at 48.0 instructions per inner iteration. Step 1 is re-sized to 7 to 10 weeks | Restating the line at about 86 drops increment 4x only |
| 3 | OSR rules and the scope-cell audit | They land with OSR in Step 2, as the plan moved them. Step 2 takes the parts of step 4 sections 3.1 to 3.4 that an OSR frame uses | No Step 1 code depends on it |
| 4 | Exit order | Increment 3 writes `jitFrameExit` in the contract's order with an empty slot after (a) for a native frame's identity fill. Step (d) widens to every overwritten cell of an OSR frame when OSR lands | One insertion either way |
| 5 | `FRAME_UNLINK_ON_LEAVE`; stack-map offset base | Bit `0x20` of `state`, masked off by `bare`, the construct-entry compares and `osr_entry`. Stack-map offsets are relative to the safepoint block (step 1 design 3.5): the walker reaches each frame through `link`, which points at that block | rbp-relative offsets change the map record format before increment 3 merges, not after |
| 6 | Test script ranges | Step 4 takes `t80` to `t99`; Step 5 keeps `jit/tests/regexp/`; Step 1 verifiers took `t100` to `t119` (the 5b verification took `t100` and `t101`, 2 December); Step 6 keeps `t120` to `t149`; from 3 December Step 1 takes `t150` to `t199` by lane: lane A `t150` to `t164`, lane B `t165` to `t179`, lane C `t180` to `t194` | Renumbering scripts only |
| 7 | Which V8 binds where node 22 and node 24 disagree | The lower V8 time of the two, per benchmark, measured in the same session as SilkJS | A looser gate on DeltaBlue |
| 8 | Owners for uncovered work | G2 (`polyFields` miss path) in increment 5a. G3: at every merge from M3 on, and at the gate, no other benchmark's optimizer CPU is more than 5% above the M0 reference. G8 (`embed-smoke`) is part of every light check. Cell layout (U7) is proposed as its own measured step after Step 3 and is not scheduled | Dropping G3 removes a check, not work |
| 9 | d8 | Not run: this session may not execute the downloaded binary. node 24 with verified Maglev stands in, beside node 22 | Allowing it adds a column (follow-up U5) |

The plan's two additions are also taken: the validity test after each call in code with dependencies
(F1, F2), and the early stop reading at 5b (if Richards' 1b count, minus the predicted savings of the F
items not yet merged, is above 800M, backend work pauses and the numbers go to Julia before the old
path is deleted).
