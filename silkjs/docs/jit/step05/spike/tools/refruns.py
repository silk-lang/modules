#!/usr/bin/env python3
"""Interleaved timed runs of the evidence pack's alloc.c and kernels.c variants.

Every binary prints its own best of 5 timed repetitions. This driver runs each binary once per
round, pinned to one core, rotating the order every round, and keeps every figure it prints.

  python3 refruns.py --rounds 15 --cpu 1 --bin DIR --out refruns.json [--only NAME ...]
"""
import argparse, json, os, re, statistics, subprocess, sys

ALLOC = [f"alloc_s{s}_ea{e}" for s in (1, 2, 3) for e in (0, 1)]
KERN = [f"kern_e{el}_k{k}" for el in (1, 2, 3) for k in (0, 1)]
PAT = re.compile(r"^(\w+) ([0-9.]+) ns/")


def run(path, cpu):
    p = subprocess.Popen(["taskset", "-c", str(cpu), path], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    out, err = p.communicate()
    if p.returncode != 0:
        sys.exit(f"FAIL {path}: rc {p.returncode} {err.decode()}")
    figs = {}
    for line in out.decode().splitlines():
        m = PAT.match(line)
        if m:
            figs[m.group(1)] = float(m.group(2))
    return figs, out.decode()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--rounds", type=int, default=15)
    ap.add_argument("--cpu", type=int, default=1)
    ap.add_argument("--bin", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", nargs="*", help="binary names to run instead of the 12 variants")
    a = ap.parse_args()
    names = a.only or (ALLOC + KERN)
    raw = {n: [] for n in names}
    for r in range(a.rounds):
        k = r % len(names)
        for n in names[k:] + names[:k]:
            figs, _ = run(os.path.join(a.bin, n), a.cpu)
            raw[n].append(figs)
        print(f"round {r + 1}/{a.rounds}", file=sys.stderr, flush=True)
    summary = {}
    for n in names:
        keys = raw[n][0].keys()
        summary[n] = {key: {"min": min(x[key] for x in raw[n]),
                            "median": statistics.median(x[key] for x in raw[n])} for key in keys}
    json.dump({"rounds": a.rounds, "cpu": a.cpu, "raw": raw, "summary": summary}, open(a.out, "w"), indent=1)
    for n in names:
        print(n, " ".join(f"{k} {v['min']:.3f}/{v['median']:.3f}" for k, v in summary[n].items()))


if __name__ == "__main__":
    main()
