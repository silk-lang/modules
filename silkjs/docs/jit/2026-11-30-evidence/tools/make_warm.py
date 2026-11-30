#!/usr/bin/env python3
"""make_warm.py FIXED_DIR OUT_DIR: writes w-<bench>.js, the fixed-work x20 runners of
modules/jit/prof/bench/fixed with the run loop split into 20 timed chunks.

Captures the host high-resolution monotonic clock BEFORE the Octane prelude runs (the
Octane prelude polyfills `performance.now = ... || Date.now`, which would otherwise defeat
a post-prelude check). Rejects 1-ms Date.now and exposes the captured clock to both the
chunk loop and Splay's latency harness. Emits all 20 raw chunks and the true median of the
last 10 chunks.
"""
import pathlib, re, sys

BENCH = ["richards", "deltablue", "crypto", "raytrace", "earley-boyer", "regexp", "splay", "navier-stokes"]
src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])

PRELUDE_CLOCK = """// Captured BEFORE Octane's prelude polyfills performance.now with Date.now.
var __host_now = (typeof process !== 'undefined' && process.hrtime && typeof process.hrtime.bigint === 'function')
  ? function () { return Number(process.hrtime.bigint()) / 1e6; }
  : (typeof __hrtime === 'function')
    ? function () { return __hrtime() / 1e6; }  // __hrtime must return monotonic nanoseconds
    : (typeof performance !== 'undefined' && typeof performance.now === 'function' && performance.now !== Date.now)
      ? performance.now.bind(performance)
      : null;
if (!__host_now) { throw new Error('make_warm: high-resolution monotonic timer required before prelude (refusing Date.now)'); }
if (typeof performance === 'undefined') { var performance = {}; }
if (typeof performance.now !== 'function' || performance.now === Date.now) { performance.now = __host_now; }
"""

for b in BENCH:
    s = (src / f"x20-{b}.js").read_text()
    m = re.search(r"for \(var k = 0; k < (\d+); k\+\+\) b\.run\(\);", s)
    assert m, b
    n = int(m.group(1))
    new = """var __N=%d, __C=__N/20, __t=[];
    for (var k = 0; k < __N; k += __C) {
      var __a = __host_now();
      for (var j = 0; j < __C; j++) b.run();
      __t.push(__host_now() - __a);
    }
    var __tot = 0; for (var q = 0; q < __t.length; q++) __tot += __t[q];
    var __l = __t.slice(10).sort(function (x, y) { return x - y; });
    var __med = (__l[4] + __l[5]) / 2;
    var __raw = []; for (var r = 0; r < __t.length; r++) __raw.push(__t[r].toFixed(3));
    __print('CHUNKS ' + __raw.join(' '));
    __print('TIMES runs ' + __N + ' total ' + __tot.toFixed(3) + ' first_chunk ' + __t[0].toFixed(3) + ' steady_chunk_med ' + __med.toFixed(3) + ' steady_total ' + (__med * 20).toFixed(3) + ' half_diff_excess ' + (__tot - __med * 20).toFixed(3));""" % n
    (out / f"w-{b}.js").write_text(PRELUDE_CLOCK + s[:m.start()] + new + s[m.end():])
