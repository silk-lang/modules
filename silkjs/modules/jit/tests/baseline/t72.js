// The register backend's object templates (increment 5a), in functions with no call left
// after inlining: field reads and stores in each site form (one key, several shapes, a
// prototype's slot, sites that left and read through the runtime's tables), stores that drop
// the last reference to what they displace, adds in place, globals, string constants, tag
// tests, equality of every kind, booleans, lists walked to null, and methods inlined into
// them. Each part then meets what its guards did not expect.
function P(x, y) { this.x = x; this.y = y; }
function Q(x, y) { this.y = y; this.x = x; this.z = 0; }
function R(x) { this.w = 1; this.x = x; this.y = -x; }
P.prototype.k = 10;
Q.prototype.k = 20;
P.prototype.get = function () { return this.x + this.k; };

function sumXY(o, n) { var s = 0; for (var i = 0; i < n; i++) { s = (s + o.x * i + o.y) | 0; } return s; }
function poly(a, n) { var s = 0; for (var i = 0; i < n; i++) { var o = a[i & 3]; s = (s + o.x + o.k) | 0; } return s; }
function many(a, n) { var s = 0; for (var i = 0; i < n; i++) { var o = a[i % a.length]; s = (s + o.x) | 0; } return s; }
function setX(o, v) { o.x = v; return o.x; }
function swap(o, i) { o.y = { v: i, s: "s" + i }; return o.y.v; }
function grow(i) { var o = {}; o.a = i; o.b = "b"; o.c = { i: i }; return o.a + o.c.i; }
function viaMethod(o, n) { var s = 0; for (var i = 0; i < n; i++) { s = (s + o.get()) | 0; } return s; }

var LIMIT = 7;
let later = 3;
function globals(n) { var s = 0; for (var i = 0; i < n; i++) { s = (s + LIMIT + later) | 0; } return s; }
function words(i) { var a = "abc"; var b = ""; return (i & 1) ? a : b; }
function kinds(v) { return (v === undefined ? 1 : 0) + (v == null ? 2 : 0) + (v === null ? 4 : 0); }
function same(a, b) { return (a === b ? 1 : 0) + (a == b ? 2 : 0) + (a !== b ? 4 : 0); }
function flag(o) { if (o.on) { return 1; } return 2; }
function Link(v, next) { this.v = v; this.next = next; }
function walk(t) { var s = 0; while (t != null) { s = s + t.v; t = t.next; } return s; }
function last(t) { var p = null; while (t !== null) { p = t; t = t.next; } return p === null ? -1 : p.v; }

var out = [];
var p = new P(1, 2), q = new Q(3, 4), r = new R(5);
for (var i = 0; i < 200; i++) out.push(sumXY(p, 5));
var shapes = [p, q, new P(7, 8), new Q(9, 10)];
for (var i = 0; i < 200; i++) out.push(poly(shapes, 8));
var wide = [p, q, r, { x: 11 }, { y: 1, x: 12 }, { z: 1, y: 1, x: 13 }, new P(14, 0)];
for (var i = 0; i < 200; i++) out.push(many(wide, 14));
for (var i = 0; i < 200; i++) out.push(setX(i & 1 ? p : new P(i, i), i));
for (var i = 0; i < 200; i++) out.push(swap(p, i));
for (var i = 0; i < 200; i++) out.push(grow(i));
for (var i = 0; i < 200; i++) out.push(viaMethod(p, 3));
for (var i = 0; i < 200; i++) out.push(globals(4));
for (var i = 0; i < 200; i++) out.push(words(i).length);
var values = [undefined, null, 0, "", false, {}, 1.5];
for (var i = 0; i < 210; i++) out.push(kinds(values[i % 7]));
var pairs = [[1, 1], [1, 2], ["a", "a"], ["a", "b"], [p, p], [p, q], [null, undefined], [true, true], [1, "1"], [2.5, 2.5]];
for (var i = 0; i < 200; i++) { var pr = pairs[i % 10]; out.push(same(pr[0], pr[1])); }
for (var i = 0; i < 200; i++) out.push(flag({ on: (i & 1) == 0 }));
var list = null;
for (var i = 0; i < 20; i++) list = new Link(i, list);
for (var i = 0; i < 200; i++) out.push(walk(list) + last(list));

// What the guards did not expect.
out.push(sumXY(q, 3), sumXY({ y: 1, x: 2 }, 2), poly([r, r, r, r], 4), many([{ x: "s" }], 2));
out.push(setX(Object.freeze(new P(1, 1)), 9), setX(r, "r"));
Object.defineProperty(P.prototype, "x", { set: function (v) { this.y = v; }, configurable: true });
out.push(setX({}, 5));
P.prototype.get = function () { return -this.x; };
out.push(viaMethod(p, 3));
LIMIT = 100;
later = "s";
out.push(globals(2));
out.push(kinds(Symbol.iterator), same(1, 1.0), same(-0, 0), same(NaN, NaN), same("ab", "a" + "b"));
out.push(flag({ on: 1 }), flag({ on: "" }), flag({}));
out.push(walk(new Link(1, new Link("2", null))), last(new Link(3, null)), walk(new Link(4, undefined)));
var cycle = new Link(1, null);
cycle.next = { v: 2, next: null };
out.push(walk(cycle), last(cycle));
print(out.join(","));
