import runpy
import unittest
from pathlib import Path

profile = runpy.run_path(str(Path(__file__).with_name('profile-summary.py')))


class ProfileIndicesTest(unittest.TestCase):
    def test_engines_number_imports_differently(self):
        # Two function imports, then the hot loop at module index 2 (defined ordinal 0).
        wt = dict(threads=[dict(samples=dict(stack=[0]), stackTable=dict(frame=[0]),
            frameTable=dict(func=[0]), stringArray=['<wasm function 0>'], funcTable=dict(name=[0]))])
        v8 = dict(nodes=[dict(id=1, callFrame=dict(functionName='wasm-function[2]'))], samples=[1])
        for data, mode in [(wt, 'wasmtime'), (v8, 'v8')]:
            self.assertEqual(profile['self_samples'](data, mode, 2), (1, {2: 1}))
