"""Check ordinary return lanes and suspension success/failure against frozen exit statuses."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('compiler', 'stdlib', 'silk-repo', 'output'):
        parser.add_argument('--' + key, type=Path, required=True)
    parser.add_argument('--backend', choices=['direct', 'llvm'], required=True)
    opt = parser.parse_args()
    scripts = Path(__file__).resolve().parent
    study = scripts.parents[1]
    repo = opt.silk_repo.resolve()
    cases = ['internal-return', 'owned-provider-suspended-success', 'owned-provider-suspended-failure',
             'effect-ensuring-fallible-finalizer', 'direct-suspend-continuation']
    split = json.loads((study / 'results/kernel-split.json').read_text())
    assert set(cases).isdisjoint(sum(split['holdout'].values(), []))
    rows = []
    for name in cases:
        out = opt.output.resolve() / name
        out.mkdir(parents=True, exist_ok=False)
        if name == 'internal-return':
            source = (study / 'fixtures/stage1/internal-return.silk').read_text()
            expected = 42
        else:
            loader = ("import {loadProgram} from './corpus/corpus.mjs'; "
                      "console.log(JSON.stringify(loadProgram('native',process.argv[1])))")
            program = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', loader, name], cwd=repo))
            source = program['source']
            for module, contents in program.get('imports', {}).items():
                path = out / (module + '.silk')
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_text(contents)
            expected = json.loads((repo / 'corpus/native' / name / 'outcome.json').read_text())['expected']['exitCode']
        (out / 'silk.toml').write_text('[package]\nname="probe"\nsilk-version="0.0.0"\nversion="0.1.0"\nsource="."\n')
        (out / 'main.silk').write_text(source)
        wasm = out / 'test.wasm'
        with (out / 'build.log').open('w') as log:
            subprocess.run([opt.compiler.resolve(), 'build', 'main.silk', '--backend', opt.backend,
                            '--target', 'wasm32-wasip1', '--debug', 'false', '--optimization', 'speed',
                            '--ignore-warnings', '--stdlib', opt.stdlib.resolve(), '-o', wasm],
                           cwd=out, env={**os.environ, 'SILK_CACHE_DIR': str(out / 'cache')},
                           stdout=log, stderr=subprocess.STDOUT, check=True)
        inv = out / 'invocation.json'
        inv.write_text(json.dumps({'args': [], 'exit': expected}))
        subprocess.run([sys.executable, scripts / 'wasmtime-profile.py', wasm, inv, out / 'fuel.json', '--fuel'], check=True)
        subprocess.run(['node', '--no-warnings', '--stack-size=3000', '--no-liftoff', '--no-wasm-lazy-compilation',
                        scripts / 'v8-profile.mjs', wasm, inv, out / 'v8.json'], check=True)
        rows.append(dict(fixture=name, expected=expected, sha256=hashlib.sha256(wasm.read_bytes()).hexdigest(),
                         engines=['wasmtime', 'v8-opt']))
    print(json.dumps(rows, indent=2))


if __name__ == '__main__':
    main()
