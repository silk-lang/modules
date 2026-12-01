"""Re-estimate archived VM controls without adding observations or changing the legacy reports."""
import importlib.util
import json
import math
from pathlib import Path
import statistics
import sys


def main(results):
    spec = importlib.util.spec_from_file_location('paired', Path(__file__).parents[1] / 'paired-runtime.py')
    paired = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(paired)
    baseline = json.loads((results / 'vm-calibration.json').read_text())
    suite = json.loads((results / 'vm-suite-calibration.json').read_text())
    output = dict(seed=1729, estimator='median paired log-ratio, percentile bootstrap (10000 draws)',
                  sourceFiles=['vm-suite-calibration.json', 'vm-calibration.json'], runtime={}, controls={})
    for engine, run in suite['runs'].items():
        est = paired.suite_estimates(suite['workload']['workloads'], run['trials'], suite['seed'], statistics.median)
        half = lambda v: 50 * (v['upper975'] - v['lower025']) / v['ratio']
        output['runtime'][engine] = dict(pairs=len(run['trials']), estimates=est, suiteHalfWidthPercent=half(est['suite']),
            projectsWithin6Percent=sum(half(v)<=6 for v in est['projects'].values()), workloadsWithin6Percent=sum(half(v)<=6 for v in est['workloads'].values()))
    for name, scenario in baseline['counterbalancedAA'].items():
        if name not in ('browser', 'build'):
            continue
        for key, row in scenario['scenarios'].items():
            pairs=row['pairs']
            logs=[math.log(p['candidate']['ms']/p['baseline']['ms'] if name=='build' else p['candidate']/p['baseline']) for p in pairs]
            output['controls'][name+'/'+key]=dict(pairs=len(pairs),**paired.interval(logs,1729,statistics.median))
    return output


if __name__ == '__main__':
    print(json.dumps(main(Path(sys.argv[1])), indent=2))
