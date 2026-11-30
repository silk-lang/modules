#!/usr/bin/env python3
"""make_splay_sized.py FIXED_DIR OUT_DIR N[:R] ...: writes OUT_DIR/s-splay-<N>.js (or s-splay-<N>-r<R>.js),
the x20 Splay runner with kSplayTreeSize = N (Octane: 8,000) and R runs (default 80, a multiple of 4), the clock of make_warm.py captured before the
Octane prelude, and Setup, the 80 runs (in 20 chunks of 4) and TearDown timed separately.

It prints one line:
  SIZED n N setup MS runs MS steady MS teardown MS heap BYTES
`steady` is the median of the second half of the chunks times the chunk count (with R = 80: the
median of the last 10 of 20 chunks times 20, as in make_warm.py). `heap` is V8's
heapUsed after a full collection at the end of Setup when the engine exposes gc (node
--expose-gc), else -1.
"""
import pathlib, re, sys

PRELUDE_CLOCK = """var __host_now = (typeof process !== 'undefined' && process.hrtime && typeof process.hrtime.bigint === 'function')
  ? function () { return Number(process.hrtime.bigint()) / 1e6; }
  : (typeof __hrtime === 'function')
    ? function () { return __hrtime() / 1e6; }
    : (typeof performance !== 'undefined' && typeof performance.now === 'function' && performance.now !== Date.now)
      ? performance.now.bind(performance)
      : null;
if (!__host_now) { throw new Error('high-resolution monotonic timer required (refusing Date.now)'); }
if (typeof performance === 'undefined') { var performance = {}; }
if (typeof performance.now !== 'function' || performance.now === Date.now) { performance.now = __host_now; }
"""

src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
s = (src / "x20-splay.js").read_text()
assert s.count("var kSplayTreeSize = 8000;") == 1
loop = "BenchmarkSuite.ResetRNG(); b.Setup();\n    for (var k = 0; k < 80; k++) b.run();\n    b.TearDown();"
assert s.count(loop) == 1
timed = """BenchmarkSuite.ResetRNG();
    var __s0 = __host_now(); b.Setup(); var __setup = __host_now() - __s0;
    var __heap = -1;
    if (typeof gc === 'function' && typeof process !== 'undefined') { gc(); __heap = process.memoryUsage().heapUsed; }
    var __t = [];
    for (var k = 0; k < __R; k += 4) { var __a = __host_now(); for (var j = 0; j < 4; j++) b.run(); __t.push(__host_now() - __a); }
    var __runs = 0; for (var q = 0; q < __t.length; q++) __runs += __t[q];
    var __l = __t.slice(__t.length >> 1).sort(function (x, y) { return x - y; });
    var __d0 = __host_now(); b.TearDown(); var __down = __host_now() - __d0;
    __print('SIZED n ' + kSplayTreeSize + ' setup ' + __setup.toFixed(3) + ' runs ' + __runs.toFixed(3) +
      ' steady ' + (__l.length ? (__l[(__l.length - 1) >> 1] + __l[__l.length >> 1]) / 2 * __t.length : 0).toFixed(3) + ' teardown ' + __down.toFixed(3) + ' heap ' + __heap);"""
for arg in sys.argv[3:]:
    n, _, r = arg.partition(":")
    r = int(r or 80)
    assert r % 4 == 0
    t = s.replace("var kSplayTreeSize = 8000;", "var kSplayTreeSize = %d;" % int(n)).replace(loop, timed.replace("__R", str(r)))
    name = "s-splay-%d.js" % int(n) if r == 80 else "s-splay-%d-r%d.js" % (int(n), r)
    (out / name).write_text(PRELUDE_CLOCK + t)
