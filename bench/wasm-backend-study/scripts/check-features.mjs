// node check-features.mjs LLVM.wasm DIRECT.wasm [LLVM-with-target-features.wasm]
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const proposals = new Map([
  ['bulk-memory', 'bulk-memory'],
  ['bulk-memory-opt', 'bulk-memory-opt'],
  ['call-indirect-overlong', 'call-indirect-overlong'],
  ['multivalue', 'multi-value'],
  ['mutable-globals', 'mutable-global'],
  ['nontrapping-fptoint', 'saturating-float-to-int'],
  ['reference-types', 'reference-types'],
  ['sign-ext', 'sign-extension'],
])

function readFeatures(bytes) {
  const sections = WebAssembly.Module.customSections(new WebAssembly.Module(bytes), 'target_features')
  if (sections.length !== 1) throw Error('expected exactly one LLVM target_features section')
  const data = Buffer.from(sections[0])
  let offset = 0
  function uint32() {
    let value = 0
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = data.readUInt8(offset++)
      if (shift === 28 && byte > 15) break
      value += (byte & 127) * 2 ** shift
      if (byte < 128) return value
    }
    throw Error('invalid target_features integer')
  }
  const names = []
  const count = uint32()
  for (let i = 0; i < count; i++) {
    if (data.readUInt8(offset++) !== 0x2b) throw Error('unsupported target_features prefix')
    const length = uint32()
    const name = data.toString('utf8', offset, offset + length)
    offset += length
    if (!proposals.has(name)) throw Error('unmapped LLVM feature: ' + name)
    if (names.includes(name)) throw Error('duplicate LLVM feature: ' + name)
    names.push(name)
  }
  if (offset !== data.length) throw Error('invalid target_features length')
  return names
}

function check([llvm, direct, metadata, ...extra]) {
  if (!llvm || !direct || extra.length) throw Error('usage: node check-features.mjs LLVM.wasm DIRECT.wasm [LLVM-with-target-features.wasm]')
  const baseline = readFileSync(llvm)
  const reference = metadata ? readFileSync(metadata) : baseline
  if (metadata) {
    const stripped = execFileSync('wasm-tools', ['strip', '-d', '^target_features$', metadata], {
      maxBuffer: reference.length + 65536,
    })
    if (!baseline.equals(stripped)) throw Error('LLVM metadata build differs from the shipping binary after stripping target_features')
  }
  const names = readFeatures(reference)
  const features = ['mvp', ...names.map(name => proposals.get(name))].join(',')
  const candidate = readFileSync(direct)
  for (const input of [baseline, candidate]) {
    execFileSync('wasm-tools', ['validate', '--features', features], { input, stdio: ['pipe', 'ignore', 'inherit'] })
  }
  const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
  console.log(JSON.stringify({ llvm: sha256(baseline), direct: sha256(candidate), target_features: names, validator_features: features }))
}

try {
  check(process.argv.slice(2))
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
