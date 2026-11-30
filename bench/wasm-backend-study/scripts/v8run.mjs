// node v8run.mjs module.wasm args... : runs a WASI preview1 command on V8 with / preopened.
import { WASI } from 'node:wasi';
import { readFile } from 'node:fs/promises';
const [file, ...args] = process.argv.slice(2);
const wasi = new WASI({ version: 'preview1', args: [file, ...args], env: { PWD: process.cwd() }, preopens: { '/': '/' }, returnOnExit: true });
const mod = await WebAssembly.compile(await readFile(file));
const inst = await WebAssembly.instantiate(mod, wasi.getImportObject());
process.exitCode = wasi.start(inst);
