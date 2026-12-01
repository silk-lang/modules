#!/usr/bin/env python3
"""CPU ms (user+sys, whole process, pinned to one core) of the eight fixed-work x20 benchmarks
under named engine configurations, interleaved and rotated per round.

    FIXED=<dir of x20-*.js> engines.py --rounds 15 --cpu 1 --out out.json NAME='cmd args' NAME2='cmd args' ...

Every round must succeed (exit 0 and 'done' in stdout); any failure marks the cell FAIL
rather than silently dropping failed samples. Saves raw per-round samples, min, median, IQR,
max, and run metadata to --out.

Phases (step 6 design, section 14). An engine named NAME@cold or NAME@warm uses a cache, and its
command must name it as {cache}; any other engine must not. The tool gives each phase engine and
benchmark its own {cache} path (a file or a directory, whichever the engine makes) in a private
directory it deletes at the end.
- NAME@cold: {cache} is deleted before every timed run.
- NAME@warm: one untimed training run per benchmark from an empty {cache}, before the first timed
  round; the trained cache is put back over {cache} before every timed run. A timed run that leaves
  {cache} different from the trained one is counted in the cell's `rewrote` (printed as a trailing
  '*'); the sample still counts. A training run that fails, or leaves no cache, fails the cell.
Example, the V8 warm column: v8@warm='env NODE_COMPILE_CACHE={cache} node'.
"""
import argparse, filecmp, json, os, platform, resource, shlex, shutil, statistics, subprocess, sys, tempfile

FIXED = os.environ.get("FIXED", "modules/jit/prof/bench/fixed")  # lib-silkjs: the fixed-work x20 runners
BENCH = ["richards", "deltablue", "crypto", "raytrace", "earley-boyer", "regexp", "splay", "navier-stokes"]


def cpu_seconds(command, cpu, env):
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    r = subprocess.run(["taskset", "-c", str(cpu), *command], capture_output=True, env=env)
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    if r.returncode != 0 or b"done" not in r.stdout:
        return None, r.returncode, r.stderr.decode("utf-8", "replace")[:200]
    return (after.ru_utime - before.ru_utime) + (after.ru_stime - before.ru_stime), 0, ""


def remove(path):
    if os.path.isdir(path) and not os.path.islink(path):
        shutil.rmtree(path)
    elif os.path.lexists(path):
        os.remove(path)


def copy(src, dst):
    remove(dst)
    if os.path.isdir(src):
        shutil.copytree(src, dst, symlinks=True)
    else:
        shutil.copy2(src, dst)


def same(a, b):
    """True when a and b hold the same bytes: two files, or two directory trees."""
    if os.path.isdir(a) != os.path.isdir(b) or not os.path.lexists(b):
        return False
    if not os.path.isdir(a):
        return filecmp.cmp(a, b, shallow=False)
    c = filecmp.dircmp(a, b)
    if c.left_only or c.right_only or c.funny_files:
        return False
    _, diff, err = filecmp.cmpfiles(a, b, c.common_files, shallow=False)
    return not diff and not err and all(same(os.path.join(a, d), os.path.join(b, d)) for d in c.common_dirs)


class Engine:
    def __init__(self, spec, root):
        self.name, cmd = spec.split("=", 1)
        self.cmd = shlex.split(cmd)
        self.phase = self.name.rsplit("@", 1)[1] if "@" in self.name else None
        uses_cache = any("{cache}" in w for w in self.cmd)
        if self.phase not in (None, "cold", "warm"):
            sys.exit(f"engines.py: {self.name}: the phase must be @cold or @warm")
        if uses_cache != (self.phase is not None):
            sys.exit(f"engines.py: {self.name}: {{cache}} belongs in the command of a @cold or @warm engine, and only there")
        self.dir = os.path.join(root, self.name.replace("/", "_")) if self.phase else None

    def cache(self, bench):
        return os.path.join(self.dir, bench, "cache")

    def trained(self, bench):
        return os.path.join(self.dir, bench, "trained")

    def command(self, bench, path):
        words = [w.replace("{cache}", self.cache(bench)) for w in self.cmd] if self.phase else self.cmd
        return [*words, path]

    def train(self, bench, path, cpu, env):
        """The untimed training run of a @warm engine. Returns an error string, or None."""
        os.makedirs(os.path.join(self.dir, bench), exist_ok=True)
        remove(self.cache(bench))
        t, rc, err = cpu_seconds(self.command(bench, path), cpu, env)
        if t is None:
            return f"training run failed: rc={rc} {err}"
        if not os.path.lexists(self.cache(bench)):
            return "training run left no cache"
        copy(self.cache(bench), self.trained(bench))
        return None

    def prepare(self, bench):
        if self.phase == "cold":
            os.makedirs(os.path.join(self.dir, bench), exist_ok=True)
            remove(self.cache(bench))
        elif self.phase == "warm":
            copy(self.trained(bench), self.cache(bench))

    def rewrote(self, bench):
        return self.phase == "warm" and not same(self.trained(bench), self.cache(bench))


def summarize(samples_ms, failures, phase, rewrote):
    extra = {"phase": phase, "rewrote": rewrote} if phase == "warm" else {"phase": phase} if phase else {}
    if failures or not samples_ms:
        return {
            "ok": False,
            "samples_ms": samples_ms,
            "n": len(samples_ms),
            "failures": failures,
            "median_ms": None,
            **extra,
        }
    s = sorted(samples_ms)
    q = statistics.quantiles(s, n=4) if len(s) >= 4 else [s[0], statistics.median(s), s[-1]]
    return {
        "ok": True,
        "samples_ms": [round(x, 3) for x in samples_ms],
        "n": len(samples_ms),
        "failures": 0,
        "min_ms": round(s[0], 3),
        "median_ms": round(statistics.median(s), 3),
        "iqr_ms": round(q[2] - q[0], 3),
        "max_ms": round(s[-1], 3),
        **extra,
    }


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--rounds", type=int, default=15)
    p.add_argument("--cpu", type=int, default=1)
    p.add_argument("--only", default=",".join(BENCH))
    p.add_argument("--out")
    p.add_argument("engines", nargs="+")
    a = p.parse_args()
    root = tempfile.mkdtemp(prefix="engines-cache-")
    try:
        run(a, [Engine(e, root) for e in a.engines])
    finally:
        shutil.rmtree(root, ignore_errors=True)


def run(a, engines):
    env = {k: v for k, v in os.environ.items() if k not in ("NODE_OPTIONS", "BUN_OPTIONS")}
    env["SILKJS_PREPARSE_THREADS"] = "0"
    result = {
        "meta": {
            "rounds": a.rounds,
            "cpu": a.cpu,
            "fixed_dir": FIXED,
            "platform": platform.platform(),
            "engines": {e.name: e.cmd for e in engines},
            "phases": {e.name: e.phase for e in engines if e.phase},
        },
        "benchmarks": {},
    }
    any_failed = False
    width = {e.name: max(12, len(e.name) + 2) for e in engines}
    print("bench".ljust(14) + "".join(e.name.rjust(width[e.name]) for e in engines), flush=True)
    for b in a.only.split(","):
        path = f"{FIXED}/x20-{b}.js"
        times = {e.name: [] for e in engines}
        fails = {e.name: 0 for e in engines}
        rewrote = {e.name: 0 for e in engines}
        untrained = set()
        for e in engines:
            if e.phase == "warm":
                err = e.train(b, path, a.cpu, env)
                if err:
                    untrained.add(e.name)
                    fails[e.name] = a.rounds
                    any_failed = True
                    print(f"FAIL {b} {e.name}: {err}", file=sys.stderr, flush=True)
        for rnd in range(a.rounds):
            f = rnd % len(engines)
            for e in engines[f:] + engines[:f]:
                if e.name in untrained:
                    continue
                e.prepare(b)
                t, rc, err = cpu_seconds(e.command(b, path), a.cpu, env)
                if t is None:
                    fails[e.name] += 1
                    any_failed = True
                    print(f"FAIL {b} {e.name} round {rnd}: rc={rc} {err}", file=sys.stderr, flush=True)
                else:
                    times[e.name].append(t * 1000.0)
                    if e.rewrote(b):
                        rewrote[e.name] += 1
        result["benchmarks"][b] = {e.name: summarize(times[e.name], fails[e.name], e.phase, rewrote[e.name]) for e in engines}
        row = []
        for e in engines:
            cell = result["benchmarks"][b][e.name]
            mark = "*" if cell.get("rewrote") else ""
            row.append((f"{cell['median_ms']:.1f}{mark}" if cell["ok"] else "FAIL").rjust(width[e.name]))
        print(b.ljust(14) + "".join(row), flush=True)
    if a.out:
        with open(a.out, "w") as fp:
            json.dump(result, fp, indent=2)
    if any_failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
