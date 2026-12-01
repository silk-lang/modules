// Run one WASI preview1 command with the host filesystem preopened for benchmark fixtures.
import { readFileSync } from 'node:fs'
import { WASI } from 'node:wasi'

const [file, ...args] = process.argv.slice(2)
const env = { PWD: process.cwd() }
if (process.env.SILK_UI_SERIAL_ENGINE !== undefined) {
  env.SILK_UI_SERIAL_ENGINE = process.env.SILK_UI_SERIAL_ENGINE
}
const wasi = new WASI({ version: 'preview1', args: [file, ...args], env, preopens: { '/': '/' }, returnOnExit: true })
const module = new WebAssembly.Module(readFileSync(file))
process.exitCode = wasi.start(new WebAssembly.Instance(module, wasi.getImportObject()))
