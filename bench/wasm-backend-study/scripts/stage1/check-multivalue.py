"""Execute the three entries emitted by the compiler's stage1FourWasmResults test."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import tempfile
import wasmtime as wt


def uleb(n):
    out = bytearray()
    while n >= 128:
        out.append(n % 128 + 128)
        n //= 128
    out.append(n)
    return bytes(out)


def sized(data):
    return uleb(len(data)) + data


def encode_module(log):
    matches = re.findall(r'^STAGE1-LANES ([0-9a-f|]+)$', log, re.M)
    if len(matches) != 3 or [x.count('|') for x in matches] != [0, 1, 1]:
        raise ValueError('expected a leaf, a direct callee relocation and an indirect signature relocation')
    # The sole relocations are the leaf's index and its type index, both zero.
    bodies = b''.join(sized(bytes.fromhex(m.replace('|','00'))) for m in matches)
    results = bytes.fromhex('047f7e7f7e')
    signatures = b'\x02\x60\x00' + results + b'\x60\x01\x7f' + results
    exports = b'\x03' + b''.join(sized(name)+bytes([0,i]) for i,name in enumerate([b'leaf',b'direct',b'indirect']))
    sections = [(1,signatures),(3,b'\x03\x00\x00\x01'),(4,b'\x01\x70\x00\x01'),(7,exports),
                (9,b'\x01\x00\x41\x00\x0b\x01\x00'),(10,b'\x03'+bodies)]
    return b'\0asm\x01\0\0\0' + b''.join(bytes([k])+sized(data) for k,data in sections)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('test_log',type=Path)
    data = encode_module(parser.parse_args().test_log.read_text())
    expected = [[1,2,3,4],[3,4,1,2],[3,4,1,2]]
    with wt.Engine() as engine, wt.Store(engine) as store, wt.Module(engine,data) as module:
        e = wt.Instance(store,module,[]).exports(store)
        results = [e['leaf'](store),e['direct'](store),e['indirect'](store,0)]
        if results != expected:
            raise ValueError(results)
    script = """const m=new WebAssembly.Module(require('fs').readFileSync(process.argv[1]));
const e=new WebAssembly.Instance(m).exports;
console.log(JSON.stringify([e.leaf(),e.direct(),e.indirect(0)].map(a=>a.map(Number))));"""
    with tempfile.TemporaryDirectory() as tmp:
        f=Path(tmp)/'multi.wasm'
        f.write_bytes(data)
        output=subprocess.check_output(['node','--no-liftoff','--no-wasm-lazy-compilation','-e',script,f])
        if json.loads(output)!=expected:
            raise ValueError(output)
    print(json.dumps(dict(engines=['wasmtime','v8-opt'], results=results)))


if __name__=='__main__':
    main()
