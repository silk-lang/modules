/** Engine build profile selecting either the slim 3D core (`core`) or full 3D+UI+SVG bundle (`full`). */
export type EngineProfile = 'core' | 'full'

/** Returns the URL of the bundled `gfx-scene.wasm` (`core`) or `gfx-full.wasm` (`full`) binary relative to this module. */
export const defaultWasmUrl = (profile: EngineProfile = 'core'): string =>
  new URL(profile === 'full' ? '../assets/gfx-full.wasm' : '../assets/gfx-scene.wasm', import.meta.url).href
