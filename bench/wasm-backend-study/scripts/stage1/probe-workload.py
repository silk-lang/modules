"""Eight counterbalanced exploratory pairs for a single registered workload."""
import argparse
import contextlib
import json
import math
from pathlib import Path
import random
import runpy
import statistics
import tempfile

scripts = Path(__file__).resolve().parents[1]
runner = runpy.run_path(str(scripts/'paired-runtime.py'))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('engine', choices=['v8-opt','wasmtime'])
    for name in ('workload','baseline','candidate'):
        ap.add_argument(name)
    ap.add_argument('--preopen', action='append', default=[])
    args = ap.parse_args()
    mounts = dict(item.split('=',1) for item in args.preopen)
    reg = json.loads((scripts.parent/'results/vm-suite-calibration.json').read_text())['workload']
    work, = [w for w in reg['workloads'] if w['id']==args.workload]
    paths = {'baseline':args.baseline, 'candidate':args.candidate}
    engine = runner['Wasmtime'](paths) if args.engine=='wasmtime' else runner['V8'](args.engine,paths)
    order = []
    rng = random.Random(1729)
    for _ in range(4):
        adjacent = ['baseline','candidate']
        rng.shuffle(adjacent)
        order.extend(adjacent)
    pairs = []
    with contextlib.closing(engine), tempfile.TemporaryDirectory() as tmp:
        for first in ['baseline',*order]:
            row = dict(first=first)
            for arm in [first, 'candidate' if first=='baseline' else 'baseline']:
                req = dict(arm=arm,args=work['args'],env=work.get('env',{}),preopens=mounts,stdout=tmp+'/out',stderr=tmp+'/err')
                row[arm] = runner['sample'](engine,paths,arm,engine.info,req,work)
            pairs.append(row)
    warmup, *pairs = pairs
    ratio = math.exp(statistics.median(math.log(p['candidate']/p['baseline']) for p in pairs))
    print(json.dumps(dict(workload=work['id'],engine=args.engine,runtime=engine.info,unit='guest ns',seed=1729,
                         warmup=warmup,pairs=pairs,medianRatio=ratio, purpose='exploratory prototype screen'),indent=2))


if __name__=='__main__':
    main()
