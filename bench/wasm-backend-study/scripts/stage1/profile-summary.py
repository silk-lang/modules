"""Resolve sampled release function indices only with a verified named module."""
import argparse
import collections
import hashlib
import json
from pathlib import Path
import re


def leb(data, at):
    number = 0
    for shift in range(0, 35, 7):
        byte = data[at]
        at += 1
        number |= (byte & 127) << shift
        if byte < 128:
            return number, at
    raise ValueError('invalid u32 LEB')


def string(data, at):
    size, at = leb(data, at)
    return data[at:at+size].decode('utf-8'), at+size


def sections(path):
    data = path.read_bytes()
    if data[:8] != b'\0asm\x01\0\0\0':
        raise ValueError('expected core Wasm')
    core = hashlib.sha256(data[:8])
    names = {}
    pos = 8
    while pos < len(data):
        start = pos
        kind = data[pos]
        size, pos = leb(data, pos+1)
        end = pos+size
        if kind != 0:
            core.update(data[start:end])
        else:
            name, sub = string(data, pos)
            while name == 'name' and sub < end:
                section_id = data[sub]
                length, sub = leb(data, sub+1)
                stop = sub+length
                if section_id == 1:
                    n, sub = leb(data, sub)
                    for _ in range(n):
                        index, sub = leb(data, sub)
                        names[index], sub = string(data, sub)
                    if sub != stop:
                        raise ValueError('invalid function name map')
                sub = stop
        pos = end
    return core.hexdigest(), names


def function_imports(path):
    """Count function imports in a frozen WASI command. Refuse other import descriptors."""
    data = path.read_bytes()
    pos = 8
    while pos < len(data):
        kind = data[pos]
        size, pos = leb(data, pos + 1)
        end = pos + size
        if kind == 2:
            count, pos = leb(data, pos)
            for _ in range(count):
                _, pos = string(data, pos)
                _, pos = string(data, pos)
                if data[pos] != 0:
                    raise ValueError('expected only function imports in the WASI profile')
                _, pos = leb(data, pos + 1)
            if pos != end:
                raise ValueError('invalid import section')
            return count
        pos = end
    return 0


def self_samples(profile, mode, imported_functions):
    counter = collections.Counter()
    total = 0
    if mode == 'v8':
        names = {n['id']: n['callFrame']['functionName'] for n in profile['nodes']}
        for n in profile['samples']:
            total += 1
            match = re.fullmatch(r'wasm-function\[(\d+)\]', names[n])
            if match:
                counter[int(match[1])] += 1
    else:
        for t in profile['threads']:
            for stack in t['samples']['stack']:
                total += 1
                if stack is None:
                    continue
                frame = t['stackTable']['frame'][stack]
                func = t['frameTable']['func'][frame]
                name = t['stringArray'][t['funcTable']['name'][func]]
                match = re.fullmatch(r'<wasm function (\d+)>', name)
                if match:
                    # Wasmtime 45 labels unnamed frames by *defined* function ordinal.
                    counter[imported_functions + int(match[1])] += 1
    return total, counter


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('mode', choices=['v8', 'wasmtime'])
    p.add_argument('profile', type=Path)
    p.add_argument('original', type=Path)
    p.add_argument('named', type=Path)
    args = p.parse_args()
    core, _ = sections(args.original)
    named_core, names = sections(args.named)
    if core != named_core:
        raise ValueError('non-custom Wasm sections differ')
    total, counts = self_samples(json.loads(args.profile.read_bytes()), args.mode, function_imports(args.original))
    print(json.dumps(dict(samples=total, guestSamples=sum(counts.values()), top=[
        dict(index=i, name=names.get(i), samples=n) for i,n in counts.most_common(15)]), indent=2))


if __name__ == '__main__':
    main()
