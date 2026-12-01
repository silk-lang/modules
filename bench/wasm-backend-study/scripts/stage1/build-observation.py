"""Measure one compiler invocation and its waited-for subprocesses using POSIX rusage."""
import json
import resource
import subprocess
import sys
import time

start = time.perf_counter_ns()
run = subprocess.run(sys.argv[1:], stdout=sys.stderr)
elapsed = (time.perf_counter_ns() - start) / 1e6
if run.returncode:
    raise SystemExit(run.returncode)
usage = resource.getrusage(resource.RUSAGE_CHILDREN)
print(json.dumps(dict(ms=elapsed, userMs=usage.ru_utime*1000, systemMs=usage.ru_stime*1000)))
