# Testing

A Silk UI program is a model, messages, and functions between them. A test needs no window, no browser and no mocks of the screen. It sends messages and looks at the model.

> **Note:** Tests are where the rules pay off: one model, messages as the only input, and the world behind services. Step 5 of the [tutorial](/core/tutorial/) tests a whole app this way.

All the tests on this page are the real tests of the examples in these docs. They run on every change to the repository.

```sh
silk test --manifest-path docs/tests/silk.toml --root src/tests.silk
```

## Messages in, model out

::source tests/src/core.silk "effect fn counterBody"

::source tests/src/core.silk "test effect fn theCounterCounts"

Step by step:

1. `VirtualClock.make()` creates a simulated clock, and `Runtime.mount<Counter, CounterMessage, VirtualClock>(&mut clock)` mounts the component without real wall time.
2. `rt.start(&mut page)` renders the initial view. `Html.make()` is a DOM-markup backend in memory, which is all a test needs.
3. `rt.sendRoot<Counter, CounterMessage>(message)` queues a message on the root component, exactly as a click would.
4. `settleAll(&mut rt, &mut page, &mut clock)` calls `rt.turn(&mut page, &mut clock)` until all queued messages, spawned fibers, and re-renders are idle.
5. `counterCount(&rt)` reads the state via `rt.withRootModel<Counter, CounterMessage, i64>(...)`.

The test function itself, marked `test effect fn`, only provides what the body needs. Here that is `Allocator`.

## Fibers and services

A component that uses services can run against test implementations registered on `FiberScheduler`, as [Fibers and services](/core/commands/) showed for `Dice`:

::source tests/src/core.silk "test effect fn aRollAsksTheDie"

Using `FiberScheduler.makeInlineForClock<VirtualClock>(&mut clock)`, `sched.provideService<RandomEnv>(...)`, and `Runtime.mountWithScheduler`, `settleAll` runs the spawned fibers inline on the test thread and checks the whole round trip: the click message, the spawned fiber, the fake `Random` service, the `Rolled` message, and the updated model.

## Time

A test does not wait for timers. It advances `VirtualClock`.

::source tests/src/core.silk "effect fn stopwatchBody"

`clock.advanceNanos(150000000)` moves the virtual clock forward by 150 ms, and `rt.turn(&mut page, &mut clock)` fires due timers and processes the resulting updates. `rt.nextDeadline()` reports when the next timer is due, or `None` when no timer is active.

## Clicking and typing for real

The tests above send messages directly. That is fast and covers `update`, but it skips the view: nothing checks that the button is there, or that clicking it sends the right message.

The harness closes that gap. It mounts the component on a real `UiTree` with real layout and feeds it pointer and keyboard input the way a window does.

::source tests/src/core.silk "effect fn todoBody"

- `click<VirtualClock>(&mut rt, &mut tree, &mut clock, viewport, "draft")` finds a node by its test id, its label or its text, and clicks its middle. It returns false when there is no such node.
- `typeText<VirtualClock>` types into whatever has focus.
- `press<VirtualClock>` presses a key.

If the field were covered by another node, or the button were off screen, the click would miss and the test would fail. That is the kind of bug a message-only test cannot find.

| From `loom_tree.harness` | Does |
| --- | --- |
| `click`, `clickRole`, `clickAt` | Clicks a node by name, by role and name, or at a point |
| `typeText`, `press` | Types text, presses a key |
| `hover`, `drag`, `wheel` | Moves, drags and scrolls |
| `snapshot` | The whole tree as text, to compare with a saved one |

## Which kind to write

| Test | Good for |
| --- | --- |
| Messages in, model out | The logic of `update`. Write many of these |
| With fake services | Fibers and what the component does with their answers |
| With the harness | The few paths where the view matters: forms, keyboard, focus |

Native apps add one more tool, `ShellCoordinator` on `FiberScheduler` that records shell requests and answers parked dialogs without opening a window: see [Testing without a window](/native/testing/).

## Recap

- Mount with `Runtime.mount` (or `Runtime.mountWithScheduler`), queue messages with `sendRoot`, settle with `rt.turn`, and read state via `withRootModel`.
- Register test `*Env` services on `FiberScheduler.makeInlineForClock` to control external capabilities.
- Move virtual time with `clock.advanceNanos(...)` + `rt.turn(...)` and the route with `rt.navigate(...)`.
- Use `loom_tree.harness` for the paths where layout, focus, and pointer hit testing matter.

Next: [In the browser](/core/browser/), or [Native apps](/native/).
