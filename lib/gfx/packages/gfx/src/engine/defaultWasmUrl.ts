/** Engine build profile selecting either the slim 3D core (`core`) or full 3D+UI+SVG bundle (`full`). */
export type EngineProfile = 'core' | 'full'

/**
 * Returns the URL of the bundled `gfx-scene.wasm` (`core`) or `gfx-full.wasm` (`full`) binary relative to this module.
 *
 * Each path is a literal in its own `new URL(..., import.meta.url)`: bundlers only rewrite that
 * exact form, so a computed path is left pointing at a file they never emitted.
 */
export const defaultWasmUrl = (profile: EngineProfile = 'core'): string =>
  profile === 'full'
    ? new URL('../assets/gfx-full.wasm', import.meta.url).href
    : new URL('../assets/gfx-scene.wasm', import.meta.url).href
