"""Join profiles, separate fuel counts and compiler evidence to the exact release binaries."""
import argparse
from collections import Counter, defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import re
import runpy

helpers = runpy.run_path(str(Path(__file__).with_name('profile-summary.py')))
sections = helpers['sections']
self_samples = helpers['self_samples']


def casts(lines):
    definitions = {}
    for line in lines:
        m = re.match(r'(v\d+): (\w+) = (.*)', line)
        if m:
            definitions[m[1]] = (m[2], m[3])
        elif line.startswith(('function ', 'b')):
            for value, ty in re.findall(r'(v\d+): (\w+)', line.partition(')')[0]):
                definitions[value] = (ty, 'parameter')
    counts = Counter()
    examples = {}
    for result, (target, expr) in definitions.items():
        cast = re.fullmatch(r'cast\.(trunc|zext|sext) (v\d+)', expr)
        if not cast or cast[2] not in definitions:
            continue
        source, producer = definitions[cast[2]]
        if {source, target} != {'i32', 'i64'}:
            continue
        key = f'{source} {cast[1]} {target} from {producer.split()[0]}'
        counts[key] += 1
        examples.setdefault(key, [f'{cast[2]}: {source} = {producer}', f'{result}: {target} = {expr}'])
    return [{'kind': key, 'sites': n, 'example': examples[key]} for key, n in counts.most_common()]


def compiler_trace(path, hot):
    declarations, widths = {}, {}
    dispatch, quiet = set(), Counter()
    fatal_sites = 0
    fatal_funcs = set()
    current, lines = None, []
    def finish():
        if lines:
            widths[current] = casts(lines)
    with gzip.open(path, 'rt') as trace:
        for line in trace:
            if line.startswith('P1-SSA '):
                finish()
                current, lines = line.split()[1], []
            elif line.startswith('P1-MAP '):
                _, name, declaration = line.rstrip().split(' ', 2)
                declarations[name] = declaration
            elif line.startswith('P1-DISPATCH '):
                dispatch.add(line.split()[1])
            elif line.startswith('P1-QUIET '):
                quiet[line.strip().removeprefix('P1-QUIET ')] += 1
            elif current:
                if 'call @silk.diagnostic.fatal ' in line:
                    fatal_sites += 1
                    fatal_funcs.add(current)
                if current in hot:
                    lines.append(line.strip())
        finish()
    return declarations, dict(dispatchFunctions=sorted(dispatch), emittedFatalCalls=fatal_sites,
        hotWithFatalCalls=sorted(hot & fatal_funcs), hotWidthCasts={k:v for k,v in widths.items() if v},
        quietDecisions=dict(quiet))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for field in ['profiles', 'kernels', 'named', 'llvm-named', 'llvm-symbols', 'direct', 'llvm']:
        parser.add_argument('--'+field, type=Path, required=True)
    opt = parser.parse_args()
    results = Path(__file__).resolve().parents[2] / 'results'
    workloads = json.loads((results/'vm-suite-calibration.json').read_text())['workload']['workloads']
    split = json.loads((results/'kernel-split.json').read_text())
    diagnostic = sum(split['diagnostic'].values(), [])
    assert len(set(diagnostic)) == 12 and set(diagnostic).isdisjoint(sum(split['holdout'].values(), []))
    groups = defaultdict(list)
    for w in workloads:
        groups[Path(w['module']).stem].append(w['id'])
    for k in diagnostic:
        groups[k].append('diagnostic/'+k)
    output, evidence = {}, {}
    for module, cases in groups.items():
        evidence[module] = {}
        for arm in ('direct','llvm'):
            is_direct = arm == 'direct'
            original = opt.kernels/module/(arm+'.wasm') if module in diagnostic else getattr(opt,arm)/(module+'.wasm')
            named_dir = opt.named if is_direct else opt.llvm_named
            named_path = named_dir/module/(arm+'.wasm')
            imports = helpers['function_imports'](original)
            core, _ = sections(original)
            named_core, names = sections(named_path)
            matched = named_core == core
            raw = original.read_bytes()
            digest = hashlib.sha256(raw).hexdigest()
            summary = dict(functionImports=imports, sha256=digest, coreSha256=core, namedCoreSha256=named_core,
                           verifiedNames=matched, rawBytes=len(raw), gzip9Bytes=len(gzip.compress(raw, 9, mtime=0)))
            evidence[module][arm] = summary
            hot, rows = set(), []
            for case in cases:
                folder = opt.profiles/case/arm
                out = {}
                output.setdefault(case, {})[arm] = out
                for mode in ('wasmtime','v8','fuel'):
                    assert (folder/(mode+'.ok')).read_text() == digest
                    profile = json.loads((folder/(mode+'.json')).read_bytes())
                    if mode == 'fuel':
                        out[mode] = profile['fuel']
                        continue
                    total, counts = self_samples(profile, mode, imports)
                    top = []
                    for idx, n in counts.most_common(5):
                        row = dict(index=idx, samples=n)
                        symbol = names.get(idx) if matched else None
                        if symbol:
                            row['symbol'] = symbol
                            hot.add(symbol)
                            rows.append(row)
                        top.append(row)
                    out[mode] = dict(samples=total, guestSamples=counts.total(), top=top)
            if is_direct:
                declarations, attribution = compiler_trace(named_path.with_name('trace.log.gz'), hot)
                summary['trace'] = attribution
            else:
                symbols = (named_path.with_suffix('.wasm.symbols') if module in diagnostic
                           else opt.llvm_symbols/(module+'.wasm.symbols'))
                declarations = {}
                for line in symbols.read_text().splitlines():
                    parts = line.split('\t',2)
                    if len(parts) == 3:
                        declarations[parts[0]] = parts[2]
            for row in rows:
                if row['symbol'] in declarations:
                    row['source'] = declarations[row['symbol']]
    print(json.dumps(dict(modules=evidence, workloads=output), indent=2))


if __name__ == '__main__':
    main()
