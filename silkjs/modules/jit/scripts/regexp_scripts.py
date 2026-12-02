#!/usr/bin/env python3
"""Runs the scripts of tests/regexp on the JIT shell in each configuration that runs RegExp code.

    python3 scripts/regexp_scripts.py <silkjs-jit-shell> [script.js ...]

Each script prints what it computes; it passes when every configuration prints what the
interpreter prints (status and output). The scripts cover exec, test, replace (string, $
patterns, function), replaceAll, split with limits, match, matchAll, search, sticky and global
lastIndex, the legacy RegExp statics after each, named groups and the d flag, lookbehind, back
references, subjects with units above 255 and surrogate pairs, a 1 MB subject, a pattern with 255
captures, and the calls a direct path must decline: a subclass with its own exec, a patched
RegExp.prototype.exec and a replaced Array.prototype.push
(silkjs/docs/jit/designs-draft/step5-regexp.md, section 8.2).

The configurations (design 8.2): the interpreter with every regexp program compiled at its first
use, the same in check mode (every native answer compared with the interpreter's; a difference
traps), and baseline and optimized code taking every function at its first entry, with regexp
code.
"""
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIGS = (
    ("--jit-regexp=1",),
    ("--jit-regexp=1", "--jit-regexp-check"),
    ("--jit-baseline", "--jit-threshold=1", "--jit-regexp=1"),
    ("--jit-opt=1", "--jit-threshold=1", "--jit-regexp=1"),
)

def output(command):
    try:
        run = subprocess.run(command, capture_output=True, timeout=300, check=False)
    except subprocess.TimeoutExpired:
        return None, b"timed out"
    return run.returncode, run.stdout + run.stderr


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    shell = sys.argv[1]
    folder = os.path.join(HERE, "tests", "regexp")
    scripts = sys.argv[2:] or sorted(os.path.join(folder, n) for n in os.listdir(folder) if n.endswith(".js"))
    failed = 0
    for script in scripts:
        expected = output([shell, script])
        if expected[0] != 0:
            failed += 1
            print("FAIL %s in the interpreter (status %s): %s" % (os.path.basename(script), expected[0], expected[1][-400:].decode(errors="replace")))
            continue
        for config in CONFIGS:
            got = output([shell, *config, script])
            if got != expected:
                failed += 1
                print("FAIL %s with %s (status %s, interpreter %s)" % (os.path.basename(script), " ".join(config), got[0], expected[0]))
    names = ", ".join(" ".join(config) for config in CONFIGS)
    print("%d scripts against the interpreter with %s: %s" % (len(scripts), names, "%d runs differ" % failed if failed else "all agree"))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
