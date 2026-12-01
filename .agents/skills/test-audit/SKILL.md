---
name: test-audit
description: 'Author and audit tests and CI checks across silk-lang/modules (lib/*, silkjs, loom, silk-ui): Silk test roots, golden suites, differential/compat suites, and CI job budgets. Use when writing, changing, reviewing, or sweeping tests and CI tasks for independent proof and unnecessary cost.'
---
# Modules Test Audit

**Authoring** checks new or changed tests in an implementation task. **Audit**
examines a requested subsystem or CI job for low-value tests, redundant
compiles/checks, and test-only production seams. **Campaign** covers a whole
subsystem or repository CI budget; read [CAMPAIGN.md](CAMPAIGN.md) only for
that mode. Ordinary test work does not start a broader audit. Optimize for
confidence, not deletion count.

Read root `README.md`, any scoped `AGENTS.md` files (such as
`lib/crdt/AGENTS.md` and `lib/sqlite/AGENTS.md`), root `tasks.silk` (`ci-plan`
routing), `.github/workflows/ci.yml`, and the owning subsystem's `tasks.silk`
and `src/task_checks.silk`. Replace superseded test paths and update callers,
fixtures, and tasks together.

## Authoring gate

Before adding or changing a test, name:

1. Its observable behavior, invariant, or independent contract.
2. A credible regression that makes it fail.
3. Why existing coverage cannot catch that failure at the cheapest adequate tier.
4. Whether it needs an export, flag, wrapper, or injection hook without a
   production purpose. Use the owning module and existing Silk providers
   instead of adding test-only public APIs.

A missing answer means the test is not ready. A test that cannot fail for a
reason distinct from its neighbors is not a test; delete it rather than
retaining it for coverage optics. Prefer an existing test root, case table, or
fixture. For a regression, demonstrate failure on pre-fix code for the intended
reason and success after the repair when feasible. Use an isolated checkout for
controls and report missing control evidence explicitly.

## Cheapest adequate proof

- **Pure library and model invariants** (`lib/crdt`, `lib/css`, `lib/fonts`,
  `lib/graphics` geometry/codec/scene, `lib/sqlite`, `lib/svg` CPU, `loom`
  diff/state/components/navigation, `silk-ui` accesskit/dbus/text/protocol/tree/inspect):
  use Silk `test effect fn` assertions (`silk.testing.testing`) in the owning
  package's `src/tests.silk`. Hoist shared setup such as `fixtures.fonts()`,
  compiled stylesheets, or baseline snapshots outside loops instead of
  re-parsing fonts or rebuilding identical trees per case. Use
  `FontCollection.make()` when a test renders no text.
- **CPU raster, layout, and pixel checks** (`ui-tree-tests`, `ui-inspect-tests`,
  `ui-inspect-server-tests`, `loom-tests`, `ui-inspect-devtools-tests`):
  use the smallest viewport and `scale: 1.0` that still exercises the geometry
  or pixel contract (for example `48x48` to `160x120` instead of `400x300` or
  `720x880`). Do not call `CpuSnapshot.render` when pixels are dropped; use
  `tree.frame()` or scene/hash checks unless pixel output is the claim. Compare
  structural state (`Page`, `Scene`, model state) directly rather than
  formatting megabytes of debug strings on every step.
- **Golden suites** (`ui-tree-tests`, `ui-inspect-tests`, `loom-tests`,
  `loom-components-tests`, `ui-inspect-devtools-tests`):
  run golden verification as `test effect fn` inside the package's existing
  `src/tests.silk` (with `SILK_UPDATE_GOLDENS=1` for updating) instead of
  compiling a separate `src/main.silk` binary. On verification, compare
  `pixels.data()` directly against decoded golden pixels instead of performing
  a lossless `encodePng` + `png.decode` round-trip.
- **JS runtime, differential, and compatibility tests** (`ui-js-tests`,
  `silkjs/modules/runtime/tests/`):
  avoid redundant `JsHost` realm boots when realm isolation is not the claim,
  keep memory-growth probes small enough to stay fast in interpreted debug JS,
  and use small multi-block inputs for bit-by-bit modes (`cfb1`) or matrix/fuzz
  loops where larger buffers add only linear CPU cost. Run independent
  Node/SilkJS scenarios concurrently across isolated temporary directories.
- **GPU, browser, window, Ghostty, and cross-OS contracts** (`linux-gpu`,
  `linux-browser`, `linux-ghostty`, `linux-silk-ui-js`, `macos`, `windows`):
  reserve GPU/window/browser/Node-bridge jobs for claims that require real
  hardware/software WebGPU, Chromium, platform windowing, or N-API/Node
  interoperability. Do not duplicate pure CPU checks across jobs unless
  cross-OS behavior is the claim.
- **Performance and conformance sweeps**:
  keep benchmarks (`*/bench`, `xbench/`) and exhaustive conformance suites
  (`nightly.yml`) opt-in. Do not add timing, byte-count, or instruction-count
  assertions to correctness tests.

Source-written Silk tests use `test effect fn` and `silk.testing.testing`
assertions through existing providers. Write multiline fixtures with Silk
triple-quoted strings, not escaped `\n` strings or semicolon-separated
statements.

## Linux timing and CI job budgets

- **Per-test budget:** Silk `test effect fn` tests should finish **within 1 s
  on Linux CI**; aim for **under 500 ms**. `.github/scripts/check-test-times.mjs`
  warns at 1 s or longer and rejects timings of 3 s or longer and logs with no
  measured tests.
- **CI job budget:** **No CI job in `.github/workflows/ci.yml` may exceed 20
  minutes** (cold or warm), without adding extra job sharding.
- **Compilation and check discipline:**
  - Do not `silk check` pure test packages or tools in `packages()` when the
    same CI job compiles and runs them minutes later in `unitTests()` or
    `tools()`.
  - Batch portable `--target wasm32-unknown-unknown` checks into a single
    multi-`-p` `silk check` invocation instead of spawning one process per
    package.
  - Keep shared Silk caches inside the workflow's cached `build/` tree
    (`SILK_CACHE_DIR`), and keep every job's `cache-key` prefix disjoint so
    restore-keys never match another job's cache.
  - Apply CPU caps (such as `taskset -c 0,1` to prevent OOM on 16 GB runners)
    only to memory-heavy `silk check` steps, never to `silk test` or
    `silk build`.
  - Avoid mixing incompatible profiles (`--debug true` vs
    `--debug false --optimization speed`) across builds that share heavy
    native C dependencies (such as OpenSSL/WAMR) in the same job unless the
    optimized build is explicitly required and parallelized.
  - Prefer consolidating test cases into existing roots; every new test root
    adds a full native compile and link.

Reduce fixture size, irrelevant declarations, repeated setup, and redundant
renders before splitting a slow test. Split only independent claims and retain
every distinct assertion.

## LOUD GAPS

Every deferral must remain a structured unsupported or not-checked result, with
its reason or missing fact visible. Audit deferrals record
`{status: not-checked, claim, reason}` rather than an empty ledger entry. Never
turn a deferred check into silent success, an assertion-free return, an
unreported skip, or a generic boolean that looks like proof.

Preserve platform-gated failure/unsupported records (`static if` platform
guards with explicit reasons), differential mismatch counts, and separate
pass/fail/skipped totals. Never weaken tolerances, shrink differential case
coverage, or delete assertions to make CI appear green. Record unexamined scope
as not checked in the audit handoff.

## Evidence before edits

Keep discovery read-only. Inspect complete candidate tests, their production
owners, callers, overlapping test roots, task runners (`tasks.silk`,
`src/task_checks.silk`), `ci-plan` dependency routing (`tasks.silk`), and exact
CI job logs before editing.

For each deletion or consolidation, record the exact test/package and root, the
failure it can detect, production callers, stronger remaining proof and its
tier (or why the contract is obsolete), history, removal unlocked, risk, and
focused check. Suspicious patterns include self-comparisons, redundant PNG
re-encode/decode round-trips, `CpuSnapshot.render` calls whose output is
dropped, per-iteration font/host reloads, oversized buffers for bit-by-bit
algorithms, duplicate test/main binaries, and `packages()` entries already
compiled in the same job. A pattern is a candidate, not evidence for automatic
deletion.

Retain independent semantics, lifecycle/provider replacement, diagnostics,
invalidation/replay invariants, cross-platform platform-API tests, golden pixel
and snapshot fidelity, and differential parity against reference engines. A
baseline failure may be a product defect: do not delete a valid assertion to
hide it. A slow test needs cheaper proof, not lost proof.

## Edits and verification

Edit one owning subsystem boundary at a time. Move retained assertions (such as
golden checks or HTTP fixture tests) into their canonical `src/tests.silk` root
before deleting duplicate `src/main.silk` or separate test roots; remove
obsolete task steps and unused support in the same change. Inspect imports,
`silk.toml`, `tasks.silk`, `src/task_checks.silk`, and `.github/workflows/ci.yml`
when moving tests so retained cases stay discovered on every relevant platform.

From the repository root, run the focused test root with `--no-cache` and check
its per-test timings:

```sh
silk test --manifest-path silk-ui/modules/tree/tests/silk.toml --no-cache > /tmp/modules-tests.log
cat /tmp/modules-tests.log
node .github/scripts/check-test-times.mjs /tmp/modules-tests.log
```

Check the test command's exit status before accepting the timing result. Use
`--no-cache` so assertions actually execute. Run `silk format --check` on
formatted paths (`tasks.silk silk.toml lib/crdt lib/sqlite`) and verify affected
`tasks.silk` manifests compile cleanly. Local timings are diagnostic; Linux CI
on GitHub Actions is the budget authority.

## Publish and hand off

Follow repository workflow: push a feature branch and open a pull request
targeting `main`. Finish all edits before the final push and verify exact-head
CI passes with every job under 20 minutes. Report any failures and whether they
predate the change.

Report retained proof owners, removed duplication/seams, controls and checks
actually run, local and Linux CI timings (before and after), structured
gaps/not-checked scope, and commit/PR/CI state. Further audit batches stay
within the user's requested scope.
