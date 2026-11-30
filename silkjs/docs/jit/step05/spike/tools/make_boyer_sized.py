#!/usr/bin/env python3
"""make_boyer_sized.py FIXED_DIR OUT_DIR K ...: writes OUT_DIR/s-boyer-<K>.js, the x20 EarleyBoyer
runner reduced to Boyer, whose rewritten term (the input of tautologyp) is kept alive in a ring of
the last K runs (K = 0: Octane, nothing kept). Same clock as make_warm.py, captured before the
prelude. 40 runs (as the x20 runner), each timed. It prints one line:
  SIZED keep K total MS steady MS max_run MS heap BYTES
`steady` is the median of the last 20 runs times 40. `heap` is V8's heapUsed after a full
collection at the end when the engine exposes gc (node --expose-gc), else -1.
"""
import pathlib, sys

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from make_splay_sized import PRELUDE_CLOCK  # noqa: E402  (same clock text)

src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
s = (src / "x20-earley-boyer.js").read_text()
call = "(answer = (tautologyp_nboyer((rewrite_nboyer(sc_term_21)), null, null)));"
assert s.count(call) == 1
s = s.replace(call, "(answer = (tautologyp_nboyer((__keepTerm(rewrite_nboyer(sc_term_21))), null, null)));")
loop = "BenchmarkSuite.ResetRNG(); b.Setup();\n    for (var k = 0; k < 40; k++) b.run();\n    b.TearDown();"
assert s.count(loop) == 1
timed = """if (b.name != 'Boyer') continue;
    BenchmarkSuite.ResetRNG(); b.Setup();
    var __t = [];
    for (var k = 0; k < 40; k++) { var __a = __host_now(); b.run(); __t.push(__host_now() - __a); }
    var __tot = 0, __mx = 0; for (var q = 0; q < __t.length; q++) { __tot += __t[q]; if (__t[q] > __mx) __mx = __t[q]; }
    var __l = __t.slice(20).sort(function (x, y) { return x - y; });
    var __heap = -1;
    if (typeof gc === 'function' && typeof process !== 'undefined') { gc(); __heap = process.memoryUsage().heapUsed; }
    __print('SIZED keep ' + __K + ' total ' + __tot.toFixed(3) + ' steady ' + ((__l[9] + __l[10]) / 2 * 40).toFixed(3) +
      ' max_run ' + __mx.toFixed(3) + ' heap ' + __heap);
    b.TearDown();"""
s = s.replace(loop, timed)
for k in sys.argv[3:]:
    k = int(k)
    ring = "var __K = %d, __ring = [], __ri = 0;\nfunction __keepTerm(t) { if (__K > 0) { __ring[__ri] = t; __ri = (__ri + 1) %% __K; } return t; }\n" % k
    (out / ("s-boyer-%d.js" % k)).write_text(PRELUDE_CLOCK + ring + s)
