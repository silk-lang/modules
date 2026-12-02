#!/usr/bin/env python3
"""Generates programs that end prototype watches between known method reads, and compares the
JIT with the interpreter.

    python3 scripts/gen_watches.py <silkjs-jit-shell> [--seed N] [--count N] [--jobs N]
                                   [--configs a,b] [--out DIR] [--show]

Register code reads a method it knows by the receiver's shape and tests no watch; a
`check.deps` after anything that can end a watch keeps it right (F2, ssa_consts). Each piece
here has a class, sometimes under a middle prototype, whose method a small function reads
(from its argument or from a field of it) twice with a store between the reads: by the one shape its site saw, by the two it saw, an
add, an inlined body's store (a helper's prototype method, read from a global or from a
field of the argument, or a plain function), a store of
another property, in a loop, after a call that changes a global the function folds, a call on
one arm of a join and a store on the other, a loop whose call comes last and read first. The
class's prototype is sometimes an object literal, of the shape the store's site saw. A driver
warms the function on ordinary objects, then hands the store the class's prototype, its
middle prototype or a prototype above it, with a new method, a value that is no function, or
a getter, and calls again. A program passes when every configuration prints what the
interpreter prints; the runner is gen_calls.py's.
"""
import random

import gen_calls

PRELUDE = r"""
var out = [];
function E(e) { return (e && e.message !== undefined) ? "E:" + e.message : "T:" + String(e); }
"""


class WatchGen:
    def __init__(self, seed):
        self.r = random.Random(seed)
        self.n = 0

    def pick(self, xs):
        return xs[self.r.randrange(len(xs))]

    def chance(self, p):
        return self.r.random() < p

    def classes(self, n):
        """P<n> the base, C<n> the class whose instances read m; the method on one of them."""
        L = ['function P%d() {}' % n, 'function C%d(v) { this.v = v; }' % n]
        middle = self.chance(0.5)
        if middle:
            L.append('C%d.prototype = Object.create(P%d.prototype); C%d.prototype.constructor = C%d;' % (n, n, n, n))
        on = self.pick(['P', 'C']) if middle else 'C'
        if not middle and self.chance(0.3):
            # An object literal for the prototype: before it is watched it has the shape of
            # every { m: ... } literal, which a keyed store's site may have seen.
            L.append('C%d.prototype = { m: function () { return this.v + %d; } };' % (n, n))
        else:
            L.append('%s%d.prototype.m = function () { return this.v + %d; };' % (on, n, n))
        L.append('var K%d = %d;' % (n, self.r.randint(1, 9)))
        return L, middle

    def store(self, n, via):
        """The statement between the two reads, and how the driver warms its target; `via`
        when the receiver is a field of the argument, which then also holds a helper (h)."""
        kinds = ['keyed', 'site', 'add', 'helper', 'plain', 'other', 'loop', 'global', 'two', 'join', 'loopcall']
        if via:
            kinds += ['field', 'field']
        kind = self.pick(kinds)
        # What the store's site sees while warm: one shape, two, or empty objects (an add).
        warm = self.pick(['{ m: 0 }', '(i & 1) ? { m: 0 } : { z: i, m: 0 }', '{}'])
        if kind == 'keyed':
            s = 't.m = w;'
            warm = '{ m: 0 }'
        elif kind == 'site':
            s = 't.m = w;'
            warm = '(i & 1) ? { m: 0 } : { z: i, m: 0 }'
        elif kind == 'add':
            s = 't.m = w;'
            warm = '{}'
        elif kind == 'helper':
            s = 'HW%d.put(t, w);' % n
        elif kind == 'field':
            s = 'o.h.put(t, w);'
        elif kind == 'plain':
            s = 'put%d(t, w);' % n
        elif kind == 'other':
            s = 't.q = w;'
        elif kind == 'loop':
            s = 'for (var j = 0; j < 2; j++) { r = r + o.m(); t.m = w; }'
        elif kind == 'global':
            s = 'g%d(t, w);' % n
        elif kind == 'join':
            # A call on one arm, a store on the other, the read after the join.
            s = 'if (J%d++ & 1) g%d(t, w); else t.m = w;' % (n, n)
        elif kind == 'loopcall':
            # The call last in the body, the read first: the read after the back edge.
            s = 'for (var j = 0; j < 2; j++) { r = r + o.m(); t.m = w; g%d(t, w); }' % n
        else:
            s = 't.m = w; t.m = w;'
        return kind, s, warm

    def piece(self, n):
        L, middle = self.classes(n)
        # The receiver: the argument itself, or a field of it.
        via = self.chance(0.5)
        kind, s, warm = self.store(n, via)
        read = 'o.x.m()' if via else 'o.m()'
        s = s.replace('o.m()', read)
        L += [
            'function HP%d() {}' % n,
            'HP%d.prototype.put = function (o, v) { o.m = v; };' % n,
            'var HW%d = new HP%d();' % (n, n),
            'function put%d(o, v) { o.m = v; }' % n,
            'function g%d(t, w) { K%d = K%d + 1; }' % (n, n, n),
            'var J%d = 0;' % n,
            'function R%d(o, t, w) {' % n,
            '  var r = 0;',
            '  var s = %s;' % read,
            '  ' + s,
            '  return (r + s * 1000 + (%s & 1023) + K%d) | 0;' % (read, n),
            '}',
        ]
        targets = ['C%d.prototype' % n]
        if middle:
            targets.append('P%d.prototype' % n)
        if self.chance(0.2):
            targets.append('Object.prototype')
        values = ['function () { return %d; }' % self.r.randint(100, 999),
                  'function () { return this.v * 3; }', '%d' % self.r.randint(1, 9), 'undefined']
        call = 'R%d(o, t, w)' % n
        made = 'new C%d(%d)' % (n, self.r.randint(1, 50))
        if via:
            made = '{ x: %s, h: HW%d }' % (made, n)
        L += [
            'var o%d = %s;' % (n, made),
            'for (var i = 0; i < %d; i++) { var o = o%d, t = %s, w = 5; try { out.push(%s); } catch (e) { out.push(E(e)); } }'
            % (self.pick([60, 300, 600]), n, warm, call),
        ]
        target = self.pick(targets)
        value = self.pick(values)
        how = self.pick(['store', 'getter', 'define'])
        if how == 'store':
            L.append('var o = o%d, t = %s, w = %s;' % (n, target, value))
        elif how == 'getter':
            # An accessor on the prototype: the store calls its setter, or the read its getter.
            L.append('Object.defineProperty(%s, "m", { get: function () { return function () { return 77; }; }, set: function (x) { out.push("set"); }, configurable: true });' % target)
            L.append('var o = o%d, t = { m: 0 }, w = 5;' % n)
        else:
            L.append('var o = o%d, t = { m: 0 }, w = 5;' % n)
            L.append('Object.defineProperty(%s, "m", { value: %s, writable: true, configurable: true });' % (target, value))
        L.append('for (var i = 0; i < 4; i++) { try { out.push(%s); } catch (e) { out.push(E(e)); } }' % call)
        if self.chance(0.5):
            made = 'new C%d(%d)' % (n, self.r.randint(1, 50))
            L.append('o = %s; t = { m: 0 }; w = 5;' % ('{ x: %s, h: HW%d }' % (made, n) if via else made))
            L.append('for (var i = 0; i < 40; i++) { try { out.push(%s); } catch (e) { out.push(E(e)); } }' % call)
        return L

    def program(self):
        L = [PRELUDE]
        for k in range(self.r.randint(2, 4)):
            self.n += 1
            L.append('// piece %d' % self.n)
            L += self.piece(self.n)
        L.append('print(out.join(","));')
        return '\n'.join(L) + '\n'


if __name__ == "__main__":
    gen_calls.main(WatchGen, "gen-watches-out")
