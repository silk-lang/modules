# Composition

Most of the time, splitting a UI means splitting its view into functions, as in [Views](/core/views/). When part of the screen needs private state of its own and you want to use it in more than one place, make it a **child component**.

> **Note:** This is question 6 of [Thinking in Silk UI](/core/thinking/), and it comes last for a reason: most views need few child components or none.

## An order

::demo order

The three lines are the same stepper component, mounted three times. Each owns its own quantity and knows nothing about its parent. The item count, total, delivery bar, and Clear button belong to the parent `Order`.

::source examples/src/core/order.silk

## The child component

::source examples/src/core/order.silk "pub struct StepperProps"

::source examples/src/core/order.silk "pub struct Stepper {"

A child component implements `Component<StepperProps, StepperMessage, StepperOutput>` just like a root component, except it accepts `Props` from its parent and can emit `Output` events back up.

## Mounting children from the parent

The parent does not store each child's model in `Order`:

::source examples/src/core/order.silk "pub struct Order"

The parent's messages handle what children emit and the parent's own actions:

::source examples/src/core/order.silk "pub union Message"

In `view`, the parent mounts each child with `h.childOn<Stepper>(props, onOutput)` (or `h.child<C>(props)` when the child has `Output = never`):

```silk
h.childOn<Stepper>(
  StepperProps { label: "Flat white", price: 450, clearSeq: self.clearSeq },
  |out: StepperOutput| Message.StepperChanged { out: move out },
)
```

The runtime owns each mounted child instance by position (and `.key(...)` in lists), running `init` on first mount and preserving its internal state (`Stepper.quantity`) across parent re-renders.

## Child outputs (`cx.emit`)

::source examples/src/core/order.silk "pub union StepperOutput"

::source examples/src/core/order.silk "effect fn update"

When the user clicks `+` or `-` on a stepper, `Stepper.update` mutates `self.quantity` and emits an output through `cx.emit(StepperOutput.Changed { by, cost })`. The mapper lambda in `h.childOn` wraps that output into `Message.StepperChanged { out }` for `Order.update`, which updates the order totals:

::source examples/src/core/order.silk "fn count"

## Parent props (`propsChanged`)

::source examples/src/core/order.silk "effect fn propsChanged"

The other direction is props. When the parent clicks Clear, `Order.update` increments `self.clearSeq` and resets its totals. On the next view pass, each `Stepper` receives updated `StepperProps`; `propsChanged` compares `old.clearSeq != props.clearSeq` and resets `self.quantity = 0`.

## Two boundaries

| Direction | Mechanism | How |
| --- | --- | --- |
| Child internal state | Component loop | Child's own `Message` -> `Stepper.update` |
| Child to parent | `Output` | `cx.emit(out)` mapped by `h.childOn<C>(props, mapOut)` |
| Parent to child | `Props` | Passed to `h.childOn` / `h.child`; observed in `propsChanged` |

Each mounted child also keeps its own `subscriptions`, `windows`, `fonts`, and spawned fibers on `cx` — the parent does not manually plumb or wrap them. For data shared across several levels without passing props through every layer, `shares` and `cx.tryGet` / `cx.get` let ancestors expose values down the component tree.

> **Note:** Reach for a child component when a part has private state of its own *and* benefits from isolation or reuse. For everything else, a view function and fields in the parent's model are simpler.

## Recap

- A child component is an ordinary `Component<Props, Message, Output>` mounted with `h.child<C>` or `h.childOn<C>`.
- The runtime keeps each child's model, fibers, and subscriptions automatically; the parent does not hold child state fields.
- Parents send data down via `Props` (reacted to in `propsChanged`), and children notify parents via `cx.emit(out)`.
- Prefer view functions until a part has private state and several uses.

Next: [Testing](/core/testing/).
