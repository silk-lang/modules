import importlib.util
import math
import statistics
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('runner', Path(__file__).with_name('paired-runtime.py'))
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class PairedRuntimeTests(unittest.TestCase):
    def test_a_checksum_and_one_positive_time_are_required(self):
        work = dict(checksum=r'^checksum (\d+)$', expected='42')
        valid = 'checksum 42\nnoise\ncompute_ns 3\n'
        self.assertEqual(runner.observation(valid, work), 3)
        for invalid in (valid.replace('42', '21'), valid + 'checksum 42\n',
                        valid + 'compute_ns 1\n', valid.replace('ns 3', 'ns 0'),
                        valid + 'DIGEST DIFFERS', valid + 'against a full restyle: 2 differences'):
            with self.subTest(output=invalid):
                with self.assertRaises(ValueError):
                    runner.observation(invalid, work)

    def test_equal_project_weight_and_joint_trial_resampling(self):
        works = [dict(id=n, project=p) for n, p in [('a', 'one'), ('b', 'one'), ('c', 'two')]]
        trials = []
        for i in range(15):
            # Factors shared across the first project cancel the second in every block.
            x = 1 + i / 10
            trials.append({n: dict(baseline=100, candidate=100 * factor)
                           for n, factor in [('a', x), ('b', 4*x), ('c', 1/x)]})
        result = runner.suite_estimates(works, trials, 17)
        for statistic in result['suite'].values():
            self.assertAlmostEqual(statistic, math.sqrt(2))

    def test_stage1_median_is_robust_to_an_isolated_steal_spike(self):
        pairs = [dict(baseline=100, candidate=102) for _ in range(29)]
        pairs.append(dict(baseline=100, candidate=100_000))
        result = runner.estimate(pairs, 1729, statistics.median)
        for value in result.values():
            self.assertAlmostEqual(value, 1.02)
