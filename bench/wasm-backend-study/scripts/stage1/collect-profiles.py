"""Profile the frozen headline matrix and the diagnostic partition on both backends."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['direct', 'llvm', 'kernels', 'corpus', 'fonts', 'corpora', 'output']:
        parser.add_argument('--'+name, required=True, type=Path)
    args = parser.parse_args()
    scripts = Path(__file__).resolve().parent
    results = scripts.parents[1]/'results'
    registry = json.loads((results/'vm-suite-calibration.json').read_text())['workload']
    arms = json.loads((results/'paired-workload-artifacts.json').read_text())['modulesByPackage']
    split = json.loads((results/'kernel-split.json').read_text())
    names = sum(split['diagnostic'].values(), [])
    assert len(set(names)) == 12 and set(names).isdisjoint(sum(split['holdout'].values(), []))
    mounts = {'/fonts': str(args.fonts.resolve()), '/corpora': str(args.corpora.resolve())}
    for path, expected in registry['fixtures'].items():
        f = Path(path)
        if sha(Path(mounts[str(f.parent)])/f.name) != expected:
            raise ValueError(f'fixture hash mismatch for {path}')
    cases = list(registry['workloads'])
    for name in names:
        expected = json.loads((args.corpus/name/'outcome.json').read_text())['expected']
        cases.append(dict(id='diagnostic/'+name, module=name, args=[], exit=expected['exitCode']))
    for case in cases:
        for arm in ('direct', 'llvm'):
            kernel = case['id'].startswith('diagnostic/')
            module = (args.kernels/case['module']/(arm+'.wasm') if kernel
                      else getattr(args, arm)/case['module'])
            digest = sha(module)
            if not kernel and digest != arms[module.stem]['features'][arm]:
                raise ValueError(f'wrong {arm} release for {module}')
            dest = args.output/case['id']/arm
            dest.mkdir(exist_ok=True, parents=True)
            invocation = dest/'invocation.json'
            invocation.write_text(json.dumps(dict(args=case['args'], env=case.get('env', {}),
                preopens=mounts, exit=case.get('exit', 0))))
            for mode in ('v8', 'wasmtime', 'fuel'):
                out = dest/(mode+'.json')
                runner = ([os.environ.get('NODE','node'), '--no-warnings', '--no-liftoff',
                           '--no-wasm-lazy-compilation', '--stack-size=3000', scripts/'v8-profile.mjs']
                          if mode == 'v8' else [sys.executable, scripts/'wasmtime-profile.py'])
                marker = dest/(mode+'.ok')
                marker.unlink(missing_ok=True)
                subprocess.run([*runner, module, invocation, out, *(['--fuel'] if mode=='fuel' else [])], check=True)
                if not kernel:
                    output = '\n'.join(Path(str(out)+'.'+stream).read_text() for stream in ('stdout','stderr'))
                    if re.findall(case['checksum'], output, re.MULTILINE) != [case['expected']] or re.search(
                            r'DIGEST DIFFERS|against a full restyle: [1-9]\d* differences', output):
                        raise ValueError(f"{arm} {case['id']} checksum failed")
                marker.write_text(digest)


if __name__ == '__main__':
    main()
