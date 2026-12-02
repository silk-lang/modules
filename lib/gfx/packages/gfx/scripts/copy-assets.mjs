import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')

for (const assetName of ['gfx-scene.wasm', 'gfx-full.wasm']) {
  const srcWasm = resolve(pkgRoot, 'src/assets', assetName)
  const dstWasm = resolve(pkgRoot, 'dist/assets', assetName)

  if (!existsSync(srcWasm)) {
    throw new Error(
      `Missing ${srcWasm}. Run \`silk task --manifest-path lib/gfx/modules/engine/silk.toml sync-wasm\` first.`,
    )
  }

  mkdirSync(dirname(dstWasm), { recursive: true })
  copyFileSync(srcWasm, dstWasm)
}
