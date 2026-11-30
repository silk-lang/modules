#!/usr/bin/env python3
"""make_warm.py FIXED_DIR OUT_DIR: writes w-<bench>.js, the fixed-work x20 runners of
modules/jit/prof/bench/fixed with the run loop split into 20 timed chunks. Each run prints the
total, the median of the last ten chunks (steady state) times 20, and the excess of the total
over it (warm-up, plus collector spikes on Splay)."""
import pathlib, re, sys

BENCH = ["richards", "deltablue", "crypto", "raytrace", "earley-boyer", "regexp", "splay", "navier-stokes"]
src, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
for b in BENCH:
    s = (src / f"x20-{b}.js").read_text()
    m = re.search(r"for \(var k = 0; k < (\d+); k\+\+\) b\.run\(\);", s)
    assert m, b
    n = int(m.group(1))
    new = """var __now=(typeof process!=='undefined')?function(){var t=process.hrtime();return t[0]*1e3+t[1]/1e6}:function(){return Date.now()};
    var __N=%d,__C=__N/20,__t=[];for (var k = 0; k < __N; k+=__C) {var __a=__now(); for (var j=0;j<__C;j++) b.run(); __t.push(__now()-__a);}
    var __tot=0; for (var q=0;q<__t.length;q++) __tot+=__t[q];
    var __l=__t.slice(10); __l.sort(function(x,y){return x-y}); var __med=__l[5];
    __print('TIMES runs '+__N+' total '+__tot.toFixed(1)+' first_chunk '+__t[0].toFixed(1)+' steady_chunk_med '+__med.toFixed(2)+' steady_total '+(__med*20).toFixed(1)+' warm_excess '+(__tot-__med*20).toFixed(1));""" % n
    (out / f"w-{b}.js").write_text(s[:m.start()] + new + s[m.end():])
