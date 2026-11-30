#!/usr/bin/env python3
"""Compare the interpreter, baseline code (--jit) and optimized code (--jit-opt) on fixed Octane
inputs.

Each fresh process runs the suite's setup, the fixed number of iterations v8bench.py uses for
its eight (one for the rest), and its teardown, including application state assertions.
"""
import argparse
import os
from pathlib import Path
import subprocess
import sys
import tempfile

OCTANE = {
    "richards": ["richards"], "deltablue": ["deltablue"], "crypto": ["crypto"], "raytrace": ["raytrace"],
    "earley-boyer": ["earley-boyer"], "regexp": ["regexp"], "splay": ["splay"], "navier-stokes": ["navier-stokes"],
    "pdfjs": ["pdfjs"], "mandreel": ["mandreel"], "gbemu": ["gbemu-part1", "gbemu-part2"], "code-load": ["code-load"],
    "box2d": ["box2d"], "zlib": ["zlib", "zlib-data"], "typescript": ["typescript", "typescript-input", "typescript-compiler"],
}
# Fixed iterations: v8bench.py's for its eight, one for the rest.
FIXED = {"richards": 20, "deltablue": 20, "crypto": 4, "raytrace": 8, "earley-boyer": 2, "regexp": 2,
         "splay": 4, "navier-stokes": 2}
PRINT = "var __print = (typeof print === 'function') ? print : console.log.bind(console);\n"
FIXED_RUNNER = PRINT + """for (var s = 0; s < BenchmarkSuite.suites.length; s++) {
  var suite = BenchmarkSuite.suites[s];
  for (var i = 0; i < suite.benchmarks.length; i++) {
    var b = suite.benchmarks[i];
    BenchmarkSuite.ResetRNG(); b.Setup();
    for (var k = 0; k < %d; k++) b.run();
    b.TearDown();
  }
  __print(suite.name + ' done');
}
"""

def source(directory, files):
    out = []
    for name in ["base"] + files:
        with open(os.path.join(directory, name + ".js"), encoding="utf-8") as f:
            out.append(f.read())
    return "if (typeof read === 'undefined') var read = function(){ throw new Error('no read'); };\n" + "".join(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--engine", required=True, type=Path)
    parser.add_argument("--shell", required=True, type=Path)
    parser.add_argument("--octane", required=True, type=Path, help="directory containing Octane base.js")
    parser.add_argument("--only", nargs="+", choices=OCTANE, default=list(OCTANE))
    args = parser.parse_args()
    engines = {
        "interpreter": [args.engine.resolve()],
        "baseline": [args.shell.resolve(), "--jit"],
        "opt": [args.shell.resolve(), "--jit-opt"],
    }
    ok = True
    env = dict(os.environ, SILKJS_PREPARSE_THREADS="0")
    with tempfile.TemporaryDirectory() as temp:
        for name in args.only:
            script = Path(temp, name + ".js")
            script.write_text(source(args.octane, OCTANE[name]) + FIXED_RUNNER % FIXED.get(name, 1))
            reference = None
            for mode, command in engines.items():
                run = subprocess.run([*command, script], cwd=args.octane, env=env,
                                     capture_output=True, text=True, timeout=300)
                if mode == "interpreter":
                    reference = run.stdout
                if run.returncode or not run.stdout.rstrip().endswith(" done") or run.stdout != reference:
                    print(f"{name} {mode} failed (exit {run.returncode})", file=sys.stderr)
                    if run.stderr:
                        print(run.stderr.rstrip(), file=sys.stderr)
                    if run.stdout != reference:
                        print(f"expected {reference!r}, got {run.stdout!r}", file=sys.stderr)
                    ok = False
                else:
                    print(f"{name} {mode} passed", flush=True)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
