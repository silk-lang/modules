#!/usr/bin/env python3
"""rrun.py CPU CMD...: runs CMD pinned to CPU and prints its stdout, then one line
  RUSAGE user_ms U sys_ms S maxrss_kb R minflt F
from wait4() of the whole process."""
import os, sys

cpu, cmd = int(sys.argv[1]), sys.argv[2:]
pid = os.fork()
if pid == 0:
    os.sched_setaffinity(0, {cpu})
    os.execvp(cmd[0], cmd)
_, status, ru = os.wait4(pid, 0)
sys.stdout.flush()
print("RUSAGE user_ms %.1f sys_ms %.1f maxrss_kb %d minflt %d status %d" % (
    ru.ru_utime * 1e3, ru.ru_stime * 1e3, ru.ru_maxrss, ru.ru_minflt, status))
sys.exit(0 if status == 0 else 1)
