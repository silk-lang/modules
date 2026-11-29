# Background work

Work that takes a while — a large file, a network request, or heavy CPU computation — belongs off the UI thread so the window stays responsive.

In Loom, a component spawns a fiber in a named slot (`cx.latestWithEnv("search", ...)`), passes a `Port<Message>` for intermediate progress, and delegates CPU work onto Loom's worker pool with `compute(...)`. Cancelling the slot (`cx.cancel("search")`) sets a cooperative `Cancel` flag and drops stale work automatically.

## Search

::shot native-search "The worker is at 40 percent. The window stays responsive, and Cancel works. A Silk program has no threads in a page yet, so this example is shown in pictures."

::shot native-search-done "The worker posted its answer."

The component counts the primes below five million. That takes a few seconds, and the window never stops responding.

::source examples/src/native/search.silk

## The component's side

The component knows nothing about threads. It declares a `Worker` service and `WorkerEnv` capability:

::source examples/src/native/search.silk "pub service Worker"

And a task wrapper that invokes it:

::source examples/src/native/search.silk "effect fn workerTask"

In `update`, `ClickedStart` obtains `let port = cx.inbox()` and starts the fiber with `cx.latestWithEnv("search", &worker.env, workerTask(5000000, move port))`. `ClickedCancel` sets `self.running = false` and cancels the slot via `cx.cancel("search")`.

## Late answers

::source examples/src/native/search.silk "effect fn update"

A worker that was told to stop may already have posted something onto the port before noticing cancellation. The component guards against that in plain state: progress and answers only take effect while `self.running` is true.

## The app's side

::source examples/apps/search/src/main.silk

This is where Loom's worker pool comes in.

- `Threads` implements `Worker` by calling `loom.pool.compute(SearchJob { limit, port: move port }, count)`.
- `port.send(Message.GotProgress { ... })` pushes a typed `Message` from the pool thread directly to the component inbox and wakes the UI loop.
- `cancel: &Cancel` lets `count` check `cancel.isCancelled()` periodically and exit early when cancelled.

::source examples/apps/search/src/main.silk "fn count"

The worker owns everything it touches: `limit`, `port`, and `cancel`. It shares nothing with the UI thread except typed messages sent through `Port<Message>`.

```sh
silk task native demo docs/examples/apps/search
```

## Why it is built this way

There is no shared model state to lock, because `self` is only ever touched by `update` on the UI loop.

And the component stays fast to test deterministically. A test installs a `Counted` service via `WorkerEnv` that parks without spinning OS threads, captures `Port<SearchMessage>` via `SearchInboxSlot`, and verifies both cancellation cleanup (`CancelGuard`) and late-message filtering:

::source tests/src/native.silk "struct Counted {"

::source tests/src/native.silk "effect fn searchBody"
