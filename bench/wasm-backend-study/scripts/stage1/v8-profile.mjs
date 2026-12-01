// Sample guest execution after eager compilation. Send WASI output to its own files.
import { readFileSync, writeFileSync, openSync, closeSync } from 'node:fs'
import { Session } from 'node:inspector/promises'
import { WASI } from 'node:wasi'

const [file, invocation, output] = process.argv.slice(2)
const spec = JSON.parse(readFileSync(invocation, 'utf8'))
const module = new WebAssembly.Module(readFileSync(file))
const stdout = openSync(output + '.stdout', 'w')
const stderr = openSync(output + '.stderr', 'w')
const wasi = new WASI({ version: 'preview1', args: ['bench', ...spec.args], env: spec.env ?? {},
  preopens: spec.preopens ?? {}, returnOnExit: true, stdout, stderr })
const instance = new WebAssembly.Instance(module, wasi.getImportObject())
const session = new Session()
session.connect()
try {
  await session.post('Profiler.enable')
  await session.post('Profiler.setSamplingInterval', { interval: 200 })
  await session.post('Profiler.start')
  const code = wasi.start(instance)
  const { profile } = await session.post('Profiler.stop')
  if (code !== (spec.exit ?? 0)) throw new Error('unexpected guest exit ' + code)
  writeFileSync(output, JSON.stringify(profile))
} finally {
  session.disconnect()
  closeSync(stdout)
  closeSync(stderr)
}
