"""Recompute the frozen Stage 1 size decision from the exact candidate and shipping LLVM bytes."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path


def measurements(path):
    data = path.read_bytes()
    return {'sha256': hashlib.sha256(data).hexdigest(), 'raw': len(data),
            'gzip9': len(gzip.compress(data, 9, mtime=0))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ('screen', 'llvm', 'llvm-browser', 'compiler', 'native-corpus'):
        parser.add_argument('--' + key, type=Path, required=True)
    opt = parser.parse_args()
    study = Path(__file__).resolve().parents[2]
    catalog = study / 'results'
    freeze = json.loads((catalog / 'stage1/candidate-freeze.json').read_text())
    targets = json.loads((catalog / 'paired-workload-artifacts.json').read_text())['modulesByPackage']
    workloads = json.loads((catalog / 'vm-suite-calibration.json').read_text())['workload']['workloads']
    compiler = hashlib.sha256(opt.compiler.read_bytes()).hexdigest()
    if hashlib.sha256((study / freeze['patch']).read_bytes()).hexdigest() != freeze['patchSha256']:
        raise ValueError('frozen source patch differs')
    rows = {}
    failed = []
    for name in freeze['packages'] + freeze['diagnostics']:
        folder = opt.screen / name
        observation = json.loads((folder / 'summary.json').read_text())
        candidate = measurements(folder / (name + '.wasm'))
        if observation['compilerSha256'] != compiler or any(observation[k] != v for k, v in candidate.items()):
            raise ValueError(f'{name} artifact or compiler differs from its check run')
        expected = {w['id']: w['expected'] for w in workloads if w['module'] == name + '.wasm'}
        if name in freeze['diagnostics']:
            outcome = json.loads((opt.native_corpus / name / 'outcome.json').read_text())
            expected = {'diagnostic/' + name: outcome['expected']['exitCode']}
        if expected != {k: v['expected'] for k, v in observation['cases'].items()}:
            raise ValueError(f'{name} incomplete workload checks')
        if any(set(v['engines']) != {'v8-opt', 'wasmtime'} for v in observation['cases'].values()):
            raise ValueError(f'{name} missing engine')
        row = {'candidate': candidate, 'cases': observation['cases'],
               'build': {k: observation[k] for k in ['wallSec', 'userSec', 'sysSec']}}
        if name in targets:
            baseline = measurements(opt.llvm_browser if name == 'ui-bench-web' else opt.llvm / (name + '.wasm'))
            ref = targets[name]
            if (baseline['sha256'], baseline['raw'], baseline['gzip9']) != (
                    ref['features']['llvm'], ref['llvm']['bytes'], ref['llvm']['gzip9']):
                raise ValueError(f'{name} LLVM reference differs from the registered release')
            ratios = {k: candidate[k] / baseline[k] for k in ('raw', 'gzip9')}
            row.update(llvm=baseline, ratios=ratios)
            failed.extend({'package': name, 'metric': k, 'ratio': v} for k, v in ratios.items() if v > freeze['sizeLimit'])
        rows[name] = row
    print(json.dumps(dict(compilerSha256=compiler, patchSha256=freeze['patchSha256'], sizeLimit=freeze['sizeLimit'],
                          sizeDecision='hard fail' if failed else 'pass', failed=failed, observations=rows), indent=2))


if __name__ == '__main__':
    main()
