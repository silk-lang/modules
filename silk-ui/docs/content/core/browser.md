# In the browser

A Silk UI program runs in a web page as WebAssembly. The page gives it real DOM nodes, so the browser does layout, text, focus, scrolling and accessibility, and your program does what it always does.

> **Note:** This is the host side of the picture in [Silk UI at a glance](/core/): the program stays the same, and the page provides the screen and the services.

This page builds the dice component from [Fibers and services](/core/commands/) for the web. It is four files.

## The component

The component is `dice.silk`, unchanged. It uses `OsRandom` when no test `RandomEnv` is provided, and knows nothing about browsers.

## The entry point

::source examples/apps/dice-web/src/main.silk

This file is everything that is specific to the browser.

- `open` and `call` are the two functions the page calls. `open` runs once and mounts the root component. `call` runs for everything after: an event, a timer, a new location. You write them once and never touch them again. The two type arguments are your component and message types (`<Dice, Message>`).
- `OsRandom` (used inside `dice.silk`) is the standard library's provider of `Random`, the same one a native app uses: in a page it asks the browser's `crypto.getRandomValues`. Nothing about it is specific to the browser.
- The `static if` around the two functions keeps them out of any build that is not WebAssembly, because only a page calls them.
- `Allocator.systemAllocatorProvider()` gives the WebAssembly runtime its allocator.

## The page

::source examples/apps/dice-web/web/index.html

`mount` loads the program into an element. It supplies the functions the standard library's providers import, such as the random bytes `OsRandom` asks for, so this page passes nothing else. A component that calls functions of its own page passes them as `imports`, as the next section shows.

| Option | What it is |
| --- | --- |
| `wasm` | Where the program is |
| `root` | The element it draws in |
| `imports` | Functions of the page that the program calls |
| `fonts` | Font families by number, for `css.fontFamilyNumber(1)`: `{ 1: "Inter, sans-serif" }`. A program's own fonts are `Font`s and need nothing here |
| `loaders` | Loaders for URL schemes of the app's own: `{ db: async (url) => blob }` for `h.image("db:42")` or a font face |
| `base` | The path the site lives under, such as `"/docs"` |

## The manifest

::source examples/apps/dice-web/silk.toml

`loom_dom` is the browser backend. The third dependency is this site's examples, where `dice.silk` lives. In a package of your own the program would sit in `src/` next to `main.silk`.

## Build and serve

::source examples/apps/dice-web/build.sh

```sh
docs/examples/apps/dice-web/build.sh serve
```

The build makes three files: the program as `dice.wasm`, the page, and `silk-ui-dom.js`, the small script that connects the two. Any static file server can serve them.

## Talking to JavaScript

When the standard library has the capability, such as `Random` or a clock, its provider already works in a page. For something only your page can do, import a host function into a Silk service and call it from a fiber spawned on `cx`:

```silk
unsafe extern "C" fn hostShare(bytes: ?[*]const u8, length: usize) -> () as "app#share"
```

and pass the implementation in `mount(...)` via `imports`:

```js
await mount({
  wasm: "./app.wasm",
  root: document.getElementById("app"),
  imports: {
    app: {
      share: (pointer, length) => { ... },
    },
  },
});
```

## Pages that are there before the program

A component can be drawn to markup ahead of time, on a server or at build time, and the page can show that markup while WebAssembly loads. When it has loaded, `mount` adopts the nodes that are already there instead of making new ones.

```silk
let mut html = Html.make()
let markup = run render<Dice, Message>(&mut html, "/")
```

`render<Component, Message>(&mut html, path)` mounts the root component up to its first view at `path` and returns the markup. Put it inside the element that `mount` gets as `root`.

This site is built that way. Every page is an `index.html` with its content already in it, so it shows at once, works without JavaScript for reading, and is taken over by the program when that arrives. The site's source is in `docs/` of the repository, and `docs/src/main.silk` is its entry point.

## What is different from a native window

The program is the same, and it behaves the same. A few things differ because the browser is in charge of them:

- Text is laid out by the browser, with the fonts the page has.
- `css.raw` values go to the browser as they are, so everything CSS can do is available.
- There is one window. A program that declares more [windows](/native/windows/) hears that they failed to open.

## Recap

- The program compiles to WebAssembly and a small script mounts it on real DOM nodes.
- The entry point exports two functions and provides the program's services.
- Pages can be drawn to markup ahead of time and taken over when the program loads.
- The same program runs in a native window with a different host.

Next: [Native apps](/native/).
