import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

test('the LLVM section binds the candidate feature set to the shipping bytes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'wasm-features-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  function wasm(name, wat) {
    const file = join(dir, name + '.wasm')
    execFileSync('wasm-tools', ['parse', '-o', file], { input: wat })
    return file
  }
  const script = fileURLToPath(new URL('./check-features.mjs', import.meta.url))
  const check = (...files) => spawnSync(process.execPath, [script, ...files], { encoding: 'utf8' })
  const baseline = wasm('baseline', '(module)')
  const reference = wasm('reference', String.raw`(module (@custom "target_features" "\01+\0amultivalue"))`)
  const multi = wasm('multi', '(module (func (result i32 i32) i32.const 0 i32.const 0))')
  const simd = wasm('simd', '(module (func (result v128) v128.const i32x4 0 0 0 0))')
  const unknown = wasm('unknown', String.raw`(module (@custom "target_features" "\01+\03new"))`)
  const pass = check(baseline, multi, reference)
  assert.equal(pass.status, 0, pass.stderr)
  assert.equal(JSON.parse(pass.stdout).validator_features, 'mvp,multi-value')
  for (const [files, reason] of [
    [[baseline, simd, reference], /SIMD|v128/i],
    [[multi, multi, reference], /differs from the shipping binary/],
    [[baseline, multi], /expected exactly one/],
    [[baseline, multi, unknown], /unmapped LLVM feature/],
  ]) {
    const failure = check(...files)
    assert.equal(failure.status, 1)
    assert.match(failure.stderr, reason)
  }
})
