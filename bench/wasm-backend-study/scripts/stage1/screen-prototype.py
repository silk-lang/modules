"""Build one direct prototype and verify selected projects and diagnostic kernels under both engines."""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import resource
import shutil
import subprocess
import sys
import time


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('compiler', 'stdlib', 'repo', 'expanded-kernels', 'native-corpus', 'fonts', 'corpora', 'output'):
        parser.add_argument('--'+key, type=Path, required=True)
    parser.add_argument('--wasm-tools', default='wasm-tools')
    parser.add_argument('packages', nargs='*')
    opt = parser.parse_args()
    scripts = Path(__file__).resolve().parent
    results = scripts.parents[1]/'results'
    matrix = json.loads((results/'paired-workload-artifacts.json').read_text())['modulesByPackage']
    suite = json.loads((results/'vm-suite-calibration.json').read_text())['workload']
    split = json.loads((results/'kernel-split.json').read_text())
    kernels = sum(split['diagnostic'].values(), [])
    assert len(set(kernels)) == 12 and set(kernels).isdisjoint(sum(split['holdout'].values(), []))
    packages = opt.packages or ['font-parse-bench', 'crdt-bench', 'ui-bench-web', *kernels, 'css-layout-first-bench']
    if not set(packages) <= (set(kernels) | set(matrix)):
        parser.error('select registered projects or diagnostic kernels')
    mounts = {'/fonts': str(opt.fonts.resolve()), '/corpora': str(opt.corpora.resolve())}
    for path, expected in suite['fixtures'].items():
        f = Path(path)
        if digest(Path(mounts[str(f.parent)])/f.name) != expected:
            raise ValueError(f'fixture hash mismatch for {path}')
    out = opt.output.resolve()
    out.mkdir(parents=True, exist_ok=False)
    repo = out/'modules'
    subprocess.run(['git','clone','-q','--shared',opt.repo,repo], check=True)
    compiler = opt.compiler.resolve()
    stdlib = opt.stdlib.resolve()
    wasm_tools = shutil.which(opt.wasm_tools)
    compiler_hash = digest(compiler)
    for name in packages:
        dest = out/name
        dest.mkdir()
        kernel = name in kernels
        cwd = dest if kernel else repo
        target = 'wasm32-unknown-unknown' if name == 'ui-bench-web' else 'wasm32-wasip1'
        module = dest/(name+'.wasm')
        flags = ['--backend','direct','--stdlib',stdlib,'--target',target,'--debug','false']
        if kernel:
            source = opt.expanded_kernels/name
            shutil.copytree(source/'memory', dest/'memory')
            shutil.copyfile(source/'silk.toml', dest/'silk.toml')
            build = ['memory/driver.silk', '--optimization','speed','-o',module,'--ignore-warnings']
        else:
            build = ['-p', name, '--release']
            if name != 'ui-bench-web':
                build += ['--ignore-silk-version', '--ignore-warnings']
        env = dict(os.environ, SILK_CACHE_DIR=str(dest/'cache'), SILK_IGNORE_SILK_VERSION='1',
                   SILK_STDLIB=str(stdlib), SILK_BACKEND='direct')
        start = time.monotonic()
        usage = resource.getrusage(resource.RUSAGE_CHILDREN)
        with (dest/'build.log').open('w') as log:
            subprocess.run([compiler,'build',*build,*flags], cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT, check=True)
        elapsed = time.monotonic()-start
        after = resource.getrusage(resource.RUSAGE_CHILDREN)
        if not kernel:
            shutil.copyfile(repo/'build'/target/'release'/(name+'.wasm'),module)
        raw = module.read_bytes()
        row = dict(sha256=digest(module), compilerSha256=compiler_hash, raw=len(raw),
                   gzip9=len(gzip.compress(raw,9,mtime=0)), wallSec=elapsed,
                   userSec=after.ru_utime-usage.ru_utime, sysSec=after.ru_stime-usage.ru_stime, cases={})
        features = matrix.get(name,matrix['crdt-bench'])['features']['validator_features']
        subprocess.run([wasm_tools,'validate','--features='+features,module], check=True)
        cases = [w for w in suite['workloads'] if w['module']==name+'.wasm']
        if kernel:
            code = json.loads((opt.native_corpus/name/'outcome.json').read_text())['expected']['exitCode']
            cases = [dict(id='diagnostic/'+name,args=[],exit=code)]
        if name == 'ui-bench-web':
            subprocess.run(['node','--wasm-num-compilation-tasks=1','--no-liftoff','--no-wasm-lazy-compilation',
                            '-e',"new WebAssembly.Module(require('fs').readFileSync(process.argv[1]))",module],check=True)
        for i, case in enumerate(cases):
            inv = dest/f'inv-{i}.json'
            inv.write_text(json.dumps(dict(args=case['args'],env=case.get('env',{}),preopens=mounts,exit=case.get('exit',0))))
            fuel = dest/f'fuel-{i}.json'
            observed = dest/f'v8-{i}.json'
            calls = [(fuel,[sys.executable,scripts/'wasmtime-profile.py',module,inv,fuel,'--fuel']),
                     (observed,['node','--no-warnings','--stack-size=3000','--no-liftoff','--no-wasm-lazy-compilation',
                                scripts/'v8-profile.mjs',module,inv,observed])]
            for path, cmd in calls:
                subprocess.run(cmd,check=True)
                if not kernel:
                    output = '\n'.join(Path(str(path)+'.'+stream).read_text() for stream in ('stdout','stderr'))
                    if re.findall(case['checksum'],output,re.M) != [case['expected']] or re.search(
                            r'DIGEST DIFFERS|against a full restyle: [1-9]\d* differences', output):
                        raise ValueError(f"{name} {case['id']} checksum failed")
            row['cases'][case['id']] = dict(fuel=json.loads(fuel.read_text())['fuel'],
                expected=case.get('expected',case.get('exit')), engines=['wasmtime','v8-opt'])
        (dest/'summary.json').write_text(json.dumps(row,indent=2)+'\n')


if __name__ == '__main__':
    main()
