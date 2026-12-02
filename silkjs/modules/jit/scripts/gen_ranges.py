#!/usr/bin/env python3
"""Generates programs aimed at the am3 analyses (step 1 design 5.7) and compares the JIT with
the interpreter.

    python3 scripts/gen_ranges.py <silkjs-jit-shell> [--seed N] [--count N] [--jobs N]
                                  [--configs a,b] [--node] [--out DIR] [--show]

Each program has three to five pieces, each a kernel the register backend lowers and a driver
that warms it on Int operands and then hands it what it did not expect. The pieces aim at:

- ranges (ssa_range): integer expressions over masked, shifted and constant operands whose
  intervals end at or near the 32-bit edges (-2147483648, 0x7fffffff), shifts by 0, 31, 32 and
  negative counts, `>>` of negative values, `&`, `|` and `^` of signed and unsigned operands,
  products that are -0 (read through `1 / x`), sums and products in loops whose counters are
  block parameters; Int operands while the kernel warms, then edges, doubles and strings;
- crypto's am3 with its widths, masks and shifts varied (13 to 16 bits, a high shift one off
  the mask), the result array an alias of the source, an element turned negative, 0x7fffffff,
  a double, a string or an object part way;
- element read reuse (ssa_simplify.commonValues): an element read twice in one block with,
  between the reads, stores into the same array, into an alias of it or into another array,
  calls that write it, length writes, push and pop, a setter or getter on Array.prototype met
  through a hole, a getter run by a field read, valueOf run by a comparison, sloppy
  `arguments` with its parameter written, typed arrays and doubles;
- the store's old Int (x64_opt_elements.overInt): `a[i] = f(a[i])` shapes where the element
  turns into an object, a string, a double or a hole later, where an alias or a call writes
  it between the read and the store, and where the unbox fails.

A program passes when every configuration prints what the interpreter prints (the shell with
no flag) and ends with the same status; with --node, node must print it too (a program node
disagrees with on its own is reported apart). Failing programs are kept in --out.

Most functions a program optimizes go to the register backend only while their values stay
Int: once a value turns double, `| 0` becomes `toint32`, which that backend has no template
for, and the function's next compilation is the slot backend's. Kernels avoid what the
register backend never lowers (`>>>`, `%`, `.length`, double constants such as 0x80000000).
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
    "stress3": ["--jit-opt=2", "--jit-threshold=1", "--jit-opt-stress=3"],
    "reconcile": ["--jit-opt=2", "--jit-threshold=1", "--jit-reconcile-every-safepoint"],
    "mid": ["--jit-opt=5", "--jit-threshold=3"],
}

PRELUDE = r"""
var out = [];
var __h = 0;
function N(v) {
  if (typeof v !== "number") return typeof v === "string" ? "s:" + v : String(v);
  if (v === 0 && 1 / v < 0) return "-0";
  return String(v);
}
function P(v) { out.push(N(v)); __h = (__h * 31 + out[out.length - 1].length) | 0; }
var EDGES = [0, 1, -1, 2, -2, 31, 32, 33, -31, -32, 0x7fff, -0x8000, 0xffff, 0x10000, 0x7ffffffe, 0x7fffffff,
             -0x7fffffff, -2147483648, 0x40000000, -0x40000000, 46340, 46341, -46340, -46341, 65535, 65536];
"""

EDGES = ["0", "1", "-1", "2", "31", "32", "33", "-31", "-32", "0x7fff", "-0x8000", "0xffff", "0x10000",
         "0x7ffffffe", "0x7fffffff", "-0x7fffffff", "(1 << 31)", "0x40000000", "-0x40000000", "46340",
         "46341", "-46341", "65535", "65536", "255", "-256", "3", "7"]
MASKS = ["0xff", "0xffff", "0x7fff", "0x7fffffff", "0x3fffffff", "0xb504", "0xb505", "1", "31", "63", "0x1fffff",
         "-1", "-2", "-65536", "(1 << 31)"]
SHIFTS = ["0", "1", "15", "16", "30", "31", "32", "33", "-1", "-31", "63"]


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

    # ---- ranges ----

    def leaf(self, vars_):
        c = self.r.random()
        v = self.pick(vars_)
        if c < 0.2:
            return "(%s & %s)" % (v, self.pick(MASKS))
        if c < 0.35:
            return "(%s >> %s)" % (v, self.pick(SHIFTS))
        if c < 0.45:
            return "((%s & %s) << %s)" % (v, self.pick(MASKS), self.pick(SHIFTS))
        if c < 0.55:
            return "(%s | 0)" % v
        if c < 0.65:
            return "((%s & %s) | %s)" % (v, self.pick(MASKS), self.pick(["0", "1", "0x100", "0x7fff0000", "-1"]))
        if c < 0.72:
            return "((%s & %s) ^ (%s & %s))" % (v, self.pick(MASKS), self.pick(vars_), self.pick(MASKS))
        if c < 0.8:
            return self.pick(EDGES)
        if c < 0.82:
            return "(-%s | 0)" % v
        return v

    def expr(self, vars_, depth):
        if depth == 0 or self.chance(0.3):
            return self.leaf(vars_)
        op = self.pick(["+", "-", "*", "*", "+", "-", "&", "|", "^", ">>", "<<"])
        a = self.expr(vars_, depth - 1)
        b = self.expr(vars_, depth - 1)
        if op in (">>", "<<"):
            b = self.pick(SHIFTS + ["(%s & 31)" % self.pick(vars_)])
        return "(%s %s %s)" % (a, op, b)

    def ranges(self):
        f = self.name("r")
        vars_ = ["x", "y", "z"]
        body = []
        for k in range(self.r.randint(2, 5)):
            e = self.expr(vars_ + ["t%d" % j for j in range(k)], self.r.randint(1, 3))
            body.append("  var t%d = %s;" % (k, e))
        src = ["function %s(x, y, z) {" % f] + body + ["  return t%d;" % self.r.randrange(len(body)), "}"]
        # A loop whose counter is a block parameter, with products of masked counters.
        g = self.name("l")
        lo = self.pick(["0", "-5", "(1 << 31)", "2147483600", "-46341"])
        step = self.pick(["1", "7", "65536", "1 << 20"])
        m1 = self.pick(MASKS)
        m2 = self.pick(MASKS)
        src += ["function %s(n, a) {" % g,
                "  var s = 0, i = %s;" % lo,
                "  for (var j = 0; j < n; j++) {",
                "    var p = (i & %s) * (a & %s);" % (m1, m2),
                "    var q = (i >> 16) * (a >> %s);" % self.pick(["16", "15", "31", "0"]),
                "    s = (s + p + (q === 0 ? 1 : 3) + (q | 0)) | 0;",
                "    if (q === 0) s = (s + (1 / q < 0 ? 5 : 11)) | 0;",
                "    i = i + %s;" % step,
                "  }",
                "  return s + i;",
                "}"]
        d = self.name("D")
        src += ["function %s(i) {" % d,
                "  var x = i * 37 - 5000, y = i & 0xff, z = i - 200;",
                "  if (i > 200) { x = (i * 2654435761) | 0; y = (i * 40503) & 0xffff; }",
                "  if (i > 300) { x = EDGES[i % EDGES.length]; y = EDGES[(i * 7) % EDGES.length]; z = EDGES[(i * 3) % EDGES.length]; }",
                "  if (i > 380) { x = %s; }" % self.pick(["-0", "0.5", "\"7\"", "x", "-2147483648", "1e10"]),
                "  if ((i & 7) === 0 || i > 290) P(%s(x, y, z)); else %s(x, y, z);" % (f, f),
                "  if ((i & 15) === 0 || i > 390) P(%s(%d, x)); else %s(3, x);" % (g, self.r.randint(1, 40), g),
                "}"]
        drive = ["%s(I);" % d]
        return src, drive

    # ---- element reads and stores ----

    def between(self, arr, other, idx):
        """Something between two reads of arr[idx] (or a read and a store)."""
        return self.pick([
            "",
            "%s[%s] = v + 1;" % (arr, idx),
            "%s[%s] = v + 1;" % (other, idx),
            "%s[(%s + 1) %% %s.length] = 9;" % (arr, idx, arr),
            "%s[%s] = {id: v};" % (other, idx),
            "touch(%s, %s);" % (arr, idx),
            "touch(%s, %s);" % (other, idx),
            "if (v === cmpv) s = s + 1;",
            "if (v == cmpv) s = s + 1;",
            "s = s + (%s[0] | 0);" % arr,
            "box.f = v;",
            "if (i === 6) %s.length = 7;" % other,
            "s = s + %s[%s];" % (other, idx),
            "s = s + (o.g | 0);",
            "o.g = v;",
        ])

    def elements(self):
        f = self.name("e")
        g = self.name("s")
        b1 = self.between("a", "b", "i")
        b2 = self.between("a", "b", "i")
        b3 = self.between("a", "b", "i")
        src = ["function %s(a, b, n, o) {" % f,
               "  var s = 0;",
               "  for (var i = 0; i < n; i++) {",
               "    var v = a[i];",
               "    %s" % b1,
               "    var w = a[i];",
               "    %s" % b2,
               "    var u = a[i];",
               "    s = (s + (v | 0) * 3 + (w | 0) * 5 + (u | 0) * 7) | 0;",
               "  }",
               "  return s;",
               "}",
               "function %s(a, b, n, o) {" % g,
               "  var s = 0;",
               "  for (var i = 0; i < n; i++) {",
               "    var v = a[i];",
               "    %s" % b3,
               "    a[i] = %s;" % self.pick(["v + 1", "(v + i) | 0", "v * 2", "v - b[i]", "a[i] + 1"]),
               "    s = (s + (a[i] | 0)) | 0;",
               "  }",
               "  return s;",
               "}"]
        arr = self.pick(["[1, 2, 3, 4, 5, 6, 7, 8]", "[0x7fffffff, -2147483648, 0, -1, 5, 6, 7, 8]",
                         "new Array(8).fill(3)", "[1, 2, 3, 4, 5, 6, 7, 8].map(function (x) { return x * 1000; })"])
        late = self.pick([
            "a[3] = {id: 1};", "a[2] = 1.5;", "a[1] = \"str\";", "delete a[4];", "a.length = 5;",
            "b = a;", "a.push(9);", "a.pop();", "a[5] = -0;", "a[6] = 2147483648;",
            "Object.defineProperty(Array.prototype, \"4\", {get: function () { this[0] = {id: 9}; return 4; }, set: function (x) { this[1] = x; }, configurable: true}); delete a[4];",
            "b = new Int32Array(a.length);", "a = new Int32Array(a);", "a[0] = null;", "o = cnt;",
            "cmpv = {valueOf: function () { tgt[0] = {id: 3}; return 1; }};",
        ])
        d = self.name("D")
        st = self.name("S")
        src += ["var %s = null;" % st,
                "function %s(r) {" % d,
                "  if (r === 0) { var a0 = %s; %s = {a: a0, b: %s, o: {g: 1}}; }" % (arr, st, self.pick(["a0", "[9, 8, 7, 6, 5, 4, 3, 2]", "a0.slice()"])),
                "  var a = %s.a, b = %s.b, o = %s.o;" % (st, st, st),
                "  tgt = a;",
                "  if (r === 200) { %s %s.a = a; %s.b = b; %s.o = o; }" % (late, st, st, st),
                "  try { P(%s(a, b, a.length, o)); } catch (e) { P(\"E\" + (e instanceof TypeError)); }" % f,
                "  try { P(%s(a, b, a.length, o)); } catch (e) { P(\"E\" + (e instanceof TypeError)); }" % g,
                "  if (r % 50 === 0) P(a.length + \":\" + Array.prototype.join.call(a, \",\").slice(0, 60));",
                "  if (a.length > 0 && typeof a[0] === \"number\" && (a[0] > 100000 || a[0] < -100000)) a[0] = r;",
                "  if (r === 299) { P(Array.prototype.join.call(a, \",\").slice(0, 200)); delete Array.prototype[4]; cmpv = 1; }",
                "}"]
        drive = ["if (I < 300) %s(I);" % d]
        return src, drive

    def am3(self):
        """crypto's am3 with its widths, masks and aliasing varied: products of masked halves
        whose ranges sit at and past the 32-bit edges, element reads reused and stores over
        elements read as Ints."""
        f = self.name("am")
        d = self.name("D")
        st = self.name("S")
        bits = self.pick([13, 14, 15, 16])
        mask = (1 << bits) - 1
        hi_shift = self.pick([bits, bits, bits - 1, bits + 1])
        lo_mask = self.pick([mask, mask, (1 << (2 * bits)) - 1, 0x7fffffff])
        src = ["function %s(xs, i, x, ws, j, c, n) {" % f,
               "  var xl = x & %d, xh = x >> %d;" % (mask, hi_shift),
               "  while (--n >= 0) {",
               "    var l = xs[i] & %d;" % mask,
               "    var h = xs[i++] >> %d;" % hi_shift,
               "    var m = xh * l + h * xl;",
               "    l = xl * l + ((m & %d) << %d) + ws[j] + c;" % (mask, bits),
               "    c = (l >> %d) + (m >> %d) + xh * h;" % (2 * bits, bits),
               "    ws[j++] = l & %d;" % lo_mask,
               "  }",
               "  return c;",
               "}"]
        fill = self.pick(["(k * 7919) & %d" % ((1 << (2 * bits)) - 1), "k * 3 - 20", "(k * 2654435761) | 0", "k"])
        late = self.pick(["xs[3] = -1;", "xs[2] = 0x7fffffff;", "xs[1] = 1.5;", "ws = xs;", "ws[4] = {id: 1};",
                          "xs[0] = (1 << 31);", "ws[5] = \"s\";", "x = -1;", "x = 0x7fffffff;", "x = (1 << 31);", ""])
        src += ["var %s = null;" % st,
                "function %s(r) {" % d,
                "  if (r === 0) { var xs = [], ws = []; for (var k = 0; k < 24; k++) { xs.push(%s); ws.push(k & 7); } %s = {xs: xs, ws: %s, x: %d}; }"
                % (fill, st, self.pick(["ws", "ws", "xs"]), self.r.randrange(0, (1 << (2 * bits)) - 1)),
                "  var xs = %s.xs, ws = %s.ws, x = %s.x;" % (st, st, st),
                "  if (r === 150) { %s %s.xs = xs; %s.ws = ws; %s.x = x; }" % (late, st, st, st),
                "  var c = %s(xs, r & 3, x, ws, (r >> 2) & 3, r & 15, 16);" % f,
                "  if ((r & 15) === 0 || r > 290) { P(c); P(ws[3]); P(ws[7]); }",
                "  if (r === 299) P(Array.prototype.join.call(ws, \",\"));",
                "}"]
        return src, ["if (I < 300) %s(I);" % d]

    def arguments_piece(self):
        f = self.name("m")
        src = ["function %s(x, y) {" % f,
               "  var s = 0;",
               "  for (var i = 0; i < 20; i++) {",
               "    var a = arguments[0];",
               "    %s" % self.pick(["x = i;", "x = x + 1;", "y = i;", "arguments[0] = i;", ""]),
               "    var b = arguments[0];",
               "    arguments[%s] = %s;" % (self.pick(["0", "1"]), self.pick(["a + 1", "b", "i"])),
               "    var c = arguments[1];",
               "    s = (s + a * 3 + b * 5 + (c | 0)) | 0;",
               "  }",
               "  return s + \":\" + x + \":\" + y;",
               "}"]
        drive = ["if (I < 200) { if (I %% 20 === 0 || I > 190) P(%s(I, I * 2)); else %s(I, 1); }" % (f, f)]
        return src, drive

    def program(self):
        pieces = []
        for _ in range(self.r.randint(3, 5)):
            kind = self.r.random()
            if kind < 0.35:
                pieces.append(self.ranges())
            elif kind < 0.55:
                pieces.append(self.am3())
            elif kind < 0.92:
                pieces.append(self.elements())
            else:
                pieces.append(self.arguments_piece())
        src = [PRELUDE,
               "var cmpv = 1, tgt = null, box = {f: 0};",
               "var cnt = {}; Object.defineProperty(cnt, \"g\", {get: function () { if (tgt) tgt[1] = {id: 5}; return 2; }, set: function (v) { if (tgt) tgt[2] = \"s\"; }});",
               "function touch(a, i) { if (a.length > 0 && (i & 3) === 1) a[i] = (a[i] | 0) + 1000; }"]
        for s, _ in pieces:
            src += s
        src.append("for (var I = 0; I < 400; I++) {")
        for _, d in pieces:
            src += ["  " + x for x in d]
        src.append("}")
        src.append("console.log(out.join(\" \"));")
        src.append("console.log(\"h\" + __h);")
        return "\n".join(src) + "\n"


def run(cmd, timeout):
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timeout, check=False)
        return p.returncode, p.stdout
    except subprocess.TimeoutExpired:
        return None, b"timed out"


def check(args, seed):
    prog = Gen(seed).program()
    path = os.path.join(args.out, "r%d.js" % seed)
    with open(path, "w") as fh:
        fh.write(prog)
    expected = run([args.shell, path], args.timeout)
    bad = []
    for c in args.configs:
        got = run([args.shell] + CONFIGS[c] + [path], args.timeout)
        if got != expected:
            bad.append(c)
    note = ""
    if args.node and not bad:
        got = run([args.node, path], args.timeout)
        if got[1] != expected[1]:
            note = "node"
    if not bad and not note:
        os.remove(path)
    return seed, bad, note


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("shell")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--count", type=int, default=100)
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--configs", default="opt20,eager,stress3,reconcile")
    ap.add_argument("--node", action="store_true")
    ap.add_argument("--out", default="gen_ranges_failures")
    ap.add_argument("--timeout", type=int, default=60)
    ap.add_argument("--show", action="store_true")
    args = ap.parse_args()
    if args.show:
        sys.stdout.write(Gen(args.seed).program())
        return
    args.configs = args.configs.split(",")
    args.node = "node" if args.node else None
    os.makedirs(args.out, exist_ok=True)
    failed = 0
    nodeonly = 0
    with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        for seed, bad, note in pool.map(lambda s: check(args, s), range(args.seed, args.seed + args.count)):
            if bad:
                failed += 1
                print("FAIL seed %d: %s" % (seed, ",".join(bad)), flush=True)
            elif note:
                nodeonly += 1
                print("NODE seed %d: node differs from the interpreter" % seed, flush=True)
    print("%d programs, %d failed, %d differ from node only" % (args.count, failed, nodeonly))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
