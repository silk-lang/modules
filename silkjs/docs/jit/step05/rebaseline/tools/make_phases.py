#!/usr/bin/env python3
"""make_phases.py WARM_DIR: writes WARM_DIR/w-splay-phases.js, w-splay.js with Setup and
TearDown timed on the same captured clock as the run chunks, printed as a PHASES line."""
import pathlib, sys

d = pathlib.Path(sys.argv[1])
s = (d / "w-splay.js").read_text()
assert s.count("b.Setup();") == 1 and s.count("b.TearDown();") == 1
s = s.replace("b.Setup();", "var __s0 = __host_now(); b.Setup(); var __setup = __host_now() - __s0;")
s = s.replace("b.TearDown();", "var __d0 = __host_now(); b.TearDown(); var __down = __host_now() - __d0; "
              "__print('PHASES setup ' + __setup.toFixed(3) + ' teardown ' + __down.toFixed(3));")
(d / "w-splay-phases.js").write_text(s)
