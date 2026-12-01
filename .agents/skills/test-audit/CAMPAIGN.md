# Modules Test-Audit Campaign

Use this mode only for an explicitly requested subsystem-wide or CI-budget
audit across `silk-lang/modules`. [SKILL.md](SKILL.md)'s value bar, proof
tiers, per-test and 20-minute CI job budgets, and LOUD GAPS rules apply
throughout. Cover the requested surface without expanding into unrelated
cleanup.

## 1. Scope and baseline

Record the base SHA, working-tree changes, affected CI jobs in
`.github/workflows/ci.yml`, `tasks.silk` (`ci-plan`) routing, subsystem
`tasks.silk` / `src/task_checks.silk` commands, test roots, golden suites, and
differential/compat harnesses. Use exact-baseline CI run logs (both cold and
warm cache where available). Separate:

- GitHub Actions cache hit/miss and `cache-key` behavior
- `silk check` (host and wasm) wall and per-package CPU times
- `silk test` / `silk build` compile+link times vs per-test execution times
- External test harnesses (Node/Python differential, compat, browser, GPU)

Run focused local controls only where needed; mark unavailable baselines as not
checked. Failures are not deletion candidates merely because they fail.

Done when the scope, cold/warm baseline evidence, and structured gaps are
recorded.

## 2. Inventory and read-only ledger

Partition by subsystem / CI job owner:
- `lib/sqlite`, `lib/crdt`, `lib/css`, `lib/fonts`, `lib/svg` (`linux-core`)
- `loom` (`linux-loom`, `linux-ghostty`)
- `silk-ui` (`linux-silk-ui`, `linux-silk-ui-js`, `docs.yml`)
- `silkjs` (`linux-silkjs`)
- `lib/native`, `lib/graphics`, native GUI & browser checks (`linux-gpu`,
  `linux-browser`, `macos`, `windows`)

Include all checked packages (`-p` lists and wasm lists), test roots, golden
runners, tool builds, and JS/Python harnesses. Inspect tests, owners, callers,
git history, and CI overlap before editing.

Give each test, root, or CI step one evidenced decision:

- `R`: retain its contract and distinct failure mode.
- `F`: repair inadequate or overly expensive proof while retaining the contract.
- `C`: consolidate into a named existing test root or batched command.
- `D`: delete with named remaining proof (and tier) or an evidence-backed
  obsolete contract.

Rows with different claims need separate decisions. Keep platform/unsupported
assertions visible and retain unresolved candidates pending evidence. No
deletion quota.

Done when each in-scope item has a decision or an explicit not-checked entry.

## 3. Preservation plan

Name the retained owner and assertions for every contract being consolidated or
deduplicated:
- Pure logic and model state -> Silk `test effect fn` in `src/tests.silk`
- Visual/layout/golden regressions -> compact CPU pixel tests & folded golden
  `test effect fn`s in `src/tests.silk`
- JS engine/runtime parity -> differential & parallelized compat suites
- GPU/window/browser/OS contracts -> existing platform jobs (`linux-gpu`,
  `linux-browser`, `macos`, `windows`)

Before dropping a package from `packages()` `silk check`, verify that either
the same CI job compiles/tests it directly OR `tasks.silk` (`ci-plan`)
guarantees the job that builds it runs on the full dependency closure. Never
silently drop unique source files with no remaining check or build witness.

For slow tests, plan hoisted setup, smaller viewports/`scale: 1.0`, structural
comparison, direct pixel comparison, and smaller multi-block inputs before
splitting independent claims. Preserve realm-isolation and invalidation
boundaries that genuinely require fresh hosts or separate revisions.

Done when each removal has a proof owner or obsolete contract, and each
deferral has a structured unsupported/not-checked result.

## 4. Coherent batches

Edit one subsystem owner at a time (or parallelize strictly disjoint subsystem
owners with non-overlapping file paths) and serialize shared workflow edits
(`.github/workflows/ci.yml`). Move retained assertions (goldens, HTTP fixture
tests) into their canonical `src/tests.silk` before deleting duplicate
`src/main.silk` or test roots; remove obsolete task steps together.

Recheck imports, `silk.toml`, `tasks.silk`, `src/task_checks.silk`, and
`.github/workflows/ci.yml` routing. Verify locally with `--no-cache` and
`node .github/scripts/check-test-times.mjs <log>`. Keep every `test effect fn`
under 1 s (aim under 500 ms) and every CI job under 20 minutes without extra
sharding.

Done when accepted edits are applied and checked, with unverified scope
explicit.

## 5. Preservation review and defects

Compare deleted/consolidated items against retained proof: no contract may lose
its only witness. Check that negative controls still fail for the intended
reason, fixtures do not supply the tested result, and golden tests still detect
pixel/text diffs. Inspect LOUD GAPS: no platform-gated or unsupported check may
have become silent success, and differential/compat case counts remain intact.

Investigate baseline failures as possible product defects; fix only in-scope
defects at their owner and record unrelated work as follow-ups.

Done when preservation gaps are resolved with evidence or explicitly retained,
and failures have a clear disposition.

## 6. Reconcile and hand off

If `main` moves, reinspect upstream tests/packages and port any new valid
assertions or packages before finalizing. Finish all edits before the final
push and verify exact-head CI on GitHub Actions confirms every triggered job
passes and stays under 20 minutes.

Add inventory coverage, retained proof owners, reduced check/compile/test cost,
before/after local and Linux CI timings, controls run, and structured
gaps/not-checked scope to the `SKILL.md` handoff. Do not claim complete
coverage for unexamined jobs or unsupported behavior.
