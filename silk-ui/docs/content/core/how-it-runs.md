# How a program runs

A Silk UI program is a loop. This page follows one click around it, then shows the two other ways a message can arrive.

> **Note:** This is the mechanics behind the loop drawn in [Silk UI at a glance](/core/). Read that first if you have not seen the whole picture.

## One click, all the way around

Take the counter from [Your first program](/core/first-program/). The user clicks `+`.

```text
        the user clicks +
               │
               ▼
   Message.ClickedIncrement
               │
               ▼
   update(&mut self, props, message, cx)
               │
               ▼
   view(&self, props, h)  ──▶  a description of the screen
                                      │
                                      ▼
                        compared with the last one,
                        and only the difference is applied
```

1. The click lands on a node built with `.onClick(Message.ClickedIncrement)`. The runtime takes that message.
2. The runtime calls `update` with `&mut self`, `&props`, the message, and `cx`. `update` mutates the component's state.
3. The runtime calls `view` with `&self`, `&props`, and `h: &View<Message>`. `view` returns a `Node<Message>` describing the whole screen.
4. The runtime compares that description with the previous one and applies the difference. Here, one text changes from `0` to `1`.

Then nothing happens until the next message. The component never polls and never re-renders on its own.

## Everything is a message

A click is one source of messages. There are three in all.

| Source | Example | Covered in |
| --- | --- | --- |
| The view | A click, a key, typed text | [Events and input](/core/events/) |
| A fiber | A background computation finished, a file was read, a random roll arrived | [Fibers and services](/core/commands/) |
| A subscription | A timer ticked, the address changed | [Subscriptions](/core/subscriptions/) |

All three end in the same place: one message, handed to `update`. So `update` is the complete list of everything that can happen to your component. Reading it from top to bottom is reading the component's behavior.

## What a component is made of

A Loom UI unit implements `Component<Props, Message, Output>`. The first three methods are required; the rest are optional with default implementations.

```silk
impl Component<Props, Message, Output> for Model {
  effect fn init(props: &Props, cx: &mut Cx<Message, Output>) -> Self
    ! OutOfMemoryError ? &mut Allocator
  effect fn update(self: &mut Self, props: &Props, message: Message, cx: &mut Cx<Message, Output>) -> ()
    ! OutOfMemoryError ? &mut Allocator
  fn view(self: &Self, props: &Props, h: &View<Message>) -> Node<Message>

  // Optional.
  effect fn propsChanged(self: &mut Self, old: &Props, props: &Props, cx: &mut Cx<Message, Output>) -> ()
  fn shares(self: &Self, props: &Props, out: &mut Shares) -> ()
  fn subscriptions(self: &Self, props: &Props, subs: &mut Subscriptions<Message>) -> ()
  fn windows(self: &Self, props: &Props, w: &mut Windows<Message>) -> ()
  fn fonts(self: &Self, props: &Props, fonts: &mut Fonts) -> ()
}
```

| Method | Answers the question |
| --- | --- |
| `init` | What state does the component start with? |
| `update` | What changes (and what fibers start) when this message arrives? |
| `view` | What does the screen show now? |
| `propsChanged` | What updates when the parent passes new props? |
| `shares` | What shared values does this component expose to descendants? |
| `subscriptions` | What is the component listening to now? |
| `windows` | Which extra windows are open now? |
| `fonts` | Which font faces and families does this component use? |

Notice the word "now" in `view`, `subscriptions` and `windows`. They are all pure functions of the model and props. You never start a timer or open a window imperatively: you update your state so the timer or window is declared, and the runtime makes the world match.

A standalone root component has no parent props and emits no parent outputs, so its header is `impl Component<(), Message, never> for Model`.

## Why `view` and `update` stay disciplined

`view` cannot read a file, start a fiber, or mutate the model. The compiler enforces that: its signature is a pure `fn` taking `&Self`, `&Props`, and `&View<Message>`.

- `view` maps model + props to a `Node<Message>` description.
- `update` runs inside `Cx<Message, Output>`. Its signature asks only for `&mut Allocator`, and async I/O runs in spawned fibers on `cx` rather than blocking the UI loop.

That is why a component can be [tested](/core/testing/) with a `VirtualClock` and no window, and why the same component runs in a native window and in a browser.

## Where it runs

One `Runtime` drives mounted components and talks to a **backend**: the thing that actually puts nodes on a screen. There are three, and your component is the same for all of them.

| Backend | Draws with | Used for |
| --- | --- | --- |
| The UI tree | Its own layout, text and GPU renderer | [Native apps](/native/) |
| The document | Real DOM nodes in a page | [The browser](/core/browser/) |
| Markup | Text | Server rendering and static sites, like this one |

This site is a Silk UI component. The page you are reading was drawn to markup when the site was built, and the same component took it over when it loaded.

## Recap

- Everything that happens becomes one message, handed to `update`.
- Messages have three sources: the view, spawned fibers (`Cx`), and subscriptions.
- `view`, `subscriptions` and `windows` are pure functions of the model. The runtime makes the world match what they return.
- `view` is pure and `update` dispatches I/O through `cx` fibers, so components test and port cleanly.

Next: [Views](/core/views/).
