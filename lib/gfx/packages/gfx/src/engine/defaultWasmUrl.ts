/** Returns the URL of the bundled `gfx-scene.wasm` binary relative to this module. */
export const defaultWasmUrl = (): string =>
  new URL('../assets/gfx-scene.wasm', import.meta.url).href
