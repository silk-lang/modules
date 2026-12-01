"""Replace the verified release fatal helper with an unconditional trap for a correctness probe."""
import argparse
from pathlib import Path
import runpy

helpers = runpy.run_path(str(Path(__file__).with_name('profile-summary.py')))
leb, sections = helpers['leb'], helpers['sections']


def encode(n):
    out = bytearray()
    while n >= 128:
        out.append((n & 127) | 128)
        n >>= 7
    out.append(n)
    return out


def layout(data):
    noncode = {}
    pos = 8
    code = None
    while pos < len(data):
        start = pos
        kind = data[pos]
        size, pos = leb(data, pos+1)
        end = pos+size
        if kind == 10:
            count, at = leb(data, pos)
            bodies = []
            for _ in range(count):
                size, body = leb(data, at)
                bodies.append((at, body, body+size))
                at = body+size
            if at != end:
                raise ValueError('invalid code section')
            code = (start, pos, end, bodies)
        elif kind:
            noncode[kind] = data[pos:end]
        pos = end
    if not code:
        raise ValueError('missing code section')
    return noncode, code


def patch(original, named, verify_single_body=False):
    core, _ = sections(original)
    named_core, names = sections(named)
    index, = [i for i, name in names.items() if name == 'silk.diagnostic.fatal']
    ordinal = index - helpers['function_imports'](original)
    data = original.read_bytes()
    noncode, (start, pos, end, bodies) = layout(data)
    if not 0 <= ordinal < len(bodies):
        raise ValueError('expected a defined helper')
    a, body, b = bodies[ordinal]
    if core != named_core:
        if not verify_single_body:
            raise ValueError('non-custom sections must match for named attribution')
        # Only the investigated helper is attributed. All types, imports, exports, table
        # indices and data must agree, and the identical body must be unique in both modules.
        other = named.read_bytes()
        other_noncode, (_, _, _, other_bodies) = layout(other)
        target = data[body:b]
        if noncode != other_noncode or len(bodies) != len(other_bodies):
            raise ValueError('module layouts differ')
        for buf, entries in ((data, bodies), (other, other_bodies)):
            matches = [i for i, (_, left, right) in enumerate(entries) if buf[left:right] == target]
            if matches != [ordinal]:
                raise ValueError('expected one identical helper body at the same index')
    code = data[pos:a] + b'\x03\x00\x00\x0b' + data[b:end]
    return data[:start+1] + encode(len(code)) + code + data[end:]


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('original','named','output'):
        parser.add_argument(name,type=Path)
    parser.add_argument('--verify-single-body', action='store_true')
    args = parser.parse_args()
    args.output.write_bytes(patch(args.original,args.named,args.verify_single_body))
