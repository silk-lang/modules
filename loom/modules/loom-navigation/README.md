# Loom Navigation

A stack of screens for Loom components: push, pop, modals, sheets, links, and CSS transitions,
modeled after native navigation controllers.

```silk
import loom_navigation.lib {
  Action,
  LeavingProps,
  LeavingSlot,
  NavMessage,
  Out,
  Presentation,
  Screen,
  ScreenSlot,
  SlotOut,
  SlotProps,
  Stack,
  closeReply,
  header,
  navReply,
}
```

## Screens

A screen type implements `Screen<M>`: `start` (for initial async loading), `update`, `view`,
`cloneScreen`, and optional `subscriptions`, `presentation`, `back`, `shown`, `covered`, `path`,
and `open`.

Inside `start` and `update`, a screen has a `Cx<M, O>` handle (`cx.latest`, `cx.spawn`,
`cx.queue`, etc.) and returns `Option<Action<Self>>` to drive the stack:

```silk
PageMsg.Opened { id } => {
  return Option<Action<Self>>.Some {
    value: Action<Self>.Push { screen: Page.Article { id: id, loaded: false } },
  }
}
PageMsg.Closed => {
  return Option<Action<Self>>.Some { value: Action<Self>.Pop }
}
```

Supported actions are `Push`, `Pop`, `PopTo { key }`, `PopToRoot`, `Replace`, and `Reset`.
Optional `Screen` hooks specify how a screen presents (`Presentation.Push`, `Modal`, `Sheet`,
or `Instant`), intercept back presses inside the screen (`back`, e.g. unsaved edits), and react
when covered (`covered`) or revealed again (`shown`).

A screen's root node should expand to fill its frame (`css.flexGrow(1.0)`,
`css.minHeight(px(0.0))`), and modals/sheets should paint an explicit background because screens
overlap during transitions. The `header(h, title, back)` helper renders a standard header row
with a title heading (`Role.Heading`, level 1) and an optional Back button.

## Screen Slots

Each live screen on the stack runs inside its own child `Component`, isolated by entry key. To
mount `Screen<M>` entries with concrete `Component` types, define thin slot wrappers delegating
to `ScreenSlot<S, M>` and `LeavingSlot<S, M>`:

- `PageSlot`: implements `Component<SlotProps<Page>, PageMsg, SlotOut<Page>>` delegating `init`,
  `update`, `propsChanged`, `view`, and `subscriptions` to `ScreenSlot<Page, PageMsg>`.
- `PageLeaving`: implements `Component<LeavingProps<Page>, PageMsg, ()>` delegating `init`,
  `update`, and `view` to `LeavingSlot<Page, PageMsg>`.

Every live entry keeps its component state, nodes (scroll, focus), subscriptions, and `Cx` fibers
until popped or reset; popping unmounts its slot and cancels any active fibers on it, while
`LeavingSlot` renders a frozen snapshot for the duration of the exit animation. Screens fully
covered under a settled opaque screen remain mounted with `Visibility.Hidden` and `.inert(true)`.
Screens under a `Presentation.Sheet` remain visible and `.inert(true)`.

## The Stack

`Stack<S, M>` is stored directly in the parent `Component`'s state:

```silk
let stack = Stack<Page, PageMsg>.of(Page.Feed { loaded: false }).withLinks()
stack.syncLocation(&mut cx)
```

Wire the parent `Component` to `Stack` across its four hooks:

- `update`: forward child outputs (`h.childOn<PageSlot>(...)`) with
  `self.stack.slot(move event, &mut cx)`, control messages (`Back`, `Escape`, `Settled`,
  `Located`) with `self.stack.deliver(move nav, &mut cx)`, and direct actions with
  `self.stack.perform(move action, &mut cx)`. When `Back` or `Pop` happens on the root entry,
  the stack returns `Option<Out>.Some { value: Out.Exit }`.
- `view`: call `self.stack.view(h, mountLive, mountLeaving, onBack, onNav, onClose)` where
  `mountLive` mounts `h.childOn<PageSlot>(...)` and `mountLeaving` mounts `h.child<PageLeaving>(...)`.
- `subscriptions`: call `self.stack.subscriptions(&mut subs, onSettle, onLocation)` so the stack
  receives transition-settle timers (`DURATION = 0.28`s, settle window `320ms`) and route
  location updates.

Navigation input & transitions:

- `NavMessage.Back` triggers the top screen's `back()` message if present; otherwise it pops
  (or returns `Out.Exit` on the root screen).
- When `entries.length() > 1`, `Stack.view` attaches `.onNavigate(onNav)` using `navReply`,
  handling `detail == 0` navigate requests (such as `Alt+Left` / `Cmd+[` or mouse back) and
  stopping propagation at the stack that handles it. Nested or adjacent stacks answer from the
  innermost target outward.
- When `withEscape` is enabled (the default) and the top entry is a `Presentation.Sheet`,
  `Stack.view` attaches `.onCloseRequest(onClose)` using `closeReply` so `Escape` requests go
  through `back()` / `Pop` (`.withEscape(false)` disables Escape closing).
- Screens animate with CSS `translate` and `opacity` transitions (`transition` + `starting`),
  which run on the render thread independently of UI-thread stalls. `.withoutMotion()` disables
  transitions and clears leaving snapshots immediately.

## Links

Calling `.withLinks()` keeps Loom's router location and the stack synchronized:

```silk
fn path(self: &Self) -> Option<String> { ... }   // e.g. Some("/article/7"); None for a sheet
fn open(path: string) -> Option<Page> { ... }    // parse path into an initial Page
```

- `h.link("/article/7")` navigates to a route when clicked.
- The reported location tracks the topmost screen whose `path()` returns `Some` (so a sheet
  returning `None` leaves the underlying screen's path active).
- When `Subscriptions.location` fires from browser history or `Runtime.navigate`, the stack pops
  back to an existing entry matching that path, or pushes the screen returned by `open(path)` if
  it does not already match. Unknown paths (`open` returning `None`) are ignored.

## Demo

`demo/src/main.silk` implements a Reader app backed by `loom_window.program` (`Window.make`,
`systemFonts`, `show`, `failed`, `launch`) and `loom.pool.compute` + `loom.cancel.Cancel`:

- Feed and article loaders run on worker threads inside `cx.latest(...)`, keeping the window
  interactive while loading and cancelling cleanly on early `Back`.
- Article `31` intentionally stalls the UI thread for `1.2` seconds on open so you can watch
  the render-thread slide transition continue smoothly.
