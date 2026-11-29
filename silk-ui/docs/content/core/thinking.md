# Thinking in Silk UI

Knowing what a `Component`, a message and a fiber are is one thing. Looking at an empty file and deciding what yours should be is another. This page is a method for that: six questions, asked in order, that take you from an idea to a component.

The running example is Focus, the app from the [tutorial](/core/tutorial/):

::demo focus-4

## 1. What does the app have to remember?

Write down everything on the screen that can differ from one moment to the next. For Focus:

- the tasks, and which are done
- the text in the field
- how many tasks are open
- which task is being worked on
- the time left in the session
- how many sessions each task has had
- the log of finished sessions
- which button the pointer is over

Now cross out what you do not need to store. Ask of each one:

| Question | If yes |
| --- | --- |
| Can it be computed from other things on the list? | Compute it in the view. Do not store it |
| Does the runtime already track it? Hover, focus, pressed, scroll position | Use a [style variant](/core/styling/). Do not store it |
| Is it the same forever? | It is a constant, not state |

The open count goes: it is computed from the tasks. Hover goes: the runtime knows. What remains is the model.

::source examples/src/focus/step4.silk "pub struct Focus"

Be strict here. Every stored value that could have been computed is a place where two parts of your app can disagree. A small model is the cheapest bug prevention you have.

**Make impossible states hard to write.** Focus stores the focused task as one id, and zero for none. It could have put a `focused: bool` on every task, and then two tasks could be focused at once and every update would have to prevent that. Shape the model so that the wrong states have no way to be written down.

## 2. What can happen?

List every event the app must react to. Not what the app does: what happens to it.

- the user typed in the field
- the user submitted the field
- the user clicked a checkbox
- the user clicked Focus
- the user clicked Stop
- a second passed
- the time of day arrived

Each one becomes a variant of `Message`, named in the past tense.

::source examples/src/focus/step4.silk "pub union Message"

Why past tense matters: a message named `StartTimer` invites you to think the sender decides what happens. A message named `ClickedFocus` leaves that decision where it belongs, in `update`. When the same click should later also clear the draft or write to the log, you change one branch of `update` and no view code.

Two checks for this list:

- **Two ways to do the same thing are one message.** Enter and the Add button both send `SubmittedDraft`.
- **Things the user did not do are messages too.** A tick and an answer from the clock sit in the same list as the clicks.

## 3. What does each event change?

Now write `update`, one branch per message. Each branch answers: given the model as it was, what is the model after this?

::source examples/src/focus/step4.silk "effect fn update"

Keep each branch about the model. If a branch wants to do something that is not "update state now", such as reading the time or saving a file, that is a sign you need a fiber on `cx` and a service, and question 5 covers it.

When `update` grows, move branches into helper functions, the way `toggle` and `finish` are here. They are plain functions that take `&mut Self`. No framework feature is involved.

## 4. What does the model look like?

Write `view` as if the model were a photograph you are describing. For each part of the screen, ask what in the model decides it.

| Part of the screen | Decided by |
| --- | --- |
| The text in the field | `self.draft` |
| The rows | `self.tasks`, one row each |
| A row's right side | Whether `self.focused` is this task, another task, or none |
| The open count | `open(self)` |
| The log | `self.log` |

Conditions in a view are ordinary `if` expressions that return nodes. To hide something, use `h.none()`.

::source examples/src/focus/step4.silk "fn row"

Split the view into functions whenever a piece has a name: `row`, `logged`. A function taking `&View<M>` is the unit of reuse. You almost never need more than that.

## 5. What does the app need from the outside world?

Go through the model and the messages and mark everything that touches something outside your component. For each, ask one question: **does it happen once because I asked, or does it keep happening while some condition holds?**

| The app needs | Once, or while? | So it is a |
| --- | --- | --- |
| The time of day when a session ends | Once | Fiber spawned on `cx` |
| A tick every second during a session | While a task is focused | Subscription |
| Saving the tasks after a change | Once per change | Fiber spawned on `cx` |
| Loading the tasks at startup | Once | Fiber spawned from `init` |
| Key presses for a shortcut | While the app runs | Subscription |
| The window's size | While the app runs | Subscription |
| A server's reply | Once | Fiber spawned on `cx` |
| Messages streamed from a worker | While work runs | `Port<Message>` via `cx.inbox()` |

A **fiber** (`cx.spawn`, `cx.latest`, `cx.queue`) is started from `update` or `init`, runs asynchronously, and completes by delivering one message. A **subscription** is declared by `subscriptions`, and sends messages for as long as the function keeps declaring it.

::source examples/src/focus/step4.silk "fn subscriptions"

The mistake to avoid is spawning an imperative loop to manage a "while" need: a "start timer" helper paired with a "stop timer" helper on every exit branch. Then your code has to remember to stop it on every path. With a subscription there is nothing to remember, because the timer's existence is computed from the model like everything else.

For each external dependency inside a fiber, name the **service** it needs as narrowly as you can: `Clock`, not `System`. Registering an optional `*Env` wrapper on `FiberScheduler` makes tests swap that service cleanly.

## 6. Does any part need to be its own component?

Usually not. This question comes last on purpose.

Start with one `Component`, one `Message` and view functions. That scales further than you would expect, because view functions already give you reuse and helper functions already keep `update` readable.

Reach for a [child component](/core/composition/) (`h.child` / `h.childOn`) when both of these are true:

- the part has state of its own that the rest of the app never looks at, and
- you use it in more than one place, or want to isolate it behind props and outputs.

A stepper control used on five screens qualifies. A settings page used once does not: it is a view function and a few fields.

## The method on one page

1. **Remember:** list what changes, cross out what can be computed. That is the model.
2. **Happen:** list the events, in the past tense. That is `Message`.
3. **Change:** one branch per message. That is `update`.
4. **Look:** describe the model. That is `view`.
5. **Outside:** once is a fiber on `cx`, while is a subscription.
6. **Split:** only when a part has private state and several uses.

## Which tool do I need?

| I want to | Use | Page |
| --- | --- | --- |
| Show something only sometimes | An `if` in the view (or `h.none()`) | [Views](/core/views/) |
| Show a list | `h.each`, chaining `.key(...)` when rows can move | [Views](/core/views/) |
| Reuse a piece of UI | A function that returns a `Node<M>` | [Views](/core/views/) |
| Change a look on hover, press or focus | `.hover`, `.active`, `.focusVisible` | [Styling](/core/styling/) |
| Change a look because of my data | An `if` around `.style(...)` | [Styling](/core/styling/) |
| React to a click or a key | A message | [Events](/core/events/) |
| Read what the user types | `.onInput`, and a field in the model | [Events](/core/events/) |
| Fetch, save, read the time, roll a die | A fiber on `cx` and a service | [Fibers and services](/core/commands/) |
| Tick, listen for keys, follow the window size | A subscription | [Subscriptions](/core/subscriptions/) |
| Have several pages with addresses | A route in the model | [Routing](/core/routing/) |
| Reuse a part that has its own state | A child component (`h.child` / `h.childOn`) | [Composition](/core/composition/) |
| Check that it works | `Runtime.mount`, `sendRoot`, `withRootModel` | [Testing](/core/testing/) |

## Common mistakes

**Storing what you can compute.** A `count` next to the list it counts, a `isValid` next to the text it validates. Compute them in the view or in a function like `open`.

**Messages that give orders.** `SetDone { id, value }` makes the view decide the outcome. `ClickedToggle { id }` reports the click and lets `update` decide.

**Spawning a timer manually when the need is "while".** If you are spawning a loop to start something and cancelling it in three `update` arms to stop it, you want a subscription.

**Doing work in `view`.** `view` runs after every update. Sorting a list of ten items there is fine. Parsing a file is not: do it once in `update` or a fiber and store the result.

**Splitting too early.** Three child components with props and outputs between them, for a screen that was one component with fifteen fields. Split when the private state and the reuse are both real.

**Hiding state from the model.** A value kept in a service or a global "to keep the model small" is state the view cannot see and a test cannot check. If the screen depends on it, it belongs in the model.
