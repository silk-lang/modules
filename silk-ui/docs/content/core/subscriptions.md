# Subscriptions

Some messages come from neither the view nor a finished fiber: a timer ticks, a key is pressed while nothing has focus, the window changes size. A component gets those by **subscribing**.

> **Note:** A [fiber](/core/commands/) is for work started because you asked. A subscription is for events that keep arriving while a condition holds. Step 3 of the [tutorial](/core/tutorial/) shows one driving a countdown.

## A stopwatch

::demo stopwatch

Start it and press Lap a few times. The quickest lap turns green and the slowest red.

::source examples/src/core/stopwatch.silk

## Subscriptions are a function of the model

::source examples/src/core/stopwatch.silk "fn subscriptions"

There is no `startTimer` and no `stopTimer`. The component says what it is listening to *for this state*. The runtime asks again after every update, starts what is new, and stops what is gone.

So the timer cannot leak. It runs exactly while `self.running` is true, because that is the only thing the code says.

`subs.every("tick", 100000000, || Message.Ticked)` asks for a message every 100,000,000 nanoseconds (0.1 seconds). The first argument is a **key**: a string unique in this component that identifies this timer across updates.

## The subscriptions there are

| Call | Sends a message |
| --- | --- |
| `subs.every(key, intervalNanos, \|\| ...)` | Every `intervalNanos` nanoseconds |
| `subs.animationFrame(key, \|timeNanos\| ...)` | Once per display frame, for motion the model drives |
| `subs.shortcut("k", modifiers, \|\| ...)` | When a shortcut goes down, wherever focus is |
| `subs.resize(\|width, height\| ...)` | When the root viewport changes size |
| `subs.location(\|path\| ...)` | When the address changes. See [Routing](/core/routing/) |

A native app has a few more, for its menu bar, system appearance, focus and window close requests: see [The shell](/native/shell/).

## Keyboard shortcuts

```silk
import loom.keys { MOD_CONTROL }

fn subscriptions(self: &Self, _props: &(), subs: &mut Subscriptions<Message>) -> () {
  subs.shortcut("s", MOD_CONTROL, || Message.PressedSave)
  subs.shortcut("Escape", 0, || Message.PressedEscape)
}
```

The key is named as the web names it: `"s"`, `"Escape"`, `"ArrowUp"`. The modifiers must match exactly.

While a text field has focus, plain keys belong to the field, so only Escape and chords with Control, Alt or Meta fire. A handler in the view that stops the key wins over a shortcut.

## Ports

When background work or a worker thread needs to push multiple messages into a running component while a fiber runs, `cx.inbox()` (or `cx.port(slot)`) gives you a `Port<Message>`:

```silk
let port = cx.inbox()
cx.latest("worker", workerTask(move port))
```

Calling `port.send(Message.GotProgress { ... })` from another thread wakes the runtime and delivers the message to `update` on the UI thread. Using `cx.port("worker")` ties deliveries to the active run in that slot so cancelled work cannot emit late messages. [Background work](/native/background-work/) shows a complete example.

## Recap

- `subscriptions` is a pure function of the model and props. It runs after every update.
- The runtime starts what the function newly asks for and stops what it no longer asks for. There is no cleanup to write.
- Timers, animation frames, shortcuts, viewport size and location are all subscriptions.
- `Port<Message>` (`cx.inbox()` / `cx.port(slot)`) delivers progress or messages from worker threads safely onto the UI loop.

Next: [Routing](/core/routing/).
