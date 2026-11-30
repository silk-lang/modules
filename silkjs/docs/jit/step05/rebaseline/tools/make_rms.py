#!/usr/bin/env python3
"""make_rms.py WARM_DIR: writes WARM_DIR/w-splay-rms.js, w-splay.js plus one print of Splay's
own latency statistics (SplayRMS, the value Octane's SplayLatency score divides into
2,739,514) just before TearDown, which resets them. The timed chunks are unchanged."""
import pathlib, sys

d = pathlib.Path(sys.argv[1])
s = (d / "w-splay.js").read_text()
hook = ("__print('SPLAYRMS SplayRMS ' + SplayRMS() + ' samples ' + splaySamples + ' rms_ms ' + "
        "Math.sqrt(splaySumOfSquaredPauses / splaySamples).toFixed(4) + ' octane_latency_score ' + "
        "Math.round(100 * 2739514 / SplayRMS())); b.TearDown();")
assert s.count("b.TearDown();") == 1
(d / "w-splay-rms.js").write_text(s.replace("b.TearDown();", hook))
