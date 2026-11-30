#!/usr/bin/env python3
"""matrix.py --rounds R --cpu C --out OUT.json CELLS.json

Interleaved timed runs. CELLS.json is a list of {"name": ..., "cmd": [...]} (cmd may carry env as
{"env": {...}}). Each round runs every cell once, pinned to CPU, in an order rotated each round,
and keeps the process's stdout key/value pairs (every `key value` pair of MODEL and SIZED lines)
plus wait4() user and system CPU, peak RSS and minor faults. Any failed run fails the whole matrix.
"""
import argparse, json, os, statistics, subprocess, sys


def parse(out):
    d = {}
    for line in out.splitlines():
        w = line.split()
        if not w or w[0] not in ("MODEL", "SIZED"):
            continue
        i = 1
        while i < len(w):
            if i + 1 < len(w):
                try:
                    d[w[i]] = float(w[i + 1]); i += 2; continue
                except ValueError:
                    pass
            i += 1
    return d


def run(cell, cpu):
    env = dict(os.environ)
    env.update(cell.get("env", {}))
    r, w = os.pipe()
    pid = os.fork()
    if pid == 0:
        os.close(r)
        os.dup2(w, 1)
        os.sched_setaffinity(0, {cpu})
        os.execvpe(cell["cmd"][0], cell["cmd"], env)
    os.close(w)
    chunks = []
    while True:
        b = os.read(r, 65536)
        if not b:
            break
        chunks.append(b)
    os.close(r)
    _, status, ru = os.wait4(pid, 0)
    out = b"".join(chunks).decode()
    if status != 0:
        sys.exit("FAIL %s: status %d\n%s" % (cell["name"], status, out))
    d = parse(out)
    d.update(user_ms=ru.ru_utime * 1e3, sys_ms=ru.ru_stime * 1e3, cpu_ms=(ru.ru_utime + ru.ru_stime) * 1e3,
             maxrss_mb=ru.ru_maxrss / 1024.0, minflt=ru.ru_minflt)
    return d


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rounds", type=int, default=15)
    ap.add_argument("--cpu", type=int, default=1)
    ap.add_argument("--out", required=True)
    ap.add_argument("cells")
    a = ap.parse_args()
    cells = json.load(open(a.cells))
    raw = {c["name"]: [] for c in cells}
    for rd in range(a.rounds):
        k = rd % len(cells)
        for c in cells[k:] + cells[:k]:
            raw[c["name"]].append(run(c, a.cpu))
        print("round %d/%d" % (rd + 1, a.rounds), file=sys.stderr, flush=True)
        json.dump({"rounds_done": rd + 1, "cpu": a.cpu, "cells": cells, "raw": raw}, open(a.out, "w"), indent=0)
    summ = {}
    for c in cells:
        rs = raw[c["name"]]
        summ[c["name"]] = {k: {"min": min(x[k] for x in rs), "median": statistics.median(x[k] for x in rs),
                               "max": max(x[k] for x in rs)} for k in rs[0] if all(k in x for x in rs)}
    json.dump({"rounds": a.rounds, "cpu": a.cpu, "cells": cells, "raw": raw, "summary": summ}, open(a.out, "w"), indent=0)


if __name__ == "__main__":
    main()
