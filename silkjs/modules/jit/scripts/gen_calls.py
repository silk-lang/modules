#!/usr/bin/env python3
"""Generates call-heavy programs for the register backend and compares the JIT with the interpreter.

    python3 scripts/gen_calls.py <silkjs-jit-shell> [--seed N] [--count N] [--jobs N]
                                 [--configs a,b] [--out DIR] [--show]

Each program has three to five pieces, each a kernel kept to the ops the register backend
lowers (increment 5b: integer and double arithmetic, field and element reads and stores,
`===`, calls, `new`) with a driver that warms it on stable objects and then hands it what it
did not expect. The pieces put values of every representation (Int, bool, double, object,
nullable object, string, BigInt, a value of unknown tag) live across calls with more of them
than registers; calls in small functions the optimizer inlines, in loops; callees that
overwrite the fields and globals the caller holds (with their last count), replace the
caller's callee, make cycles and garbage; throws through calls caught at various depths;
`new` of plain functions, classes, derived classes and functions that return an object, with
arguments of every kind; getters and setters met by a field site that ran plain before (the
steps); `return f(x)`; recursion; WeakRef and FinalizationRegistry targets held across calls;
call results whose kind changes, so a guard right after the call exits.

A program passes when every configuration prints what the interpreter prints (the shell with
no flag) and ends with the same status. Failing programs are kept in --out.
"""
import argparse
import concurrent.futures
import os
import random
import re
import subprocess
import sys

CONFIGS = {
    "opt20": ["--jit-opt=20", "--jit-threshold=20"],
    "eager": ["--jit-opt=2", "--jit-threshold=1"],
    "stress1": ["--jit-opt=2", "--jit-threshold=1", "--jit-opt-stress=1"],
    "stress3": ["--jit-opt=2", "--jit-threshold=1", "--jit-opt-stress=3"],
    "reconcile": ["--jit-opt=2", "--jit-threshold=1", "--jit-reconcile-every-safepoint"],
    "mid": ["--jit-opt=5", "--jit-threshold=3"],
}

PRELUDE = r"""
var out = [];
var __h = 0;
function H(v) {
  var t = typeof v;
  if (t === "number") return (v * 1000) | 0;
  if (t === "string") { var h = v.length; for (var i = 0; i < v.length && i < 12; i++) h = (h * 7 + v.charCodeAt(i)) | 0; return h; }
  if (t === "bigint") return Number(BigInt.asIntN(30, v));
  if (t === "boolean") return v ? 3 : 5;
  if (v === null) return 7;
  if (v === undefined) return 11;
  if (t === "object") return v.id === undefined ? 13 : H(v.id);
  if (t === "function") return 17;
  return 19;
}
function S(v) { __h = (__h * 31 + H(v)) | 0; return H(v) & 1023; }
function E(e) { return (e && e.message !== undefined) ? "E:" + e.message : "T:" + String(e); }
function junk(n) { var a = []; for (var i = 0; i < n; i++) { var x = { p: null, id: i }; var y = { p: x, id: i }; x.p = y; a.push(x); if (a.length > 40) a = []; } return a.length; }
"""


class Gen:
    def __init__(self, seed):
        self.r = random.Random(seed)
        self.n = 0

    def pick(self, xs):
        return self.r.choice(xs)

    def chance(self, p):
        return self.r.random() < p

    def fresh_string(self, i):
        return self.pick(['"s" + %s + "_" + (%s * 7)' % (i, i), '("t" + %s).repeat(2)' % i, 'String(%s) + "x"' % i,
                          '["a", %s, "b"].join("")' % i])

    def fresh_big(self, i):
        return self.pick(['BigInt(%s) * 123456789012345678901n' % i, '2n ** 70n + BigInt(%s)' % i, 'BigInt(%s) - 99999999999999999999n' % i])

    def any_value(self, i):
        # a value of a kind that changes with i
        return self.pick([
            '[%s, %s + 0.5, "v" + %s, null, {id: %s}, true, BigInt(%s) * 3n][%s & 7 === 7 ? 0 : %s %% 7]' % (i, i, i, i, i, i, i),
            '(%s & 1) === 0 ? %s : "w" + %s' % (i, i, i),
            '{id: "a" + %s}' % i,
            '%s * 1.5' % i,
        ])

    # ---- the object every kernel reads ----
    def maker(self, n):
        """mk_n(i): an object with fields of every kind, each heap one owned by the field only."""
        s = self.fresh_string('i')
        b = self.fresh_big('i')
        lines = [
            'function mk%d(i) {' % n,
            '  var o = { id: i, a: i + 1, d: i * 0.25, c: { id: i + 100 }, nx: (i & 1) === 0 ? null : { id: i + 200 },',
            '    s: %s, b: %s, v: %s, f: (i & 2) === 0 };' % (s, b, self.any_value('i')),
            '  return o;',
            '}',
            # an object the kernel does not expect: each field another kind or missing
            'function odd%d(i) {' % n,
            '  var o = mk%d(i);' % n,
            '  var k = i %% %d;' % 12,
            '  if (k === 0) o.c = null;',
            '  else if (k === 1) o.nx = undefined;',
            '  else if (k === 2) o.s = i;',
            '  else if (k === 3) o.b = 1.5;',
            '  else if (k === 4) o.a = "a" + i;',
            '  else if (k === 5) o.d = { id: 1 };',
            '  else if (k === 6) { o = { z: 1, id: i, a: i, d: 0.5, c: { id: 9 }, nx: null, s: "q", b: 2n, v: 1, f: true }; }',
            '  else if (k === 7) o.a = 2147483647;',
            '  else if (k === 8) o.f = 1;',
            '  else if (k === 9) o.c = { id: "str" + i };',
            '  else if (k === 10) o.nx = { id: 1.5 };',
            '  else o.v = Symbol.iterator;',
            '  return o;',
            '}',
        ]
        return lines

    def mutation(self, n, obj, i):
        """Statements a callee runs that overwrite what the caller holds."""
        opts = [
            '%s.s = %s;' % (obj, self.fresh_string(i)),
            '%s.b = %s;' % (obj, self.fresh_big(i)),
            '%s.c = { id: %s + 1000 };' % (obj, i),
            '%s.nx = null;' % obj,
            '%s.v = %s;' % (obj, self.any_value(i)),
            'G%d = { id: %s + 5 };' % (n, i),
            'GS%d = %s;' % (n, self.fresh_string(i)),
            'junk(%d);' % self.pick([20, 60, 200]),
            '%s.c = null; %s.c = { id: 3 };' % (obj, obj),
            'delete %s.v;' % obj,
            'arr%d[0] = %s; arr%d[1] = null;' % (n, self.fresh_string(i), n),
        ]
        k = self.r.randint(1, 3)
        return ' '.join(self.pick(opts) for _ in range(k))

    def callee(self, n, name, nargs):
        """A non-trivial callee: mutates, maybe throws, answers a value of a chosen kind."""
        params = ['p%d' % k for k in range(nargs)]
        ret = self.pick(['p0', 'i + 1', 'i * 0.5', '{ id: i }', '"r" + i', 'BigInt(i) * 7n', 'o.c', 'o.s', 'null',
                         '(i & 1) === 0 ? i : "x" + i', 'o'])
        throw = ''
        if self.chance(0.3):
            thing = self.pick(['new Error("e" + i)', '"thrown" + i', '{ id: i }', 'BigInt(i)', 'new TypeError("t")'])
            throw = '  if (i %% %d === %d) throw %s;' % (self.pick([7, 13, 50, 97]), self.r.randint(0, 6), thing)
        body = [
            'function %s(o, i%s) {' % (name, ''.join(', ' + p for p in params)),
            '  if (i >= TURN%d) { %s }' % (n, self.mutation(n, 'o', 'i')),
            throw,
            '  return %s;' % (ret if nargs or 'p0' not in ret else 'i'),
            '}',
        ]
        return body

    # ---- pieces ----
    def piece_across(self, n):
        """Values of every representation live across calls, more than the registers."""
        L = self.maker(n)
        nargs = self.r.randint(0, 4)
        L += self.callee(n, 'cal%d' % n, nargs)
        L += self.callee(n, 'cbl%d' % n, self.r.randint(0, 2))
        kinds = []
        decl = []
        ints = self.r.randint(2, 12)
        for k in range(ints):
            decl.append('i%d = (i * %d + %d) | 0' % (k, k + 2, k))
            kinds.append(('int', 'i%d' % k))
        decl.append('bo = o.f === true')
        kinds.append(('bool', 'bo'))
        decl.append('dd = o.d * 1.5 + 0.25')
        kinds.append(('dbl', 'dd'))
        decl.append('ob = o.c')
        kinds.append(('obj', 'ob'))
        decl.append('nu = o.nx')
        kinds.append(('opt', 'nu'))
        decl.append('st = o.s')
        kinds.append(('str', 'st'))
        decl.append('bi = o.b')
        kinds.append(('big', 'bi'))
        decl.append('an = o.v')
        kinds.append(('any', 'an'))
        decl.append('gl = G%d' % n)
        kinds.append(('obj', 'gl'))
        decl.append('gs = GS%d' % n)
        kinds.append(('str', 'gs'))
        decl.append('ae = arr%d[0]' % n)
        kinds.append(('any', 'ae'))
        self.r.shuffle(decl)
        args = ', '.join(self.pick([v for _, v in kinds]) for _ in range(nargs))
        callexpr = 'cal%d(o, i%s)' % (n, (', ' + args) if args else '')
        body = []
        body.append('function K%d(o, i) {' % n)
        body.append('  var ' + ', '.join(decl) + ';')
        shape = self.pick(['one', 'two', 'loop', 'cond'])
        if shape == 'one':
            body.append('  var r = %s;' % callexpr)
        elif shape == 'two':
            body.append('  var r = %s;' % callexpr)
            body.append('  var r2 = cbl%d(o, i%s);' % (n, ''.join(', ' + self.pick([v for _, v in kinds]) for _ in range(2))))
            body.append('  i0 = i0 + S(r2);')
        elif shape == 'loop':
            body.append('  var r = 0;')
            body.append('  for (var j = 0; j < %d; j++) { r = %s; i0 = (i0 + j) | 0; }' % (self.r.randint(1, 5), callexpr))
        else:
            body.append('  var r = 0;')
            body.append('  if (bo === true) { r = %s; } else { r = cbl%d(o, i); }' % (callexpr, n))
        use = ['S(r)']
        for kind, v in kinds:
            if kind == 'int':
                use.append(v)
            elif kind == 'bool':
                use.append('(%s === true ? 1 : 2)' % v)
            elif kind == 'dbl':
                use.append('(%s * 2)' % v)
            elif kind == 'obj':
                use.append('S(%s.id)' % v)
            elif kind == 'opt':
                use.append('(%s === null ? 3 : S(%s.id))' % (v, v))
            else:
                use.append('S(%s)' % v)
        self.r.shuffle(use)
        body.append('  return ' + ' + '.join(use) + ';')
        body.append('}')
        L += body
        L += self.driver(n, 'K%d(o, i)' % n)
        return L

    def piece_inlined(self, n):
        """Calls inside methods the optimizer inlines (prototype hits), in loops, with throws."""
        L = self.maker(n)
        L += self.callee(n, 'leaf%d' % n, 1)
        ret = self.pick(['r + t', 'r', 't + q.id', 'S(r) + t'])
        L += [
            'function Q%d(t) { this.t = t; }' % n,
            'Q%d.prototype.mid = function (o, x) { var t = o.a, q = o.c; var r = leaf%d(o, x, t); return %s; };' % (n, n, ret),
            'Q%d.prototype.mid2 = function (o, x) { var s = o.s; var v = this.mid(o, x); return S(s) + S(v); };' % n,
            'Q%d.prototype.loopy = function (o, x) { var s = 0, b = o.b; for (var k = 0; k < %d; k++) { s = s + S(leaf%d(o, x + k, b)); } return s + this.t; };' % (n, self.r.randint(1, 4), n),
            'var QQ%d = new Q%d(1);' % (n, n),
        ]
        inner = self.pick(['qq.mid(o, i + j)', 'qq.mid2(o, i + j)', 'qq.loopy(o, i + j)'])
        catch = self.chance(0.5)
        L.append('function K%d(o, i) {' % n)
        L.append('  var s = 0, keep = o.s, kb = o.b, kc = o.c, qq = QQ%d;' % n)
        if catch:
            L.append('  for (var j = 0; j < %d; j++) { try { s = s + S(%s); } catch (e) { s = s + S(E(e)); } }' % (self.r.randint(1, 4), inner))
        else:
            L.append('  for (var j = 0; j < %d; j++) { s = s + S(%s); }' % (self.r.randint(1, 4), inner))
        L.append('  return s + S(keep) + S(kb) + S(kc.id);')
        L.append('}')
        L += self.driver(n, 'K%d(o, i)' % n)
        if self.chance(0.3):
            L.append('Q%d.prototype.mid = function (o, x) { return "replaced" + x; };' % n)
            L.append('for (var i = 0; i < 20; i++) { var o = mk%d(i); try { out.push(K%d(o, i)); } catch (e) { out.push(E(e)); } }' % (n, n))
        return L

    def piece_new(self, n):
        """`new` of every kind with arguments of every kind."""
        L = self.maker(n)
        ctor = self.pick(['plain', 'class', 'derived', 'returns', 'throws'])
        if ctor == 'plain':
            L.append('function C%d(a, b, c, d) { this.a = a; this.b = b; this.c = c; this.d = d; this.id = 1; }' % n)
        elif ctor == 'class':
            L.append('class C%d { constructor(a, b, c, d) { this.a = a; this.b = b; this.c = c; this.d = d; this.id = 2; } }' % n)
        elif ctor == 'derived':
            L.append('class B%d { constructor(a) { this.a = a; this.id = 3; } }' % n)
            L.append('class C%d extends B%d { constructor(a, b, c, d) { super(a); this.b = b; this.c = c; this.d = d; } }' % (n, n))
        elif ctor == 'returns':
            L.append('function C%d(a, b, c, d) { this.x = 1; if ((d & 1) === 1) return { a: a, b: b, c: c, d: d, id: 4 }; this.a = a; this.b = b; this.c = c; this.d = d; this.id = 5; }' % n)
        else:
            L.append('function C%d(a, b, c, d) { if (d === 33 || d === 250) throw new Error("ctor" + d); this.a = a; this.b = b; this.c = c; this.d = d; this.id = 6; }' % n)
        L += self.callee(n, 'cal%d' % n, 0)
        argkinds = ['o.s', 'o.b', 'o.c', 'o.nx', 'o.v', 'i', 'i * 0.5', 'o.f === true', '"n" + i', 'BigInt(i)', '{ id: i }', 'st', 'ob', 'null', 'undefined']
        a = ', '.join(self.pick(argkinds) for _ in range(3))
        L += [
            'function K%d(o, i) {' % n,
            '  var st = o.s, ob = o.c, bi = o.b, an = o.v, q = i + 3;',
            '  var x = new C%d(%s, i);' % (n, a),
            '  var r = cal%d(o, i);' % n,
            '  var y = new C%d(st, x, %s, q);' % (n, self.pick(argkinds)),
            '  return S(x.a) + S(x.b) + S(x.c) + S(y.a) + S(y.b.id) + S(st) + S(ob.id) + S(bi) + S(an) + S(r) + q + x.id;',
            '}',
        ]
        L += self.driver(n, 'K%d(o, i)' % n)
        return L

    def piece_accessor(self, n):
        """A field site warmed on data properties, then getters and setters that step."""
        L = self.maker(n)
        act = self.mutation(n, 'this', 'this.id')
        thr = self.pick(['', 'if (this.id === 260) throw new Error("get");', 'if (this.id === 270) throw "set";'])
        L += [
            'var acc%d = 0;' % n,
            'var P%d = { get g() { acc%d++; %s %s return this.id + 0.5; }, set g(v) { acc%d++; %s this.h = v; } };' % (n, n, act, thr, n, thr),
            'function plain%d(i) { var o = mk%d(i); o.g = i; o.h = 0; return o; }' % (n, n),
            'function withAcc%d(i) { var o = Object.create(P%d); o.id = i; o.a = i; o.d = 0.5; o.c = { id: 1 }; o.nx = null; o.s = "p" + i; o.b = 1n; o.v = i; o.f = true; o.h = 0; return o; }' % (n, n),
            'function big%d(i) { var o = plain%d(i); o.e1 = 1; o.e2 = 2; o.e3 = 3; o.e4 = 4; o.e5 = 5; o.e6 = 6; o.e7 = 7; return o; }' % (n, n),
            'function K%d(o, i) {' % n,
            '  var st = o.s, ob = o.c, a = o.a;',
            '  var x = o.g;',
            '  o.g = i + 1;',
            '  o.z%d = i;' % self.r.randint(0, 3),
            '  var y = o.g;',
            '  return S(x) + S(y) + S(st) + S(ob.id) + a + S(o.h);',
            '}',
            'var TURN%d = 200;' % n,
            'var G%d = { id: 1 }, GS%d = "gs" + 1, arr%d = ["e", 1];' % (n, n, n),
            'for (var i = 0; i < 300; i++) { try { out.push(K%d(plain%d(i), i)); } catch (e) { out.push(E(e)); } }' % (n, n),
            'for (var i = 250; i < 320; i++) { var o = (i %% 3) === 0 ? withAcc%d(i) : ((i %% 3) === 1 ? big%d(i) : plain%d(i)); try { out.push(K%d(o, i)); } catch (e) { out.push(E(e)); } }' % (n, n, n, n),
            'out.push(acc%d);' % n,
        ]
        return L

    def piece_return(self, n):
        """`return f(x)` of every kind of answer, dropped, kept, stored, passed on."""
        L = self.maker(n)
        ans = self.pick(['{ id: x.a }', '"f" + x.a', 'x.c', 'x.s', 'BigInt(x.a) * 3n', 'x.a', 'x.d', 'x.v', 'x', 'new Box%d(x.s)' % n, 'null'])
        L += [
            'function Box%d(v) { this.id = 7; this.v = v; }' % n,
            'function f%d(x) { if (x.a >= TURN%d) { x.s = "m" + x.a; x.c = { id: -1 }; } return %s; }' % (n, n, ans),
            'function R%d(x) { return f%d(x); }' % (n, n),
            'function R2%d(x) { var t = x.c; return f%d(x); }' % (n, n),
            'function R3%d(x) { return new Box%d(f%d(x)); }' % (n, n, n),
            'function R4%d(x, k) { if (k === 0) return f%d(x); return R4%d(x, k - 1); }' % (n, n, n),
            'var keep%d = { v: null };' % n,
            'function K%d(o, i) {' % n,
            '  var st = o.s;',
            '  var a = R%d(o);' % n,
            '  R%d(o);' % n,
            '  keep%d.v = R2%d(o);' % (n, n),
            '  var b = R3%d(o);' % n,
            '  var c = R4%d(o, 3);' % n,
            '  return S(a) + S(keep%d.v) + S(b.v) + S(c) + S(st);' % n,
            '}',
        ]
        L += self.driver(n, 'K%d(o, i)' % n)
        return L

    def piece_throws(self, n):
        """Throws through calls, caught at various depths."""
        L = self.maker(n)
        thing = self.pick(['new Error("e" + i)', '"thrown" + i', '{ id: i }', 'BigInt(i)', 'o.s', 'o.c'])
        at = self.r.randint(1, 4)
        L += [
            'function t3%d(o, i) { var s = o.s; if ((i & %d) === %d) throw %s; return o.a + S(s); }' % (n, self.pick([3, 7, 15]), self.r.randint(0, 3), thing),
            'function t2%d(o, i) { var s = o.s, c = o.c; var r = %s; return r + S(s) + S(c.id); }' % (n, 't3%d(o, i)' % n if at != 2 else 'tc3%d(o, i)' % n),
            'function tc3%d(o, i) { var c = o.c; try { return t3%d(o, i); } catch (e) { return -S(E(e)) - S(c.id); } }' % (n, n),
            'function t1%d(o, i) { var v = o.c, b = o.b; %s }' % (n,
                'try { return t2%d(o, i) + S(v.id); } catch (e) { return S(E(e)) + S(b) + S(v.id); }' % n if at == 1 else 'return t2%d(o, i) + S(v.id) + S(b);' % n),
            'function K%d(o, i) { var st = o.s, dd = o.d * 2, ii = i + 1; var r = t1%d(o, i); return r + S(st) + dd + ii; }' % (n, n),
        ]
        L += self.driver(n, 'K%d(o, i)' % n)
        return L

    def piece_recur(self, n):
        """Recursion with values of every kind held at every level."""
        L = self.maker(n)
        L += [
            'function chain%d(i, k) { var o = mk%d(i); var p = o; for (var j = 0; j < k; j++) { p.c = mk%d(i + j); p = p.c; } return o; }' % (n, n, n),
            'function rec%d(n, o, s, d) {' % n,
            '  if (n === 0) return S(s) + d;',
            '  var a = n * 3, b = o.c, st = o.s, bi = o.b, nx = o.nx;',
            '  var r = rec%d(n - 1, b, st, d * 1.5);' % n,
            '  if (n === 2 && o.a === 77) throw new Error("deep" + n);',
            '  return r + a + S(b.id) + S(st) + S(bi) + (nx === null ? 1 : S(nx.id));',
            '}',
            'function deep%d(n) { if (n === 0) return 0; return deep%d(n - 1) + 1; }' % (n, n),
            'function K%d(o, i) { var c = chain%d(i, 6); var r = rec%d(5, c, o.s, 0.5); return r + S(c.s); }' % (n, n, n),
        ]
        L += self.driver(n, 'K%d(o, i)' % n)
        L.append('try { deep%d(1e6); out.push("no overflow"); } catch (e) { out.push(e instanceof RangeError); }' % n)
        return L

    def piece_weak(self, n):
        """WeakRef and FinalizationRegistry targets held across calls."""
        L = self.maker(n)
        L += [
            'var reg%d = new FinalizationRegistry(function (h) { });' % n,
            'function K%d(o, i) {' % n,
            '  var t = { id: i, s: o.s };',
            '  var w = new WeakRef(t);',
            '  reg%d.register(t, "h" + i);' % n,
            '  var w2 = new WeakRef(o.c);',
            '  var keep = o.c;',
            '  o.c = null;',
            '  junk(%d);' % self.pick([30, 100]),
            '  var a = w.deref();',
            '  var b = w2.deref();',
            '  junk(10);',
            '  return (a === t ? 1 : 0) + (b === keep ? 2 : 0) + S(t.s) + S(keep.id);',
            '}',
        ]
        L += self.driver(n, 'K%d(o, i)' % n)
        return L

    def piece_deopt(self, n):
        """A callee whose answer changes kind, with many values live after it."""
        L = self.maker(n)
        L += [
            'var MODE%d = 0;' % n,
            'function g%d(o, i) { if (MODE%d === 0) return i; if (MODE%d === 1) return i + 0.5; if (MODE%d === 2) return "g" + i; if (MODE%d === 3) return { id: i, valueOf: function () { return 3; } }; return null; }' % (n, n, n, n, n),
            'function h%d() { return 1; }' % n,
            'function K%d(o, i) {' % n,
            '  var a = i + 1, b = i + 2, c = i * 0.5, ob = o.c, nx = o.nx, st = o.s, bi = o.b, bo = o.f === true, e = i + 3, f = i + 4, g = i + 5;',
            '  var r = g%d(o, i);' % n,
            '  var t = r + 1;',
            '  var u = h%d() + a;' % n,
            '  return S(t) + a + b + c + S(ob.id) + (nx === null ? 1 : S(nx.id)) + S(st) + S(bi) + (bo === true ? 7 : 8) + e + f + g + u;',
            '}',
            'var TURN%d = 1000;' % n,
            'var G%d = { id: 1 }, GS%d = "gs" + 1, arr%d = ["e", 1];' % (n, n, n),
            'for (var i = 0; i < 300; i++) { try { out.push(K%d(mk%d(i), i)); } catch (e) { out.push(E(e)); } }' % (n, n),
            'for (var m = 1; m < 5; m++) { MODE%d = m; for (var i = 0; i < 30; i++) { try { out.push(K%d(mk%d(i), i)); } catch (e) { out.push(E(e)); } } }' % (n, n, n),
            'h%d = function () { return "h"; };' % n,
            'MODE%d = 0; for (var i = 0; i < 30; i++) { try { out.push(K%d(mk%d(i), i)); } catch (e) { out.push(E(e)); } }' % (n, n, n),
        ]
        return L

    def piece_generic(self, n):
        """Generic instructions the interpreter steps on the frame (`in`, `delete`, destructuring),
        whose traps and iterators drop what the caller holds."""
        L = self.maker(n)
        act = self.mutation(n, 'HOLD%d' % n, 'HOLD%d.id' % n)
        L += [
            'var HOLD%d = { id: 0 };' % n,
            'var PX%d = new Proxy({}, { has: function (t, k) { %s return k === "a"; }, deleteProperty: function (t, k) { %s return true; } });' % (n, act, act),
            'var IT%d = { [Symbol.iterator]: function () { var k = 0; return { next: function () { k++; %s return { value: k === 1 ? HOLD%d.s : k, done: k > 3 }; } }; } };' % (n, act, n),
            'function K%d(o, i) {' % n,
            '  var st = o.s, bi = o.b, ob = o.c, an = o.v, m = i + 1, d = i * 0.5;',
        ]
        what = self.pick(['in', 'delete', 'spread', 'all'])
        if what in ('in', 'all'):
            L.append('  var a = ("a" in %s) === true ? 1 : 0;' % self.pick(['PX%d' % n, 'o']))
        else:
            L.append('  var a = 0;')
        if what in ('delete', 'all'):
            L.append('  var b = (delete %s.zz) === true ? 1 : 0;' % self.pick(['PX%d' % n, 'o']))
        else:
            L.append('  var b = 0;')
        if what in ('spread', 'all'):
            L.append('  var [p, q] = IT%d;' % n)
        else:
            L.append('  var p = 1, q = 2;')
        L += [
            '  return a + b + S(p) + S(q) + S(st) + S(bi) + S(ob.id) + S(an) + m + d;',
            '}',
        ]
        L += self.driver(n, '(HOLD%d = o, K%d(o, i))' % (n, n))
        return L

    def piece_loop(self, n):
        """Loop-carried values of every kind (block parameters) across calls in the loop, with
        doubles past the XMM registers."""
        L = self.maker(n)
        L += self.callee(n, 'cal%d' % n, 2)
        L += [
            'function nextS%d(s, j) { return j === 2 ? s + "!" : s; }' % n,
            'function nextO%d(o, j) { return (j & 1) === 0 ? o : { id: j }; }' % n,
            'function K%d(o, i) {' % n,
            '  var st = o.s, ob = o.c, nu = o.nx, an = o.v, bi = o.b, k = 0;',
            '  var ' + ', '.join('d%d = i * %s' % (k, 0.5 + k) for k in range(self.r.randint(4, 18))) + ';',
            '  for (var j = 0; j < %d; j++) {' % self.r.randint(2, 6),
            '    var r = cal%d(o, i + j, %s, %s);' % (n, self.pick(['st', 'ob', 'an', 'bi', 'nu', 'd0', 'k']), self.pick(['st', 'ob', 'an', 'j', 'd1'])),
            '    st = nextS%d(st, j);' % n,
            '    ob = nextO%d(ob, j);' % n,
            '    nu = (j & 1) === 0 ? null : ob;',
            '    an = (j & 2) === 0 ? r : an;',
            '    k = k + j;',
            '    d0 = d0 * 1.25 + d1;',
            '  }',
            '  return S(st) + S(ob.id) + (nu === null ? 1 : S(nu.id)) + S(an) + S(bi) + k + ' + ' + '.join('d%d' % k for k in range(2)) + ';',
            '}',
        ]
        L += self.driver(n, 'K%d(o, i)' % n)
        return L

    def piece_args(self, n):
        """Many arguments of every kind; callees that take fewer, more, `arguments`, rest;
        method calls, natives, bound and replaced functions, things that are no function."""
        L = self.maker(n)
        nargs = self.r.randint(3, 12)
        kinds = ['o.s', 'o.b', 'o.c', 'o.nx', 'o.v', 'i', 'i * 0.5', 'o.f === true', 'st', 'ob', 'd', 'null', 'undefined', 'o', 'bi']
        callee = self.pick(['fewer', 'more', 'arguments', 'rest', 'method', 'bound', 'native', 'nofn'])
        if callee == 'fewer':
            L.append('function f%d(a, b) { return S(a) + S(b); }' % n)
        elif callee == 'more':
            L.append('function f%d(%s) { return S(z0) + S(z%d); }' % (n, ', '.join('z%d' % k for k in range(nargs + 3)), nargs + 2))
        elif callee == 'arguments':
            L.append('function f%d() { var s = 0; for (var k = 0; k < arguments.length; k++) s = s + S(arguments[k]); return s; }' % n)
        elif callee == 'rest':
            L.append('function f%d(a, ...r) { return S(a) + r.length + S(r[r.length - 1]); }' % n)
        elif callee == 'method':
            L.append('var M%d = { k: 3, f: function (a, b, c) { this.k = this.k + 1; return S(a) + S(c) + this.k; } };' % n)
        elif callee == 'bound':
            L.append('function g%d(x, a, b) { return S(x) + S(a) + S(b) + S(this.id); }' % n)
            L.append('var f%d = g%d.bind({ id: 7 }, "bound");' % (n, n))
        elif callee == 'native':
            L.append('var f%d = Math.max;' % n)
        else:
            L.append('var f%d = function (a) { return S(a); };' % n)
        args = ', '.join(self.pick(kinds) for _ in range(nargs))
        target = 'M%d.f' % n if callee == 'method' else 'f%d' % n
        L += [
            'function K%d(o, i) {' % n,
            '  var st = o.s, ob = o.c, d = o.d * 3, bi = o.b, an = o.v;',
            '  var r = %s(%s);' % (target, args),
            '  return S(r) + S(st) + S(ob.id) + d + S(bi) + S(an);',
            '}',
        ]
        L += self.driver(n, 'K%d(o, i)' % n)
        if callee == 'nofn':
            L.append('f%d = 5; for (var i = 0; i < 20; i++) { var o = mk%d(i); try { out.push(K%d(o, i)); } catch (e) { out.push(E(e)); } }' % (n, n, n))
        if callee == 'method':
            L.append('M%d.f = { notAFunction: 1 }; for (var i = 0; i < 20; i++) { var o = mk%d(i); try { out.push(K%d(o, i)); } catch (e) { out.push(E(e)); } }' % (n, n, n))
        return L

    def piece_invalidate(self, n):
        """Callees that invalidate the caller's code while it waits in the call: a prototype
        method its known read goes through, a global it took for a constant, a shape."""
        L = self.maker(n)
        what = self.pick(['proto', 'global', 'shape', 'callee'])
        L += [
            'function A%d(x) { this.x = x; }' % n,
            'A%d.prototype.m = function () { return this.x + 1; };' % n,
            'var CONST%d = 5;' % n,
            'var objs%d = [new A%d(1), new A%d(2)];' % (n, n, n),
            'function inner%d(i) { return i + 2; }' % n,
            'function cal%d(o, i) {' % n,
            '  if (i === TURN%d) {' % n,
        ]
        if what == 'proto':
            L.append('    A%d.prototype.m = function () { return "m" + this.x; };' % n)
        elif what == 'global':
            L.append('    CONST%d = "c" + i;' % n)
        elif what == 'shape':
            L.append('    delete objs%d[0].x; objs%d[0].y = 1; objs%d[0].x = 3.5;' % (n, n, n))
        else:
            L.append('    inner%d = function (i) { return "i" + i; };' % n)
        L += [
            '  }',
            '  %s' % self.mutation(n, 'o', 'i'),
            '  return i;',
            '}',
            'function K%d(o, i) {' % n,
            '  var a = objs%d[i & 1], st = o.s, bi = o.b, ob = o.c, m = i * 2, d = i * 0.75;' % n,
            '  var x = a.m() + CONST%d + inner%d(i);' % (n, n),
            '  var r = cal%d(o, i);' % n,
            '  var y = a.m() + CONST%d + inner%d(i) + a.x;' % (n, n),
            '  return S(x) + S(y) + S(st) + S(bi) + S(ob.id) + m + d + r;',
            '}',
        ]
        L += self.driver(n, 'K%d(o, i)' % n)
        return L

    def piece_reenter(self, n):
        """Re-entry and the frame chain: callees that call the kernel again, read a stack trace
        through inlined bodies, overflow the stack inside an inlined body's call; method calls
        on primitives the kernel holds, and a method read through a getter."""
        L = self.maker(n)
        L += [
            'function trace%d(d) { var s = new Error("t").stack; var k = 0, c = 0; while ((k = s.indexOf("trace", k) + 1) > 0) c++; return c + d; }' % n,
            'function down%d(o, d) { if (d === 0) return trace%d(0); return K%d(o, d - 1); }' % (n, n, n),
            'function R%d() {}' % n,
            'R%d.prototype.small = function (o, d) { var t = o.a; return down%d(o, d) + t; };' % (n, n),
            'var RR%d = new R%d();' % (n, n),
            'function deep%d(n) { return n === 0 ? 0 : deep%d(n - 1) + 1; }' % (n, n),
            'function over%d(o) { var t = o.c; return deep%d(%s) + t.id; }' % (n, n, self.pick(['1e6', '50'])),
            'var GM%d = { get m() { GM%d.hits++; return function (x) { return x + this.hits; }; }, hits: 0 };' % (n, n),
            'function K%d(o, d) {' % n,
            '  var st = o.s, bi = o.b, ob = o.c, an = o.v, m = d * 3, dd = o.d * 0.5;',
            '  var r = 0;',
            '  if (d > 0) r = RR%d.small(o, d - 1);' % n,
            '  var p = %s;' % self.pick(['st.charCodeAt(0)', 'dd.toFixed(1)', 'bi.toString().length', 'GM%d.m(d)' % n, 'ob.id']),
            '  var q = 0;',
            '  if (d === 3) { try { q = over%d(o); } catch (e) { q = -1; } }' % n,
            '  return S(r) + S(p) + q + S(st) + S(bi) + S(ob.id) + S(an) + m + dd;',
            '}',
        ]
        L += self.driver(n, 'K%d(o, i & 7)' % n)
        return L

    def driver(self, n, call):
        turn = self.pick([150, 280, 1000])
        L = [
            'var TURN%d = %d;' % (n, turn),
            'var G%d = { id: 1 }, GS%d = "gs" + 1, arr%d = ["e", 1];' % (n, n, n),
            'for (var i = 0; i < 300; i++) { var o = mk%d(i); try { out.push(%s); } catch (e) { out.push(E(e)); } }' % (n, call),
            'for (var i = 0; i < 60; i++) { var o = odd%d(i); try { out.push(%s); } catch (e) { out.push(E(e)); } }' % (n, call),
            'for (var i = 300; i < 340; i++) { var o = mk%d(i); try { out.push(%s); } catch (e) { out.push(E(e)); } }' % (n, call),
        ]
        if self.chance(0.3):
            # the callee itself is replaced
            L.append('cal%d = function (o, i) { o.s = "new" + i; return { id: "replaced" }; };' % n
                     if 'cal%d' % n in call or True else '')
            L.append('for (var i = 0; i < 30; i++) { var o = mk%d(i); try { out.push(%s); } catch (e) { out.push(E(e)); } }' % (n, call))
        return L

    def program(self):
        pieces = [self.piece_across, self.piece_across, self.piece_inlined, self.piece_new, self.piece_accessor,
                  self.piece_return, self.piece_throws, self.piece_recur, self.piece_weak, self.piece_deopt,
                  self.piece_generic, self.piece_loop, self.piece_args, self.piece_invalidate, self.piece_across,
                  self.piece_reenter]
        L = [PRELUDE]
        for k in range(self.r.randint(3, 5)):
            self.n += 1
            n = self.n
            L.append('// piece %d' % n)
            L += [x for x in self.pick(pieces)(n) if x != '']
        L.append('print(out.join(","));')
        L.append('print(__h);')
        return '\n'.join(L) + '\n'


def run(cmd, timeout):
    try:
        p = subprocess.run(cmd, capture_output=True, timeout=timeout)
        return p.returncode, p.stdout + p.stderr
    except subprocess.TimeoutExpired:
        return None, b"timed out"


STAT = re.compile(rb"optimized-register (\d+)")


def check(args, seed, make):
    src = make(seed).program()
    path = os.path.join(args.out, "c%d.js" % seed)
    with open(path, "w") as f:
        f.write(src)
    ref = run([args.shell, path], args.timeout)
    bad = []
    reg = 0
    for name in args.configs:
        stats = path + "." + name + ".stats"
        got = run([args.shell] + CONFIGS[name] + ["--jit-stats=" + stats, path], args.timeout)
        try:
            with open(stats, "rb") as f:
                m = STAT.search(f.read())
                if m and name == "eager":
                    reg = int(m.group(1))
            os.remove(stats)
        except OSError:
            pass
        if got != ref:
            bad.append((name, got[0], ref[0]))
    if not bad:
        os.remove(path)
    return seed, bad, reg


def main(make=None, out="gen-calls-out"):
    """Runs the generator `make` (Gen when None) from the command line; gen_watches.py runs its own."""
    make = make or Gen
    ap = argparse.ArgumentParser()
    ap.add_argument("shell")
    ap.add_argument("--seed", type=int, default=1)
    ap.add_argument("--count", type=int, default=100)
    ap.add_argument("--jobs", type=int, default=2)
    ap.add_argument("--configs", default=",".join(CONFIGS))
    ap.add_argument("--timeout", type=float, default=60)
    ap.add_argument("--out", default=out)
    ap.add_argument("--show", action="store_true")
    args = ap.parse_args()
    if args.show:
        sys.stdout.write(make(args.seed).program())
        return
    args.configs = args.configs.split(",")
    os.makedirs(args.out, exist_ok=True)
    failed = 0
    registers = 0
    with concurrent.futures.ThreadPoolExecutor(args.jobs) as pool:
        for seed, bad, reg in pool.map(lambda s: check(args, s, make), range(args.seed, args.seed + args.count)):
            registers += reg
            if bad:
                failed += 1
                print("FAIL seed %d: %s" % (seed, ", ".join("%s (status %s, interpreter %s)" % b for b in bad)), flush=True)
    print("%d programs, seeds %d to %d: %d failed; register compiles at eager %d" % (args.count, args.seed, args.seed + args.count - 1, failed, registers))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
