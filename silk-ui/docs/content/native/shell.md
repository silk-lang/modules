# The shell

A desktop app does more than draw in a rectangle. It has a title, a menu bar, open and save dialogs, a clipboard, and a close button that sometimes must ask first. Around the window it may have a tray icon, shortcuts that work in any app, notifications, and files dropped on it. Silk UI calls all of that the **shell**.

This page reads one app that uses every part of it.

## Pad

::shot native-pad "Pad. Where the browser has WebGPU it runs here, and you can type in it. The page draws the title bar a desktop would. A page has no menu bar and no files, so those parts need the desktop."

Pad edits one note. It has a menu bar, opens and saves files through the system's dialogs, copies to the clipboard, follows the system's dark appearance, and asks before it closes with unsaved work.

::source examples/src/native/pad.silk

## Asking the shell: fibers

`Shell` is a standard service (`? &mut Shell`) provided automatically inside Loom's native window fibers. A fiber asks the window for something without blocking the UI thread:

::source examples/src/native/pad.silk "effect fn setUpTask"

| Call | Does |
| --- | --- |
| `Shell.setTitle(text)` | Sets the window's title |
| `Shell.setSize(width, height)` | Sets the size of the window's content |
| `Shell.minimize()`, `Shell.toggleFullScreen()` | What they say |
| `Shell.setMenu(menu)` | Installs the menu bar |
| `Shell.openFile(title, extensions)` | Opens a single-file dialog and returns `Option<String>` when it closes |
| `Shell.saveFile(title, name)` | Opens a save dialog and returns `Option<String>` when it closes |
| `Shell.openFileDialog(dialog)` / `Shell.saveFileDialog(dialog)` | Opens customized `FileDialog` variants |
| `Shell.copy(text)`, `Shell.paste()` | Writes and reads the clipboard |
| `Shell.copyItem(text, html)` | Copies text with an HTML form of it, for programs that paste rich text |
| `Shell.copyImage(png, text, html)` | Copies a PNG picture, with text and HTML for programs that take no picture |
| `Shell.dark()` | Whether the system asks for a dark appearance |
| `Shell.quit()` | Closes the window and ends the app |
| `Shell.setTray(tray)`, `Shell.removeTray()` | Shows an icon in the system tray, or takes it away |
| `Shell.registerShortcut(id, code, modifiers)`, `Shell.unregisterShortcut(id)` | Registers or removes a global shortcut |
| `Shell.notify(id, title, body)` | Shows a desktop notification |

## Hearing from the shell: subscriptions

Events initiated outside a fiber come back through [subscriptions](/core/subscriptions/):

::source examples/src/native/pad.silk "fn subscriptions"

| Subscription | Sends a message when |
| --- | --- |
| `subs.menuAction` | An item of the menu is chosen |
| `subs.appearance` | The system switches between light and dark |
| `subs.windowFocus` | The window becomes the one the user works in, or stops being it |
| `subs.closeRequested` | The user asks to close the window or quit |
| `subs.fileDrag` | Files dragged in from another app enter, move over, leave or drop on the window |

## The menu bar

::source examples/src/native/pad.silk "effect fn menu"

A menu is built in order: `begin` opens a menu, `end` closes it, and a `begin` inside another makes a submenu.

- `menu.action(title, action, key, modifiers)` is an item of your own. `action` is a number you choose, and `subs.menuAction` hands it back when the item is chosen.
- `commandKey()` is Command on macOS and Control elsewhere, so `"s"` with `commandKey()` is the shortcut people expect on each system.
- `menu.standard(StandardItem.Quit)` is an item the system implements itself: About, Hide, Quit, Minimize, Close Window and the like. A system that has no such item leaves it out.

On macOS the first menu is the app's own, and the system titles it with the app's name.

## File dialogs

Because Loom runs shell requests inside fibers, opening a dialog looks like an ordinary sequential call: the fiber parks while the dialog is open (leaving the UI thread responsive) and resumes with the user's answer:

```silk
effect fn askOpenTask() -> Message ! FiberErr ? &mut Shell | &mut Allocator {
  let chosen = run Shell.openFile("Open a note", "txt,md")
  return Message.PickedFile { request: OPENING, path: move chosen }
}
```

When `chosen` is `Option<String>.None`, the user cancelled. For multi-file, directory, or custom dialogs, `FileDialog` offers typed builders passed to `Shell.openFileDialog` and `Shell.saveFileDialog`:

| Dialog | Chooses |
| --- | --- |
| `FileDialog.file(title, extensions)` | One file |
| `FileDialog.files(title, extensions)` | Any number of files |
| `FileDialog.directory(title)` | A directory |
| `FileDialog.saving(title, name, extensions)` | Where to save, with a first file name |

## Around the window

A tray icon is RGBA pixels, a tooltip and a menu. Its items are ordinary menu actions, so `subs.menuAction` hears them with the menu bar's:

```silk
let mut tray = Tray.make(move pixels, 32, 32)
tray.tooltip = run String.copy("Pad")
run tray.menu.action("New note", NEW, "", 0)
run tray.menu.standard(StandardItem.Quit)
run Shell.setTray(move tray)
```

On macOS a `template` icon is drawn from its alpha in the menu bar's colours, as the system's own are.

A global shortcut names its key by its UI Events `code`, as `KeyboardEvent.code` does, and works while another app has focus:

```silk
run Shell.registerShortcut(QUICK_NOTE, "KeyN", commandKey() | MOD_SHIFT)
```

Another app may already hold the keys, and Wayland has no global shortcuts, so treat one as a convenience. A notification is the web's `new Notification(title, { body })`:

```silk
run Shell.notify(SAVED, "Pad", "The note is saved")
```

Files dragged in from another app come through `subs.fileDrag`: `FileDrag.Enter`, `Over` and `Leave` with the position, then `FileDrag.Drop` with the paths.

```silk
subs.fileDrag(|drag| Message.Dragged { drag: move drag })
```

JavaScript apps get drag events through `@silkui/core` and the web's names: `dragenter`, `dragover`, `dragleave` and `drop` on the node under the files, with `dataTransfer.files`, `new Notification(...)`, and `setTray` and `registerShortcut` from `@silkui/core`, which also has the menu bar, context menus, file dialogs and the window's state as direct calls shaped like Electron's (see its README).

| | macOS | Windows | Linux X11 | Linux Wayland | Browser |
| --- | --- | --- | --- | --- | --- |
| Tray | Menu bar status item | Notification area | StatusNotifierItem | StatusNotifierItem | No |
| Global shortcuts | Yes | Yes | Yes | No | No |
| Notifications | Yes | Balloon | Yes | Yes | Web notifications |
| Dropped files | Paths | Paths | Paths | Paths | Names only |

## Closing

::shot native-pad-closing "The close button was pressed while the note had unsaved work. Where the browser has WebGPU this is Pad again, with a title bar the page draws: type something, then press its close button."

Without `subs.closeRequested`, the close button closes the window. With it, the component decides:

```silk
Message.RequestedClose => {
  if !self.dirty {
    cx.spawn(quitTask())
  } else {
    self.asking = true
  }
}
```

The window stays open until a fiber calls `Shell.quit()`. Pad quits at once when there is nothing to lose, and otherwise shows a bar that asks.

## Files are a service too

Pad reads and writes files, and `update` spawns fibers for disk work using `Disk`:

::source examples/src/native/pad.silk "pub service Disk"

The app provides the real thing via `DiskEnv`.

## The entry point

::source examples/apps/pad/src/main.silk

Compare it with [the first window](/native/). `Shell` is built into Loom's native window runtime, and `setupPad` registers `DiskEnv` on the `FiberScheduler`:

- `Files` implements `Disk` with `MachineFileSystem` and implements `ServiceEnv<&Disk>` so fibers can run against `&Disk`.
- `showWith<Pad, Message, ()>` runs `setupPad` on the `FiberScheduler` before mounting `Pad`.

Because `Pad` only ever sees `Shell` and `Disk`, it runs unchanged in tests without a window: [Testing without a window](/native/testing/) does exactly that.
