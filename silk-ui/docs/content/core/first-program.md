# Your first program

This page reads one small program from top to bottom: a counter. It is the smallest thing that is still a whole Silk UI program, and every bigger program has the same parts.

> **Note:** New here? [Silk UI at a glance](/core/) shows how all the parts fit before you read any code. This page then takes the smallest program apart, and the [tutorial](/core/tutorial/) builds a bigger one step by step.

## The program

Here it is, running. Click the buttons.

::demo counter

And here is all of its code. Nothing is left out.

::source examples/src/core/counter.silk

The rest of this page walks through it, one part at a time.

## The model

::source examples/src/core/counter.silk "pub struct Counter"

The **model** is everything the program remembers. Here that is one number.

There is no other state anywhere: no fields on components, no hooks, no stores. If the screen shows something, it is in the model or computed from it. That is what makes a Silk UI program easy to reason about. To know what the screen shows, you look at one value.

## Messages

::source examples/src/core/counter.silk "pub union Message"

A **message** says that something happened. The counter has three, one for each button.

Name messages as facts, in the past tense: `ClickedIncrement`, not `Increment`. A message does not say what to do. It says what the user did, and `update` decides what that means.

## Update

::source examples/src/core/counter.silk "effect fn update"

`update` takes `&mut Self`, the component's props (`_props`), one `Message`, and `cx: &mut Cx<Message, never>`. It is the only code that changes the model, so when a value is wrong there is exactly one place to look.

Simple updates mutate `self` directly. When a message needs asynchronous work or navigation, `update` calls methods on `cx`: spawning [fibers](/core/commands/) or calling `cx.navigate(...)` (see [Routing](/core/routing/)).

## Init

::source examples/src/core/counter.silk "effect fn init"

`init` returns the initial model. It runs once, when the component mounts.

## View

::source examples/src/core/counter.silk "fn view"

`view` takes `&Self`, `&()`, and `h: &View<Message>`, and returns a `Node<Message>`. It is a pure function: the same model always gives the same screen. It never changes anything, it only describes.

`h` is the builder you describe the screen with. `h.row()` creates a box that lays its children out in a row, and `h.number(self.count)` shows a number as text. Methods chain directly on the returned `Node<Message>`: `.testId("count")`, `.style(&[...])`, and `.children(&[...])`. The count sits in a row of its own so that it can be centered in a fixed width, keeping the buttons still while the number grows.

The view is called again after every update. That sounds expensive and is not: Silk UI compares the new description with the last one and changes only what differs. Clicking `+` changes one text node.

## A view function

::source examples/src/core/counter.silk "fn button"

For reusable pieces that need no private state of their own, write a plain function returning `Node<Message>`. This one takes `h`, a label, and the message a click sends.

`.onClick(move message)` attaches an event handler to the button: it says which message the runtime delivers when this node is clicked. `.style(&[...])` sets the base look, and `.hover(&[...])` sets the look while the pointer is over it.

## The whole loop

| Part | What it is | When it runs |
| --- | --- | --- |
| `init` | The initial model | Once, at mount |
| `view` | The screen, for a model | After every update |
| `update` | How a message changes the model | For every message |

The user clicks, a message goes to `update`, `update` mutates `self`, and `view` draws the updated state. Then the component waits for the next message. [How a program runs](/core/how-it-runs/) follows one click all the way around.

## Run it yourself

The component above knows nothing about where it runs. The quickest way to run one is the Loom template, whose `silk/app.silk` is this counter:

```sh
silk init my-app -t ui-loom
cd my-app
silk dev
```

The window restarts when you change `silk/app.silk`. [Get started](/start/) has the rest: building, and running the same app in a browser page.

The template's tasks write the host for you: the few lines that open a window or mount the component in a page. To see what is in one, [your first window](/native/) writes it by hand, and [in the browser](/core/browser/) does the same for a web page.

To use Loom in a package of your own, add it to `silk.toml`:

```toml title="silk.toml"
[dependencies]
loom = { git = "https://github.com/silk-lang/loom.git", rev = "<a commit>", path = "modules/loom", package = "loom" }
```

Loom lives in its own repository, [silk-lang/loom](https://github.com/silk-lang/loom). The examples in these docs, under `docs/examples` of silkui, name it the same way.

## Recap

- A `Component<(), Message, never>` holds state in `Self` and implements `init`, `update`, and `view`.
- **Messages** are the only way state changes, and `update` is the only place it does.
- `view` describes the screen with chained builders on `View<Message>` and `Node<Message>`. It never mutates anything.
- Reusable stateless UI is a function that returns a `Node`.

Next: [build something bigger](/core/tutorial/), or see [how the loop runs](/core/how-it-runs/).
