# Follow-ups U4 and U6: what the Step 0.5 verification did not rerun, and the V8 warm column

1 December 2026, lane C, for Julia. Plan: [`../../plan.md`](../../plan.md), section 6.3 (U4, U6).
No engine or jit code changed. The notes themselves are in
[`../../../step05/rebaseline/README.md`](../../../step05/rebaseline/README.md) (section 2,
"Reproduced" and "Warm or cached whole-process CPU, V8"; section 4, SplayRMS, "Reproduced") and
[`../../../step05/guards/README.md`](../../../step05/guards/README.md) (section 5.1).

## What landed

- **U4, DeltaBlue's 749 instructions per iteration.** Reproduced exactly on the `ece792f` shell:
  6,868,160,829 instructions, 4,042.6M optimized, 4,046,603 loop iterations, and `opclass.py` and
  `callers.py` print files identical to the committed ones. New `guards/tools/deltablue_loop.py`
  gives the split in one step: 270.1 own code (270.4 with out-of-line exit code), 191.7
  `jitGetField`, 259.8 callee, 27.0 stubs, 0.6 a call from the back edge; 748.6 by the README's
  four parts, 749.5 counting all. At the branch head `14e650d` the loop is **599.2** per iteration
  (192.1 own, 191.7 `jitGetField`, 187.7 callee, 27.0 stubs, 0.6): F45 removed the cache-probe and
  callee checks, while the general call and the 775,845,915 instructions of `jitGetField` from
  that one site (12.8% of the run) are unchanged. That is the figure G2 (increment 5a) is sized
  against.
- **U4, cold CPU per benchmark.** Rerun under the lock, same shell and command, 15 rounds:
  geometric mean opt / V8 3.50x (node 22) and 3.29x (node 24) against 3.60x and 3.41x. Single
  cells moved -18.5% to +14.2% for SilkJS and -14.1% to +11.6% for V8, with IQRs two to four
  times 30 November's. Instruction counts of `opt` equal Step 0.5's to 0.01% on six benchmarks
  (Crypto +0.59%, RayTrace -0.63%, the path effect seen at M0), so the work is the same and the
  movement is the host. Splay is the outlier (opt 438 and 469 ms in two sessions against 383, the
  growth all in user time, for both engines).
- **U4, SplayRMS.** Two sessions of 15 runs: opt 1.269 and 1.365 ms, node 22 3.266 and 3.306,
  node 24 3.804 and 3.470 (30 November: 0.957, 2.765, 3.264). SilkJS's RMS pause is 0.39 to 0.41
  of node 22's and 0.33 to 0.39 of node 24's (0.35 and 0.29 then): the finding holds; the
  absolute pauses move with the host.
- **U6, the V8 warm column.** `2026-11-30-evidence/tools/engines.py` has phases (step 6 design,
  section 14): `NAME@cold` deletes `{cache}` before each timed run; `NAME@warm` trains once per
  benchmark from an empty `{cache}`, puts the trained cache back before each timed run and counts
  runs that change it (`rewrote`, printed as `*`). The V8 column is
  `node22@warm='env NODE_COMPILE_CACHE={cache} /opt/node22/bin/node'`. Measured in the U4 session:
  warm / cold geometric mean **1.011 (node 22) and 1.000 (node 24)**, every cell within its IQR,
  no rewrites. Node accepts the cache (10 KB of bytecode per runner), which is too small a part of
  a run to show.
- New `rebaseline/tools/rms.py` (the SplayRMS driver; the 30 November runs had none committed);
  data in `rebaseline/u4/`; DeltaBlue outputs in `guards/results/`.

## Checks

U4 and U6 change documents and measurement tools only; plan section 6.3 gives U4 no check beyond
the measurement lock for timing. What was run:

| Check | Result |
| --- | --- |
| timing under `flock -x /home/user/.jit-measure.lock` with both build slots held, `taskset -c 1` | cold table and warm columns 09:41 to 09:54 UTC; SplayRMS twice; Splay cold again; `wait4()` 7 rounds |
| callgrind and cachegrind runs each in a build slot | DeltaBlue at `ece792f` and `14e650d`; `opt` counts of the eight |
| `engines.py` phases | warm cells trained and read back (no rewrites); an engine with `{cache}` and no phase, a phase other than `@cold`/`@warm`, and a `@warm` engine whose training leaves no cache each fail as intended; plain engines unchanged |
| `deltablue_loop.py` | reproduces the committed split; its output is deterministic (rerun gives identical files) |
| the eight `x20-<bench>.js` on the `14e650d` release shell | all print `done` |
| `optimized-register` / `optimized-slots` on the x20 runs, `14e650d` | Richards 0 / 13, DeltaBlue 4 / 103, Crypto 1 / 156, RayTrace 0 / 130, EarleyBoyer 1 / 33, RegExp 0 / 8, Splay 0 / 44, NavierStokes 0 / 3 |

G3, embed-smoke and the interpreter budget were not rerun: the engine and jit sources are
those of `14e650d`, and the release shell built from them in this worktree is byte-identical to
the F45 verification's (sha256 `6d654414...`, `~/bin/sjs-vf45-b`).

## Decisions

- **Reproduce on the Step 0.5 shell itself.** The question is whether Step 0.5's figures hold, so
  every U4 timing and count uses the `ece792f` release shell the verification built (sha256
  `083afd90...4e0b35`, the one in the rebaseline table), copied to `~/bin/sjs-u4-ece792f`.
  DeltaBlue alone also gets a branch-head reading (release shell built in `wt/laneC` at
  `14e650d`, `~/bin/sjs-laneC-14e650d`), because the plan asks for this figure before G2 is
  sized, and 5a sizes G2 on today's tree.
- **`{cache}` is required in a phase engine's command and refused in any other**, rather than
  optional: a `@warm` engine that never names its cache would time a cold run under a warm label.
  A cache may be a file or a directory (node's compile cache is a directory, `--jit-cache` will be a
  file). A rewrite is counted, not failed: the sample is still a valid warm run, and Step 6's own
  gate (`ours@warm` writes nothing) reads the count.
- **Cold cells are recorded as measured, not rerun until they match.** The geometric mean
  reproduces to 3%; single cells moved up to 18.5% with identical instruction counts. The note
  says so and states the resolution: about 15% per cell between sessions, compare engines only
  within one session.
- **U5 (d8) not attempted**: defaults item 9 stands.

## Files

- `silkjs/docs/jit/2026-11-30-evidence/tools/engines.py`: phases.
- `silkjs/docs/jit/step05/rebaseline/README.md`, `tools/rms.py`, `u4/` (`cold.json`,
  `cold-splay-2.json`, `splay-rms.json`, `splay-rms-2.json`, `rusage.json`, `counts.json`).
- `silkjs/docs/jit/step05/guards/README.md` (sections 1, 2, 5.1, 8), `tools/deltablue_loop.py`,
  `results/deltablue-loop-ece792f.txt`, `results/deltablue-loop-14e650d.txt`,
  `results/deltablue-14e650d-r29-opclass.txt`, `results/deltablue-14e650d-r24-opclass.txt`.
