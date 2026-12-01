# Increment 3a: `x64_frame.silk` extracted (merge M3a)

1 December 2026, lane A, for Julia. Plan: [`../../plan.md`](../../plan.md), section 3, increment 3a.

## What landed

One commit (`silkjs: extract x64_frame.silk from x64_backend.silk`) moves the baseline frame
out of `jit/src/x64_backend.silk` into the new `jit/src/x64_frame.silk`, as a pure move:

- `FramePlan` (with `signed`), `INLINE_FRAME_WORDS`, `PollSlow`;
- the symbols after the shared stubs (`SYMBOL_MOVED`, `SYMBOL_FINISH`, `SYMBOL_BASELINE`,
  `SYMBOL_STEP_ENDED`, `SYMBOL_BASELINE_CONSTRUCT`, `FRAME_SYMBOLS`) and `symbol`;
- the prologue (`enter`), the out-of-line tails with the construct entry and the polls' slow
  paths (`frameTails`), the engine's service call (`engineCall`);
- the CompiledFrames for helpers and inline frames (`ownFrame`, `frameInto`, `codeInto`,
  `runtimeInto`);
- a return's unlink (`leave`): the frame half of `Op.Return`, taken out of
  `Emitter.instruction`, which now writes the result and calls it.

`x64_backend.silk` goes from 3,616 to 3,317 lines; `x64_frame.silk` has 322. The importers
follow (`x64_lower` and `jit_runtime` take `FramePlan` from `x64_frame`, `x64_exits` takes
`SYMBOL_MOVED`, `SYMBOL_FINISH` and `engineCall`), and `optimizer.md` lists the new file. No
engine file changes.

## No behaviour change: the emitted code

The release shell of the commit and the M0 release shell (`~/bin/sjs-laneA-025179d`) emit the
same optimized code byte for byte. Each shell ran with `--jit-dump`, ASLR off (`setarch -R`),
and the `jit: machine` lines (the code before placing, one per optimized function) were
compared:

| Runs | Compiles | Result |
| --- | ---: | --- |
| the eight `x20-<bench>.js` at `--jit-opt=20 --jit-threshold=20`, and the 49 `tests/baseline` scripts at `--jit-opt=2 --jit-threshold=1` | 1,856 | identical, and identical output, on 55 of the 57 runs |
| Crypto and RayTrace with `Math.random` replaced by a fixed sequence | 159 and 130 | identical |

Crypto and RayTrace differ between two runs of the same shell: their `Math.random` is seeded
from the clock, so the hot paths and the compiles differ (Crypto gave 158 and 167 compiles on
the M0 shell alone). With a fixed `Math.random` both are deterministic and the shells agree.

After merging M2 into the worktree, the same comparison of the merged tree's release shell
against lane B's M2 release shell gives the same answer: all 57 runs identical but Crypto,
which is identical with the fixed `Math.random` (1,857 compiles).

## Checks (light), on the merged tree (`wt/laneA` with M2)

| Check | Result |
| --- | --- |
| `silk check` in `engine`, `jit`, `jit/shell`, `jit/embed-smoke` (`embed-smoke` per defaults item 8) | pass, no warnings |
| `silk test --timeout 900` in `jit` | 99 passed, 0 failed |
| `baseline_scripts.py`, release shell | 49 scripts at thresholds 1, 5, 60: all agree |
| differential, every configuration that exists (`plain,observed,baseline,baseline-eager,opt,opt-eager`), `--count 500` | 500 agree, 0 mismatch; 500 programs optimized in `opt` and in `opt-eager` (22,742 and 27,546 functions) |
| interpreter budget | not run: no engine path changed (the release engine is the M0 binary, `0b27108...`) |

Before the merge the commit alone passed the same list: the four `silk check`s, 88 tests, the
49 baseline scripts, and the differential at 500 programs (500 agree, 0 mismatch).

## Decisions, and why

- **Free functions over `&mut Emitter`, not a frame struct or an interface.** `x64_exits`
  already works this way. A pure move keeps the commit reviewable line by line; the shape of
  what the slot backend and the register backend share is increment 3's to choose, since it
  writes the second user. The cost is that thirteen `Emitter` fields and `bodyRecords` and
  `bodyRecordsOff` are `pub` now; increment 3 narrows that when it decides the shared form.
- **`callHelper` stays in `x64_backend`.** It is the slot backend's helper call, which
  increment 3 replaces with `x64_safepoints`' call protocol; the design's list for
  `x64_frame` does not name it.
- **The `Op.Poll` template stays in `x64_backend`**; its slow path (in `frameTails`) and the
  engine call moved. The template is an instruction, and increment 3 rewrites it as a soft
  safepoint.
- **The frame layout arithmetic in `lowerIn`** (where the own and inline CompiledFrames, the
  realm word, the leave area and the body records sit below the values) stays where it is: it
  is interleaved with the value slots and the exits' areas, which are the slot backend's.
- **Light check without building and running `embed-smoke`.** Section 2 of the plan names
  `silk check` for it in the light level; building and running it is the gate's (G8). The
  emitted code is unchanged, so a run would show nothing a check does not.

## Where the logs are

The session scratchpad, `step1/3a/logs` (checks, builds, tests, baseline scripts, differential)
and `step1/3a/mc` (the machine code dumps of the four shells).
