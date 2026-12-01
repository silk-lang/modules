// Measures synchronous V8 compilation in a new Node process for every observation.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const script = fileURLToPath(import.meta.url)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
// One-sided 95% Student t quantiles for 4 through 14 degrees of freedom.
const oneSided95 = [2.131847, 2.015048, 1.943180, 1.894579, 1.859548, 1.833113,
  1.812461, 1.795885, 1.782288, 1.770933, 1.761310]

const twoSided95 = [2.776445, 2.570582, 2.446912, 2.364624, 2.306004, 2.262157, 2.228139,
  2.200985, 2.178813, 2.160369, 2.144787]

// In each two-pair block, each arm goes first once. An odd final pair draws its
// first arm independently. This bounds order imbalance even when timings drift.
export function balancedFirstArms(count, seed) {
  const first = []
  let state = seed
  while (first.length < count) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const baselineFirst = state < 0x80000000
    first.push(baselineFirst ? 'baseline' : 'candidate')
    if (first.length < count) first.push(baselineFirst ? 'candidate' : 'baseline')
  }
  return first
}

export function pairedEstimate(pairs) {
  if (pairs.length < 5 || pairs.length > 15) throw new Error('use 5 to 15 pairs')
  const ratios = pairs.map(({ baseline, candidate }) => {
    if (![baseline, candidate].every(x => Number.isFinite(x) && x > 0)) throw new Error('invalid compile time')
    return Math.log(candidate / baseline)
  })
  const n = ratios.length
  const mean = ratios.reduce((sum, x) => sum + x, 0) / n
  const variance = ratios.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (n - 1)
  const error = Math.sqrt(variance / n)
  const radius = twoSided95[n - 5] * error
  return { ratio: Math.exp(mean), lower025: Math.exp(mean - radius), upper975: Math.exp(mean + radius),
    upper95: Math.exp(mean + oneSided95[n - 5] * error) }
}

function input(path) {
  const bytes = readFileSync(path)
  return { path: resolve(path), sha256: digest(bytes), bytes: bytes.length, gzip9: gzipSync(bytes, { level: 9 }).length }
}

function sample(module, flags) {
  const run = spawnSync(process.execPath, [...flags, script, '--sample', module.path], { encoding: 'utf8' })
  if (run.error) throw run.error
  if (run.status !== 0) throw new Error(run.stderr.trim() || `sample exited ${run.status ?? run.signal}`)
  const result = JSON.parse(run.stdout)
  if (result.sha256 !== module.sha256) throw new Error(`${module.path} changed during the run`)
  return result.ms
}

function main(args) {
  if (args.length === 2 && args[0] === '--sample') {
    const bytes = readFileSync(args[1])
    const start = process.hrtime.bigint()
    new WebAssembly.Module(bytes)
    const ns = process.hrtime.bigint() - start
    console.log(JSON.stringify({ ms: Number(ns) / 1e6, sha256: digest(bytes) }))
    return
  }
  const flags = args[4] === '--single-task-eager'
    ? ['--wasm-num-compilation-tasks=1', '--no-liftoff', '--no-wasm-lazy-compilation'] : []
  if (args.length !== (flags.length ? 5 : 4))
    throw new Error('usage: browser-compile.mjs BASELINE.wasm CANDIDATE.wasm PAIRS SEED [--single-task-eager]')
  const n = Number(args[2])
  const seed = Number(args[3])
  if (!Number.isInteger(n) || n < 5 || n > 15 || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error('expected 5 to 15 pairs and an unsigned 32-bit seed')
  const baseline = input(args[0])
  const candidate = input(args[1])
  const pairs = balancedFirstArms(n, seed).map(first => {
    if (first === 'baseline') return { first: 'baseline', baseline: sample(baseline, flags), candidate: sample(candidate, flags) }
    return { first: 'candidate', candidate: sample(candidate, flags), baseline: sample(baseline, flags) }
  })
  console.log(JSON.stringify({ node: process.version, v8: process.versions.v8, zlib: process.versions.zlib, nodeOptions: process.env.NODE_OPTIONS ?? '',
    seed, flags, baseline, candidate, pairs, estimate: pairedEstimate(pairs) }, null, 2))
}

if (process.argv[1] && resolve(process.argv[1]) === script) {
  try { main(process.argv.slice(2)) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
