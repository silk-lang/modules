"""Compare independent Binaryen passes against its no-pass rewrite and the input."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import subprocess


def size(path):
    data = path.read_bytes()
    return dict(raw=len(data), gzip9=len(gzip.compress(data, compresslevel=9, mtime=0)),
                sha256=hashlib.sha256(data).hexdigest())


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('module', type=Path)
    p.add_argument('output', type=Path)
    p.add_argument('--wasm-opt', required=True)
    p.add_argument('--wasm-tools', required=True)
    p.add_argument('--validator-features', required=True)
    p.add_argument('--ablate', action='store_true', help='omit each selected pass from the full -Oz pipeline')
    args = p.parse_args()
    args.output.mkdir(exist_ok=True, parents=True)
    passes = {'rewrite': [], 'deduplicate': ['--duplicate-function-elimination'],
              'instructions': ['--optimize-instructions'], 'locals': ['--simplify-locals'],
              'merge-blocks': ['--merge-blocks'], 'vacuum': ['--vacuum'], 'Oz': ['-Oz']}
    if args.ablate:
        passes = {'Oz-without-' + name: ['-Oz', '--skip-pass', name] for name in (
            'duplicate-function-elimination', 'optimize-instructions', 'simplify-locals', 'inlining-optimizing', 'vacuum')}
    flags = ['--enable-bulk-memory', '--enable-bulk-memory-opt', '--enable-sign-ext', '--enable-mutable-globals',
             '--enable-nontrapping-float-to-int', '--enable-multivalue', '--enable-reference-types']
    rows = {'input': size(args.module)}
    for label, options in passes.items():
        out = args.output / (label + '.wasm')
        subprocess.run([args.wasm_opt, args.module, *flags, *options, '-o', out], check=True)
        subprocess.run([args.wasm_tools, 'validate', '--features='+args.validator_features, out], check=True)
        rows[label] = dict(**size(out), passes=options)
    print(json.dumps(rows, indent=2))


if __name__ == '__main__':
    main()
