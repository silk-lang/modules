#!/usr/bin/env python3
"""Generates programs aimed at counted loops (ssa_counted, step 1 design 5.8) and compares the
JIT with the interpreter.

    python3 scripts/gen_counted.py <silkjs-jit-shell> [--seed N] [--count N] [--jobs N]
                                   [--configs a,b] [--out DIR] [--show]

Each program has a few pieces. A piece is a kernel with a loop whose counter steps by one and
whose test compares the stepped counter with a bound (do-while, for, while, the counter on
either side of the comparison, the test on the stepped value or on the old one, `--n >= 0`
with a second variable stepping in the body, a test that breaks out of `while (true)`), a
body of element reads and stores by the induction variables and by other indexes, and
sometimes an outer counted loop around it. The kernel is copied once per input: each copy
warms on inputs the proofs hold for (arrays of Ints long enough), then runs once on one input
that is not: a start, a bound or a second variable at or near 0, the array's length, and
the 32-bit edges; arrays that are one array, shorter, with holes, doubles, strings or objects,
frozen, typed arrays and array-likes; the array cut, grown, refilled or frozen part way by a
call, a getter, valueOf, or `==`; an early break or return; the array's last reference dropped
before or during the loop (read through its storage). A cap (`c`, stepping by two) ends every
loop after a few thousand turns, so a bound near 2^31 does not run for long.

A program passes when every configuration prints what the interpreter prints (the shell with
no flag) and ends with the same status. Failing programs are kept in --out.
"""
import argparse
import concurrent.futures
import os
import random
import subprocess
import sys

CONFIGS = {
    "opt20": ["--jit-opt=20", "--jit-threshold=20"],
    "eager": ["--jit-opt=2", "--jit-threshold=1"],
    "eager1": ["--jit-opt=1", "--jit-threshold=1"],
    "stress3": ["--jit-opt=2", "--jit-threshold=1", "--jit-opt-stress=3"],
    "reconcile": ["--jit-opt=2", "--jit-threshold=1", "--jit-reconcile-every-safepoint"],
    "nocounted": ["--jit-opt=2", "--jit-threshold=1", "--jit-no-counted"],
}

PRELUDE = r"""
var out = [];
var __h = 0;
function N(v) {
  if (typeof v !== "number") return typeof v === "string" ? "s:" + v : String(v);
  if (v === 0 && 1 / v < 0) return "-0";
  return String(v);
}
function P(v) { var t = N(v); out.push(t); __h = (__h * 31 + t.length) | 0; for (var q = 0; q < t.length; q++) __h = (__h * 7 + t.charCodeAt(q)) | 0; }
function D(a) { if (a === null || a === undefined || typeof a !== "object") return String(a); var r = []; var n = a.length; if (n > 200) n = 200; for (var q = 0; q < n; q++) { var e = a[q]; r.push(typeof e === "object" && e !== null ? "o" + e.v : N(e)); } return a.length + ":" + r.join(","); }
function ints(n, k) { var a = []; for (var q = 0; q < n; q++) a.push((q * k + 3) & 1023); return a; }
var tgt = null, CUT = -1000000, HK = 0;
function hook() {
  if (tgt === null) return 0;
  var t = tgt;
  switch (HK) {
    case 0: t.length = 3; break;
    case 1: t.push(1, 2, 3); break;
    case 2: t.pop(); break;
    case 3: t[t.length + 5] = 9; break;
    case 4: t[2] = 1.5; break;
    case 5: t[1] = {v: 4}; break;
    case 6: t.length = 0; break;
    case 7: t.splice(1, 2); break;
    case 8: t.unshift(4); break;
    case 9: Object.freeze(t); break;
    case 10: t.reverse(); break;
    case 11: t.fill(7); break;
    case 12: t[3] = "x"; break;
    case 13: delete t[4]; break;
    case 14: for (var q = 0; q < 50; q++) t.push(q); break;
    case 15: t.shift(); break;
  }
  return 1;
}
var og = {}; Object.defineProperty(og, "g", { get: function () { hook(); return 1; } });
var ov = { valueOf: function () { hook(); return 5; }, g: 1 };
var holder = { arr: null };
"""

# Loop forms: (head, tail, counter, direction). The body goes between head and tail. The
# counter is `i` (or `n` for the am3 forms); direction is +1 when it counts up.
FORMS = [
    ("do {", "} while (++i < n);", "i", 1),
    ("do {", "} while (++i <= n);", "i", 1),
    ("do {", "} while (--i > n);", "i", -1),
    ("do {", "} while (--i >= n);", "i", -1),
    ("do {", "i++; } while (i < n);", "i", 1),
    ("do {", "i--; } while (i >= n);", "i", -1),
    ("do {", "} while (n > ++i);", "i", 1),
    ("do {", "} while (n <= --i);", "i", -1),
    ("for (; i < n; i++) {", "}", "i", 1),
    ("for (; i <= n; i++) {", "}", "i", 1),
    ("for (; i > n; i--) {", "}", "i", -1),
    ("for (; i >= n; i--) {", "}", "i", -1),
    ("while (++i < n) {", "}", "i", 1),
    ("while (--i >= n) {", "}", "i", -1),
    ("while (true) {", "if (++i >= n) break; }", "i", 1),
    ("while (true) {", "if (--i < n) break; }", "i", -1),
    ("while (--n >= 0) {", "i++; }", "n", 1),
    ("while (--n > 0) {", "i++; }", "n", 1),
    ("while (n-- > 0) {", "i++; }", "n", 1),
    ("while (--n >= 0) {", "i--; }", "n", -1),
]

EDGE_INTS = [0, 1, -1, 2, -2, 3, 7, 8, 15, 16, 31, 32, 63, 64, 99, 100, 101, 2147483647, 2147483646, 2147483645,
             -2147483648, -2147483647, -2147483646, 1073741824, -1073741824, 2147483600, -2147483600]


class Gen:
    def __init__(self, seed):
        self.r = random.Random(seed)
        self.n = 0

    def pick(self, xs):
        return self.r.choice(xs)

    def chance(self, p):
        return self.r.random() < p

    def name(self, base):
        self.n += 1
        return "%s%d" % (base, self.n)

    # ---- the kernel ----

    def statement(self, idx, jdx):
        """One statement of the body. idx and jdx are the index expressions of the two arrays."""
        c = self.r.random()
        if c < 0.18:
            return "s = (s + a[%s]) | 0;" % idx
        if c < 0.28:
            return "s = ((s & 0xffff) * 31 + b[%s]) | 0;" % jdx
        if c < 0.36:
            return "b[%s] = (a[%s] + s) & 0xffff;" % (jdx, idx)
        if c < 0.42:
            return "a[%s] = (a[%s] + 1) | 0;" % (idx, idx)
        if c < 0.46:
            return "b[%s] = {v: i};" % jdx
        if c < 0.50:
            return "b[%s] = a[%s];" % (jdx, idx)
        if c < 0.53:
            return "s = (s + a[%s] + a[%s]) | 0;" % (idx, jdx)
        if c < 0.56:
            return "if (a[%s] === %d) break;" % (idx, self.pick([3, 10, 17, 1, 7]))
        if c < 0.58:
            return "if (b[%s] === %d) return [-1, i, j];" % (jdx, self.pick([3, 10, 17, 1, 7]))
        if c < 0.61:
            return "s = (s + a[(i * 7) & 15]) | 0;"
        if c < 0.63:
            return "b[(i * 3) & 7] = i;"
        if c < 0.66:
            return "s = (s + a[i + %d]) | 0;" % self.pick([1, -1, 2])
        if c < 0.70:
            return "if (i == CUT) s = (s + hook()) | 0;"
        if c < 0.73:
            return "if (i == CUT) s = (s + o.g) | 0;"
        if c < 0.76:
            return "if (i == CUT && s < o) s = s + 1;"
        if c < 0.78:
            return "if (i == CUT && o == 5) s = s + 1;"
        if c < 0.80:
            return "if (i == CUT) s = (s + (o instanceof Object ? 1 : 0)) | 0;"
        if c < 0.83:
            return "var x = a[%s]; if (x !== undefined) s = (s ^ (x | 0)) | 0;" % idx
        if c < 0.86:
            return "if ((i & 3) == 1) j = j + 0; s = (s + (b[%s] | 0)) | 0;" % jdx
        if c < 0.89:
            return "if (s > 100000) s = s - 100000;"
        if c < 0.92:
            return "s = (s + (a[%s] > b[%s] ? 1 : 2)) | 0;" % (idx, jdx)
        if c < 0.95:
            return "b[%s] = b[%s] + a[%s];" % (jdx, jdx, idx)
        return "s = (s + a[%s] * 3) | 0;" % idx

    def kernel(self, name):
        form = self.pick(FORMS)
        head, tail, counter, direction = form
        jstep = self.pick(["j++;", "j--;", "", "j++;", "j++;"])
        jfirst = self.chance(0.4)
        idx = self.pick(["i", "i", "i", "j"])
        jdx = self.pick(["j", "j", "i"])
        body = ["if ((c = c + 2) > 4000) break;"]
        if jstep and jfirst:
            body.append(jstep)
        for _ in range(self.r.randint(1, 4)):
            body.append(self.statement(idx, jdx))
        if jstep and not jfirst:
            body.append(jstep)
        outer = self.chance(0.2)
        lines = ["function %s(a, b, s0, n, j0, o, m) {" % name,
                 "  var s = 0, i = s0, j = j0, c = 0;"]
        ind = "  "
        if outer:
            lines.append("  var n0 = n;")
            lines.append("  for (var q = 0; q < m; q++) {")
            lines.append("    i = s0 + q; j = j0; n = n0;")
            ind = "    "
        lines.append(ind + head)
        for st in body:
            lines.append(ind + "  " + st)
        lines.append(ind + tail)
        if outer:
            lines.append("    s = (s + (b[q] | 0)) | 0;")
            lines.append("  }")
        lines.append("  return [s, i, j, n];")
        lines.append("}")
        return lines, counter, direction, jstep

    def warm_args(self, counter, direction, jstep):
        # Arrays of 100 Ints; every index the warm runs use stays in 8 .. 92.
        if counter == "n":
            n = self.r.randint(8, 30)
            s0 = self.r.randint(10, 20) if direction > 0 else self.r.randint(50, 60)
        elif direction > 0:
            s0 = self.r.randint(8, 16)
            n = s0 + self.r.randint(2, 30)
        else:
            s0 = self.r.randint(40, 50)
            n = s0 - self.r.randint(2, 30)
        j0 = self.r.randint(45, 55)
        return s0, n, j0

    def edge_value(self, base):
        c = self.r.random()
        if c < 0.5:
            return self.pick(EDGE_INTS)
        if c < 0.8:
            return base + self.r.randint(-3, 3)
        return self.pick([-5, -2, 0, 1, 98, 99, 100, 101, 102])

    def edge_case(self, counter, direction, jstep):
        s0, n, j0 = self.warm_args(counter, direction, jstep)
        a = "ints(100, %d)" % self.r.randint(1, 9)
        b = "ints(100, %d)" % self.r.randint(1, 9)
        o = "ov"
        m = self.r.randint(1, 4)
        pre = []
        post = []
        changes = self.r.randint(1, 2)
        for _ in range(changes):
            c = self.r.random()
            if c < 0.18:
                n = self.edge_value(n)
            elif c < 0.3:
                s0 = self.edge_value(s0)
            elif c < 0.38:
                j0 = self.edge_value(j0)
            elif c < 0.45:
                ln = self.r.randint(0, 100)
                a = "ints(%d, 3)" % ln
            elif c < 0.5:
                b = "ints(%d, 5)" % self.r.randint(0, 100)
            elif c < 0.56:
                pre.append("var A = ints(100, 7);")
                a = "A"
                b = "A"
            elif c < 0.62:
                kind = self.pick(["delete A[%d];" % self.r.randint(0, 99), "A[%d] = 1.5;" % self.r.randint(0, 99),
                                  "A[%d] = \"7\";" % self.r.randint(0, 99), "A[%d] = {v: 3};" % self.r.randint(0, 99),
                                  "Object.freeze(A);", "A.foo = 1;", "A[150] = 1;", "A.length = 120;",
                                  "Object.defineProperty(A, %d, {get: function () { hook(); return 2; }});" % self.r.randint(0, 99)])
                pre.append("var A = ints(100, 4); %s" % kind)
                a = "A"
            elif c < 0.66:
                a = self.pick(["new Int32Array(ints(100, 2))", "{length: 100, 0: 1, 10: 2, 20: 3, 50: 4}",
                               "\"abcdefghijklmnopqrstuvwxyz\".split(\"\")", "new Float64Array(100)",
                               "(function () { return arguments; }).apply(null, ints(100, 3))"])
            elif c < 0.85:
                which = self.pick(["a", "b"])
                pre.append("var T = ints(100, 6);")
                if which == "a":
                    a = "T"
                else:
                    b = "T"
                pre.append("tgt = T; HK = %d; CUT = %d;" % (self.r.randint(0, 15), self.r.choice([s0, s0 + 1, s0 - 1, n, n - 1, (s0 + n) // 2, 0, j0])))
                o = self.pick(["ov", "og"])
                post.append("tgt = null; CUT = -1000000;")
            else:
                pre.append("Array.prototype[%d] = 77;" % self.r.randint(0, 120))
                pre.append("var A = ints(100, 4); delete A[%d];" % self.r.randint(0, 99))
                a = "A"
                post.append("for (var z = 0; z < 121; z++) delete Array.prototype[z];")
        return pre, "%s, %s, %d, %d, %d, %s, %d" % (a, b, s0, n, j0, o, m), post

    def counted_piece(self):
        base = self.name("k")
        lines, counter, direction, jstep = self.kernel(base)
        src = []
        drv = []
        copies = self.r.randint(2, 4)
        text = "\n".join(lines)
        for k in range(copies):
            name = "%s_%d" % (base, k)
            src.append(text.replace("function %s(" % base, "function %s(" % name, 1))
            s0, n, j0 = self.warm_args(counter, direction, jstep)
            m = self.r.randint(1, 3)
            # Half the copies warm with the hook's branch taken (tgt null: nothing changes),
            # so the code that reads o there is the code the edge input runs.
            cut = s0 + 1 if self.chance(0.5) else -1000000
            drv.append("CUT = %d; for (var w = 0; w < 30; w++) { var WA = ints(100, %d), WB = ints(100, %d); P(%s(WA, WB, %d, %d, %d, %s, %d)); } CUT = -1000000;"
                       % (cut, self.r.randint(1, 9), self.r.randint(1, 9), name, s0, n, j0, self.pick(["ov", "og"]), m))
            drv.append("P(D(WA)); P(D(WB));")
            pre, args, post = self.edge_case(counter, direction, jstep)
            drv.append("(function () {")
            drv += ["  " + x for x in pre]
            drv.append("  var EA = [%s];" % args)
            drv.append("  try { P(%s.apply(null, EA)); } catch (e) { P(\"E\" + e.constructor.name); }" % name)
            drv.append("  P(D(EA[0])); P(D(EA[1]));")
            drv += ["  " + x for x in post]
            drv.append("})();")
            # The same copy again on a warm input: the code that left must still be right.
            drv.append("P(%s(ints(100, 2), ints(100, 3), %d, %d, %d, ov, %d));" % (name, s0, n, j0, m))
        return src, drv

    def lifetime_piece(self):
        """The array's last reference goes before or during the loop: the loop reads or
        writes it through its storage only."""
        name = self.name("l")
        kind = self.r.randint(0, 3)
        if kind == 0:
            src = ["function %s(h, n) { var b = h.arr; h.arr = null; var s = 0, i = 0; do { s = (s + b[i]) | 0; } while (++i < n); return s; }" % name]
            call = "holder.arr = ints(200, R); P(%s(holder, 200));" % name
        elif kind == 1:
            src = ["function %s(h, n) { var b = h[0]; var s = 0, i = 0; do { s = (s + b[i]) | 0; h[i] = 0; } while (++i < n); return s; }" % name]
            call = "var H = ints(200, 1); H[0] = ints(200, R); P(%s(H, 200));" % name
        elif kind == 2:
            src = ["function %s(h, n) { var b = h[0]; var i = 0; do { b[i] = i; h[i] = 0; } while (++i < n); return b.length; }" % name]
            call = "var H = ints(200, 1); H[0] = ints(200, R); P(%s(H, 200));" % name
        else:
            src = ["function %s(h, n) { var b = h.arr; h.arr = null; var s = 0, i = 0; do { s = (s + b[i]) | 0; b[i] = {v: i}; } while (++i < n); return s; }" % name]
            call = "holder.arr = ints(200, R); P(%s(holder, 200));" % name
        drv = ["for (var R = 0; R < 60; R++) { %s }" % call]
        return src, drv

    def program(self):
        pieces = []
        for _ in range(self.r.randint(3, 5)):
            if self.chance(0.12):
                pieces.append(self.lifetime_piece())
            else:
                pieces.append(self.counted_piece())
        src = [PRELUDE]
        for s, _ in pieces:
            src += s
        for _, d in pieces:
            src += d
        src.append("console.log(out.length + \" h\" + __h);")
        src.append("console.log(out.slice(-40).join(\" \"));")
        return "\n".join(src) + "\n"


def run(cmd, timeout):
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timeout, check=False)
        return p.returncode, p.stdout
    except subprocess.TimeoutExpired:
        return None, b"timed out"


def check(args, seed):
    prog = Gen(seed).program()
    path = os.path.join(args.out, "c%d.js" % seed)
    with open(path, "w") as fh:
        fh.write(prog)
    expected = run([args.shell, path], args.timeout)
    bad = []
    for c in args.configs:
        got = run([args.shell] + CONFIGS[c] + [path], args.timeout)
        if got != expected:
            bad.append(c)
    if not bad:
        os.remove(path)
    return seed, bad


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("shell")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--count", type=int, default=100)
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--configs", default="opt20,eager,eager1,stress3,reconcile")
    ap.add_argument("--out", default="gen_counted_failures")
    ap.add_argument("--timeout", type=int, default=60)
    ap.add_argument("--show", action="store_true")
    args = ap.parse_args()
    if args.show:
        sys.stdout.write(Gen(args.seed).program())
        return
    args.configs = args.configs.split(",")
    os.makedirs(args.out, exist_ok=True)
    failed = 0
    with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        for seed, bad in pool.map(lambda s: check(args, s), range(args.seed, args.seed + args.count)):
            if bad:
                failed += 1
                print("FAIL seed %d: %s" % (seed, ",".join(bad)), flush=True)
    print("%d programs, %d failed" % (args.count, failed))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
