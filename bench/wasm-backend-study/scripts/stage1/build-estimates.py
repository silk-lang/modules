"""Bootstrap Stage 1 build wall and CPU paired log-ratios using the runtime estimator."""
import importlib.util
import json
from pathlib import Path
import statistics
import sys

src = Path(__file__).parents[1] / 'paired-runtime.py'
spec = importlib.util.spec_from_file_location('paired', src)
paired = importlib.util.module_from_spec(spec)
spec.loader.exec_module(paired)
seed = int(sys.argv[1])
estimates = {}
for scenario, pairs in json.load(sys.stdin).items():
    wall = [{a: row[a]['ms'] for a in ('baseline', 'candidate')} for row in pairs]
    cpu = [{a: row[a]['userMs'] + row[a]['systemMs'] for a in ('baseline', 'candidate')} for row in pairs]
    estimates[scenario] = paired.estimate(wall, seed, statistics.median)
    estimates[scenario]['cpu'] = paired.estimate(cpu, seed, statistics.median)
print(json.dumps(estimates))
