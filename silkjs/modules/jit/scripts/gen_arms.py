#!/usr/bin/env python3
"""Generates programs whose calls are shape dispatches with exits inside the arms' bodies, and
compares the JIT with the interpreter.

    python3 scripts/gen_arms.py <silkjs-jit-shell> [--seed N] [--count N] [--jobs N]
                                [--configs a,b] [--out DIR] [--show]

The register backend names the method of an arm of a shape dispatch by a constant
(`callee`, ssa_consts.callees): an exit or a call from inside the arm's inlined body writes
that arm's closure into the frame it rebuilds. Each piece here has two to five classes, each
with a method of its own body (so a wrong closure runs other code and prints other values),
called through one site of a small function, from a loop or once. A body may overflow an
Int, read a field whose type changes, call a helper that throws or that is never inlined,
call a second method (two inlined frames), recurse through the same dispatch, or read a field
of another receiver. Sometimes two classes share one method, one class's method is a closure
made per instance (not exact), or the site's receiver comes from a field. A driver warms the
site on the classes, then, after the code was made, sets off each body's exit, brings in a
class the site never saw (the general call), replaces a method, and calls again. A program
passes when every configuration prints what the interpreter prints; the runner is
gen_calls.py's.
"""
import random

import gen_calls

PRELUDE = r"""
var out = [];
function E(e) { return (e && e.message !== undefined) ? "E:" + e.message : "T:" + String(e); }
function keep(x) { try { return x; } finally { } }
"""


class ArmsGen:
    def __init__(self, seed):
        self.r = random.Random(seed)
        self.n = 0

    def pick(self, xs):
        return xs[self.r.randrange(len(xs))]

    def chance(self, p):
        return self.r.random() < p

    def body(self, n, c, kind):
        """The method body of class c of piece n, a function of x and this."""
        tag = 100 * (c + 1) + n
        if kind == 'overflow':
            return 'var s = x + this.k; s = s + 2147483000; return ((s - 2147483000) * %d) | 0;' % (c + 2)
        if kind == 'field':
            return 'var s = this.k + x; return s + %d;' % tag
        if kind == 'throws':
            return 'return T%d(this, x) - %d;' % (n, tag)
        if kind == 'helper':
            return 'return (keep(x) << (this.k & 7)) + %d;' % tag
        if kind == 'nested':
            return 'return this.inner(x) + %d;' % tag
        if kind == 'recurse':
            return 'if (x > 0 && (x & 7) === 3) return R%d(this.next, x - 1) + %d; return x + %d;' % (n, tag, tag)
        if kind == 'reads':
            return 'var o = this.next; return o.k * %d + x + this.k;' % (c + 1)
        if kind == 'double':
            return 'var d = x * 0.5 + this.k; return d > 1e6 ? -1 : d + %d;' % tag
        return 'return x + this.k + %d;' % tag

    def piece(self, n):
        L = []
        classes = self.r.randint(2, 5)
        kinds = ['overflow', 'field', 'throws', 'helper', 'nested', 'recurse', 'reads', 'double', 'plain']
        made = []
        share = classes >= 3 and self.chance(0.2)
        perInstance = self.chance(0.15)
        L.append('var bad%d = -1;' % n)
        L.append('function T%d(o, x) { if (x === bad%d) throw new Error("bad " + o.k); return x + o.k; }' % (n, n))
        L.append('function R%d(o, x) { return o.m(x); }' % n)
        for c in range(classes):
            kind = self.pick(kinds)
            made.append(kind)
            fields = ''.join(' this.f%d = %d;' % (j, j) for j in range(c))
            L.append('function C%d_%d(k) { this.k = k;%s }' % (n, c, fields))
            if perInstance and c == classes - 1:
                L.append('function C%d_%d(k) { this.k = k;%s this.m = function (x) { %s }; this.m.tag = %d; }'
                         % (n, c, fields, self.body(n, c, kind), c))
            elif share and c == classes - 1:
                L.append('C%d_%d.prototype.m = C%d_0.prototype.m;' % (n, c, n))
            else:
                L.append('C%d_%d.prototype.m = function (x) { %s };' % (n, c, self.body(n, c, kind)))
                L.append('C%d_%d.prototype.m.tag = %d;' % (n, c, c))
            L.append('C%d_%d.prototype.inner = function (x) { var t = x + this.k; return t * %d; };' % (n, c, c + 3))
        # A class the site never sees while warm: the general call.
        L.append('function X%d(k) { this.k = k; this.xx = 1; this.yy = 2; this.zz = 3; this.ww = 4; this.vv = 5; }' % n)
        L.append('X%d.prototype.m = function (x) { return x * 3 + this.k; };' % n)
        L.append('X%d.prototype.inner = function (x) { return x; };' % n)
        # Eight receivers, the classes in turn, so the site indexes with `& 7`.
        objs = ', '.join('new C%d_%d(%d)' % (n, c % classes, c % classes + 1) for c in range(8))
        L.append('var L%d = [%s];' % (n, objs))
        L.append('for (var j = 0; j < L%d.length; j++) L%d[j].next = L%d[(j + 1) %% L%d.length];' % (n, n, n, n))
        via = self.chance(0.3)
        recv = 'list[i & 7]'
        if via:
            L.append('var H%d = L%d.map(function (o) { return { o: o }; });' % (n, n))
            recv = 'list[i & 7].o'
        shape = self.pick(['loop', 'loop', 'once', 'ret'])
        if shape == 'loop':
            L.append('function D%d(list, n, from) { var t = 0; for (var i = 0; i < n; i++) { var o = %s; t = (t + o.m(from + i)) | 0; } return t; }' % (n, recv))
        elif shape == 'once':
            L.append('function D%d(list, n, from) { var t = 0; var i = n; var o = %s; t = o.m(from) | 0; return t; }' % (n, recv))
        else:
            L.append('function D%d(list, n, from) { var i = n; return %s.m(from + n); }' % (n, recv))
        lst = 'H%d' % n if via else 'L%d' % n
        call = lambda m, f: 'try { out.push(D%d(%s, %s, %s)); } catch (e) { out.push(E(e)); }' % (n, lst, m, f)
        # Warm the site on every class.
        L.append('for (var r = 0; r < 60; r++) { %s }' % call('r + %d' % classes, 'r'))
        events = ['overflow', 'field', 'throws', 'general', 'replace', 'recurse', 'big', 'tagchange']
        for e in [self.pick(events) for _ in range(self.r.randint(2, 5))]:
            c = self.r.randrange(classes)
            if e == 'overflow':
                L.append(call('%d' % (2 * classes), '2147483600'))
            elif e == 'field':
                L.append('L%d[%d].k = "s%d"; %s L%d[%d].k = %d;' % (n, c, c, call('%d' % (2 * classes), '5'), n, c, c + 1))
            elif e == 'throws':
                L.append('bad%d = 7; %s bad%d = -1;' % (n, call('%d' % (2 * classes), '3'), n))
            elif e == 'general':
                L.append('var keepO%d = L%d[%d]; L%d[%d] = new X%d(9); %s L%d[%d] = keepO%d;'
                         % (n, n, c, n, c, n, call('%d' % (3 * classes), '1'), n, c, n))
                if via:
                    L.append('H%d = L%d.map(function (o) { return { o: o }; });' % (n, n))
            elif e == 'replace':
                L.append('C%d_%d.prototype.m = function (x) { return x - %d; };' % (n, c, 1000 + c))
                L.append(call('%d' % (2 * classes), '4'))
            elif e == 'recurse':
                L.append(call('%d' % (2 * classes), '11'))
            elif e == 'big':
                L.append(call('%d' % (2 * classes), '1e9'))
            elif e == 'tagchange':
                L.append('C%d_%d.prototype.m.tag = "t";' % (n, c))
                L.append(call('%d' % (2 * classes), '2'))
            L.append('for (var r = 0; r < 5; r++) { %s }' % call('r + %d' % classes, 'r'))
        return L

    def program(self):
        L = [PRELUDE]
        for k in range(self.r.randint(1, 3)):
            self.n += 1
            L.append('// piece %d' % self.n)
            L += self.piece(self.n)
        L.append('print(out.join(","));')
        return '\n'.join(L) + '\n'


if __name__ == "__main__":
    gen_calls.main(ArmsGen, "gen-arms-out")
