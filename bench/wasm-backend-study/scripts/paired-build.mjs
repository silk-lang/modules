// Each arm gets its own checkout, compiler cache and build outputs for each pair.
import { createHash } from 'node:crypto'
import { mkdtempSync, realpathSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { balancedFirstArms, pairedEstimate } from './browser-compile.mjs'

function run(cmd, args, cwd, env) {
  const result = spawnSync(cmd, args, { cwd, env, encoding: 'utf8', maxBuffer: 64 << 20 })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${cmd} exited ${result.status ?? result.signal}\n${result.stderr}\n${result.stdout}`)
  return result.stdout.trim()
}

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
function build(arm, spec) {
  const start = process.hrtime.bigint()
  run(arm.compiler, ['build', '-p', spec.package, '--release', '--debug', 'false', '--target', 'wasm32-wasip1',
    '--backend', arm.backend, '--stdlib', arm.stdlib, '--progress', 'never', ...(arm.extraArgs ?? [])],
  arm.dir, { ...process.env, SILK_CACHE_DIR: arm.cache })
  const ms = Number(process.hrtime.bigint() - start) / 1e6
  return { ms, hash: hash(readFileSync(join(arm.dir, 'build/wasm32-wasip1/release', spec.package + '.wasm'))) }
}

function prepare(arm, scenario, spec) {
  let source, original
  if (scenario === 'leaf' || scenario === 'library' || scenario === 'comment') {
    const edit = scenario === 'comment' ? spec.leaf : spec[scenario]
    source = realpathSync(join(arm.dir, edit.file))
    if (!source.startsWith(realpathSync(arm.dir) + sep)) throw new Error('edit outside the temporary checkout')
    original = readFileSync(source, 'utf8')
    if (scenario === 'comment') writeFileSync(source, original + '\n// Release build timing probe.\n')
    else {
      if (!edit.before || edit.before === edit.after || original.split(edit.before).length !== 2)
        throw new Error(`expected one live replacement in ${edit.file}`)
      writeFileSync(source, original.replace(edit.before, () => edit.after))
    }
  }
  return () => {
    if (!source) return
    writeFileSync(source, original)
    if (build(arm, spec).hash !== arm.original) throw new Error('restoring sources did not restore the original module')
  }
}

function sample(arm, scenario, spec) {
  const result = build(arm, spec)
  if (scenario === 'cold') arm.original = result.hash
  if (scenario === 'noop' && result.hash !== arm.original) throw new Error('no-op changed the module')
  if ((scenario === 'leaf' || scenario === 'library') && result.hash === arm.original)
    throw new Error(`${scenario} edit left the emitted module identical`)
  return result
}

function main([path, count, seedArg]) {
  const spec = JSON.parse(readFileSync(path, 'utf8'))
  const n = Number(count), seed = Number(seedArg)
  if (!Number.isInteger(n) || n < 5 || n > 9 || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff)
    throw new Error('usage: paired-build.mjs CONFIG.json PAIRS(5..9) SEED(uint32)')
  const repo = resolve(spec.repo)
  const commit = run('git', ['rev-parse', '--verify', spec.commit + '^{commit}'], repo)
  const scenarios = ['cold', 'noop', 'leaf', 'library', 'comment']
  const results = Object.fromEntries(scenarios.map(key => [key, []]))
  const schedules = Object.fromEntries(scenarios.map((name, index) =>
    [name, balancedFirstArms(n, seed ^ Math.imul(index, 0x9e3779b9))]))
  const metadata = {}
  for (let i = 0; i < n; i++) {
    const temp = mkdtempSync(join(tmpdir(), 'wasm-release-build-'))
    try {
      const arms = {}
      for (const name of ['baseline', 'candidate']) {
        const config = spec[name]
        const dir = join(temp, name)
        run('git', ['clone', '--shared', '--quiet', '--no-checkout', repo, dir], temp)
        run('git', ['checkout', '--quiet', '--detach', commit], dir)
        if (spec.submodules?.length) run('git', ['submodule', 'update', '--init', '--recursive', '--', ...spec.submodules], dir)
        arms[name] = { ...config, dir, compiler: resolve(config.compiler), stdlib: resolve(config.stdlib), cache: join(temp, name + '-cache') }
        if (i === 0) metadata[name] = { ...config, version: run(arms[name].compiler, ['--version'], dir),
          sha256: hash(readFileSync(arms[name].compiler)) }
      }
      for (const scenario of scenarios) {
        const order = schedules[scenario][i] === 'baseline' ? ['baseline', 'candidate'] : ['candidate', 'baseline']
        const pair = { first: order[0] }
        const restore = order.map(name => prepare(arms[name], scenario, spec))
        for (const name of order) pair[name] = sample(arms[name], scenario, spec)
        for (const reset of restore) reset()
        results[scenario].push(pair)
      }
    } finally { rmSync(temp, { recursive: true, force: true }) }
  }
  const estimates = {}
  for (const [scenario, pairs] of Object.entries(results)) {
    const times = pairs.map(p => ({ baseline: p.baseline.ms, candidate: p.candidate.ms }))
    estimates[scenario] = pairedEstimate(times)
    if (scenario === 'noop') {
      const mean = name => times.reduce((acc, p) => acc + p[name], 0) / n
      Object.assign(estimates.noop, { baselineMs: mean('baseline'), candidateMs: mean('candidate'),
        differenceMs: mean('candidate') - mean('baseline') })
    }
  }
  console.log(JSON.stringify({ commit, seed, spec, compilers: metadata, pairs: results, estimates }, null, 2))
}
try { main(process.argv.slice(2)) } catch (error) { console.error(error.message); process.exitCode = 1 }
