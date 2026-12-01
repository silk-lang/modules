"""Measure byte-identical typed Wasm bodies, excluding externally observable function identities."""
import argparse
import collections
import hashlib
import json
import re
import subprocess
from pathlib import Path


def uleb(data, pos):
    value = 0
    for shift in range(0, 35, 7):
        byte = data[pos]
        value |= (byte & 127) << shift
        pos += 1
        if byte < 128:
            return value, pos
    raise ValueError('invalid u32 LEB')


def inspect(path, wasm_tools):
    data = path.read_bytes()
    if data[:8] != b'\0asm\x01\0\0\0':
        raise ValueError('expected a core Wasm module')
    sections = {}
    pos = 8
    while pos < len(data):
        kind = data[pos]
        size, pos = uleb(data, pos + 1)
        if kind:
            sections[kind] = data[pos:pos + size]
        pos += size
    types = []
    n, pos = uleb(sections[3], 0)
    for _ in range(n):
        ty, pos = uleb(sections[3], pos)
        types.append(ty)
    assert pos == len(sections[3])
    protected = set()
    imports = 0
    # Release artifacts have numeric function indices. Reject unsupported name or element syntax.
    with subprocess.Popen([wasm_tools, 'print', path], stdout=subprocess.PIPE, text=True) as proc:
        for line in proc.stdout:
            if line.startswith('  (data '):
                continue
            if line.startswith('  (import ') and '(func ' in line:
                imports += 1
            if line.startswith('  (export ') and '(func ' in line:
                protected.add(int(re.search(r'\(func (\d+)\)', line)[1]))
            if line.startswith('  (start '):
                protected.add(int(re.search(r'\(start (\d+)\)', line)[1]))
            if line.startswith('  (elem '):
                if ' func ' in line:
                    refs = line.split(' func ', 1)[1].split(')', 1)[0].split()
                    protected.update(map(int, refs))
                elif 'ref.func' not in line and 'ref.null' not in line:
                    raise ValueError('unrecognized element segment')
            for idx in re.findall(r'\bref\.func ([^\s)]+)', line):
                protected.add(int(idx))
        if proc.wait():
            raise ValueError('wasm-tools print failed')
    groups = collections.defaultdict(list)
    code = sections[10]
    count, pos = uleb(code, 0)
    assert count == n
    for ordinal, ty in enumerate(types):
        start = pos
        size, pos = uleb(code, pos)
        end = pos + size
        groups[(ty, code[pos:end])].append((ordinal + imports, end - start))
        pos = end
    assert pos == len(code)
    def redundant(eligible_only):
        entries = [[size for idx, size in group if not eligible_only or idx not in protected] for group in groups.values()]
        return dict(bodies=sum(max(len(g)-1, 0) for g in entries), bytes=sum(sum(g[1:]) for g in entries))
    return dict(sha256=hashlib.sha256(data).hexdigest(), rawBytes=len(data), codeSectionBytes=len(code),
                defined=n, protectedDefined=sum(i >= imports for i in protected),
                allDuplicates=redundant(False), eligibleDuplicates=redundant(True))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('module', type=Path, nargs='+')
    parser.add_argument('--wasm-tools', default='wasm-tools')
    args = parser.parse_args()
    print(json.dumps({p.name: inspect(p, args.wasm_tools) for p in args.module}, indent=2))
