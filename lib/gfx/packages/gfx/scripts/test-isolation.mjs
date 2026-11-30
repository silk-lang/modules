import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkgRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const tmp = mkdtempSync(resolve(tmpdir(), 'silkui-gfx-isolation-'))

try {
  const packedName = execFileSync('npm', ['pack', '--pack-destination', tmp, '--silent'], {
    cwd: pkgRoot,
    encoding: 'utf8',
  }).trim()
  const tarball = resolve(tmp, packedName.split('\n').at(-1).trim())

  const consumer = resolve(tmp, 'consumer')
  execFileSync('mkdir', ['-p', consumer])
  writeFileSync(
    resolve(consumer, 'verify.mjs'),
    `
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const gfx = await import('@silkui/gfx')
const worker = await import('@silkui/gfx/worker')

assert.equal(typeof gfx.createEngine, 'function')
assert.equal(typeof gfx.Vec3.add, 'function')
assert.equal(typeof gfx.Mat4.multiply, 'function')
assert.equal(typeof gfx.FramePacket.encode, 'function')
assert.equal(typeof gfx.Camera.canonicalize, 'function')
assert.equal(typeof gfx.defaultWasmUrl, 'function')
assert.equal(typeof worker.connect, 'function')
assert.equal(typeof worker.serve, 'function')
assert.equal(gfx.TRANSFORM_FLOATS, worker.TRANSFORM_FLOATS)

// Verify bundled WASM asset resolves and starts with \\0asm magic
const wasmPath = fileURLToPath(gfx.defaultWasmUrl())
assert.ok(existsSync(wasmPath), 'bundled gfx-scene.wasm must exist at defaultWasmUrl()')
const wasmBytes = readFileSync(wasmPath)
assert.equal(wasmBytes[0], 0x00)
assert.equal(wasmBytes[1], 0x61)
assert.equal(wasmBytes[2], 0x73)
assert.equal(wasmBytes[3], 0x6d)

// Verify FramePacket works with optional mood and prismOrb omitted
const packet = gfx.FramePacket.encode({
  timeSec: 0,
  aspect: 16 / 9,
  camera: gfx.Camera.defaultCamera,
  sun: gfx.Light.defaultSunLight,
  postfx: gfx.PostFx.defaultPostFx,
  meshes: [],
  lights: [],
})
assert.ok(packet instanceof Uint8Array, 'FramePacket.encode should succeed without mood/prismOrb')

// Verify Error _tag and instanceof work with zero effect dependency
const err = gfx.Error.gfxError(new gfx.Error.Disposed({ operation: 'renderFrame' }))
assert.ok(err instanceof Error)
assert.equal(err._tag, 'GfxError')
assert.equal(err.reason._tag, 'Disposed')

console.log('isolation ok:', { wasmBytes: wasmBytes.byteLength, packetBytes: packet.byteLength })
`,
  )

  writeFileSync(
    resolve(consumer, 'package.json'),
    JSON.stringify({ name: 'isolation-consumer', private: true, type: 'module' }, null, 2),
  )
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--omit=peer', tarball], {
    cwd: consumer,
    stdio: 'inherit',
  })

  // Confirm neither effect nor @effect/ui was installed
  execFileSync(
    'node',
    [
      '-e',
      `
      import { existsSync } from 'node:fs';
      if (existsSync('node_modules/effect')) throw new Error('effect should not be installed');
      if (existsSync('node_modules/@effect/ui')) throw new Error('@effect/ui should not be installed');
      `,
    ],
    { cwd: consumer, stdio: 'inherit' },
  )

  execFileSync('node', [resolve(consumer, 'verify.mjs')], { cwd: consumer, stdio: 'inherit' })
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
