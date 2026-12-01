"""Replace the named fatal helper with an unconditional trap for a correctness-only probe."""
import argparse
from pathlib import Path
import runpy

helpers = runpy.run_path(str(Path(__file__).with_name('profile-summary.py')))
leb, string, sections = (helpers[k] for k in ('leb','string','sections'))


def encode(n):
    out = bytearray()
    while n >= 128:
        out.append((n & 127) | 128)
        n >>= 7
    out.append(n)
    return out


def patch(original, named):
    core, _ = sections(original)
    ident, names = sections(named)
    if core != ident:
        raise ValueError('non-custom sections must match for named attribution')
    index, = [i for i, name in names.items() if name == 'silk.diagnostic.fatal']
    data = original.read_bytes()
    imports, pos = 0, 8
    while pos < len(data):
        start = pos
        kind = data[pos]
        size, pos = leb(data, pos+1)
        end = pos+size
        if kind == 2:
            imports, at = leb(data,pos)
            for _ in range(imports):
                _, at = string(data,at)
                _, at = string(data,at)
                if data[at] != 0:
                    raise ValueError('expected only function imports in WASI probe')
                _, at = leb(data,at+1)
        if kind == 10:
            count, at = leb(data,pos)
            ordinal = index-imports
            if not 0 <= ordinal < count:
                raise ValueError('expected defined helper')
            for i in range(ordinal+1):
                old = at
                length, body = leb(data,at)
                at = body+length
            code = data[pos:old] + b'\x03\x00\x00\x0b' + data[at:end]
            return data[:start+1] + encode(len(code)) + code + data[end:]
        pos = end
    raise ValueError('missing code section')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('original','named','output'):
        parser.add_argument(name,type=Path)
    args = parser.parse_args()
    args.output.write_bytes(patch(args.original,args.named))
