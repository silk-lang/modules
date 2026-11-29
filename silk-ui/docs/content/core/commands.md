# Fibers and services

`update` stays synchronous so the UI never freezes on disk, network, or slow work. So how does a component roll a die, read a file, or check the clock? It spawns a **fiber** on `cx: &mut Cx<Message, never>`. The runtime runs the fiber, and when it finishes, its result arrives back in `update` as a message.

> **Note:** In the loop, fibers are how `update` (or `init`) reaches the outside world and gets an answer back. For things that keep happening over time, see [Subscriptions](/core/subscriptions/). Step 4 of the [tutorial](/core/tutorial/) adds a fiber and a service to a growing app.

## Dice

::demo dice

Press Roll a few times, then Roll 50. The bars count how often each face came up, so the die's odds draw themselves.

::source examples/src/core/dice.silk

## Spawning work from `update`

::source examples/src/core/dice.silk "effect fn update"

When Roll is clicked, `update` does not roll anything itself. It adds one to `self.waiting` and calls `spawnRoll(&mut cx)`.

| Method on `cx` | Behavior |
| --- | --- |
| `cx.spawn(task)` | Runs an independent fiber; delivers its returned `Message` when finished |
| `cx.latest(slot, task)` | Runs in named `slot`, cancelling any previous fiber in that slot |
| `cx.queue(slot, task)` | Runs sequentially after earlier fibers in named `slot` |
| `*WithEnv(&env, task)` | Runs any of the above with a registered capability (`ErasedEnv`) |

Roll 50 is the last branch: one update spawns fifty fibers in a loop, and fifty `Rolled` messages come back into `update` as they complete. Nothing else in the component changes for it.

`init` also receives `cx`, so a component can start fibers right at mount: load saved state, ask for initial data.

## Tasks and slots

::source examples/src/core/dice.silk "effect fn rollTask"

::source examples/src/core/dice.silk "fn spawnRoll"

A task is an `effect fn` that returns `Message ! FiberErr`. It does the async or external work and returns the `Message` that goes to `update` like any other. When a task can fail, encode the outcome in its `Message` variants (`LoadedFile { text }` / `FailedToSave`) and handle both in `update`.

## Services

::source examples/src/core/dice.silk "effect fn roll"

`roll` does not hardcode a platform random source. It asks for a **service**: `Random`, from the standard library's `silk.system.random` (`? &mut Random`).

`Dice` also defines `RandomEnv`, a tiny `Handle` wrapper around `ErasedEnv<&mut Random>`:

::source examples/src/core/dice.silk "pub struct RandomEnv"

If a host or test registers `RandomEnv` on `FiberScheduler`, `spawnRoll` runs `rollTask` against that service (`cx.spawnWithEnv`). Otherwise it falls back to `osRollTask()`, providing `OsRandom` via `Effect.provideMut<Random>(&mut os)`.

| Where the component runs | Who provides `Random` |
| --- | --- |
| In a browser page | `OsRandom`, backed by the browser's `crypto.getRandomValues` |
| In a native window | `OsRandom`, backed by the operating system |
| In a test | `RandomEnv` registered on `FiberScheduler`, giving deterministic numbers |

That last line is the point. Here is the test for `Dice`: it installs a `Loaded` random provider via `RandomEnv` and checks both one roll and fifty:

::source tests/src/core.silk "struct Loaded {"

::source tests/src/core.silk "impl Random for Loaded"

::source tests/src/core.silk "effect fn diceBody"

::source tests/src/core.silk "test effect fn aRollAsksTheDie"

`sched.provideService<RandomEnv>(...)` installs the test die, and `Runtime.mountWithScheduler<Dice, DiceMessage>(move sched)` runs `Dice` on it without changing a line of `dice.silk`.

## Work that takes a while

When a long computation or background thread needs to stream intermediate progress (not just return one final `Message`) or be cancelled explicitly, acquire a `Port<Message>` via `cx.inbox()` (or `cx.port(slot)`) and spawn the task in a named slot with `cx.latest`.

[Background work](/native/background-work/) builds a full app around a worker pool, progress ports, and cancellation.

## Recap

- `update` mutates `&mut Self` synchronously and spawns fibers on `cx` (`cx.spawn`, `cx.latest`, `cx.queue`).
- Each fiber finishes by returning a `Message` into `update`.
- External capabilities use typed Silk services (`? &mut Random`, `? &Clock`, etc.), optionally overridden via `*Env` handles on `FiberScheduler`.
- Swapping the service environment in a test controls the outside world deterministically.

Next: [Subscriptions](/core/subscriptions/).
