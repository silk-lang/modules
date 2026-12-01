// Private JSON-lines worker for paired-runtime.py. Keep compiled modules across trials.
import { closeSync, openSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
import { WASI } from 'node:wasi'

const modules = new Map()
for await (const line of createInterface({ input: process.stdin })) {
  try {
    const request = JSON.parse(line)
    if (request.paths) {
      const hashes = {}
      for (const [arm, path] of Object.entries(request.paths)) {
        const bytes = readFileSync(path)
        modules.set(arm, new WebAssembly.Module(bytes))
        hashes[arm] = createHash('sha256').update(bytes).digest('hex')
      }
      console.log(JSON.stringify({ hashes, node: process.version, v8: process.versions.v8, flags: process.execArgv }))
      continue
    }
    const stdout = openSync(request.stdout, 'w')
    const stderr = openSync(request.stderr, 'w')
    try {
      const wasi = new WASI({ version: 'preview1', args: ['bench', ...request.args], env: request.env,
        preopens: request.preopens, stdout, stderr, returnOnExit: true })
      const instance = new WebAssembly.Instance(modules.get(request.arm), wasi.getImportObject())
      console.log(JSON.stringify({ code: wasi.start(instance) }))
    } finally { closeSync(stdout); closeSync(stderr) }
  } catch (error) { console.log(JSON.stringify({ error: String(error) })) }
}
