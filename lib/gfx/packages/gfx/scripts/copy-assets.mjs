import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const srcWasm = resolve(pkgRoot, 'src/assets/gfx-scene.wasm')
const dstWasm = resolve(pkgRoot, 'dist/assets/gfx-scene.wasm')

if (!existsSync(srcWasm)) {
  throw new Error(
    `Missing ${srcWasm}. Run \`silk task --manifest-path lib/gfx/silk.toml sync-wasm\` first.`,
  )
}

mkdirSync(dirname(dstWasm), { recursive: true })
copyFileSync(srcWasm, dstWasm)
