// Prototype watches against the stores and paths that skip a check.deps (F2, ssa_consts.tests):
// a prototype whose shape, before it was watched, was the very shape a keyed store's site saw;
// a store site warmed on the prototype itself; a store through a setter; a call on one arm of
// a join and a store on the other; a call at the end of a loop's body with the read at its top;
// and a store whose receiver is the prototype of another class's instances. Each read after
// must see the method as it is then. Each case has a prototype of its own: a prototype is
// watched once.

// The prototype is an object literal, of the shape every { m: ... } literal has, and the
// store's site saw only such literals: its key is the prototype's shape before the watch.
var PL = { m: function () { return this.n; } };
function mkL(n) { var o = Object.create(PL); o.n = n; return o; }
function shared(p) { var s = p.x.m(); p.Q.m = p.v; return s * 1000 + p.x.m(); }

// The store's site saw the prototype itself (storing the method it already had).
function S() { this.n = 2; }
S.prototype.m = function () { return this.n; };
var sm = S.prototype.m;
function self(p) { var s = p.x.m(); p.Q.m = p.v; return s * 1000 + p.x.m(); }

// A store into an object whose prototype has a setter for the name: the setter replaces the
// method of the class the reads go through.
function T() { this.n = 3; }
T.prototype.m = function () { return this.n; };
function setter(p) { var s = p.x.m(); p.Q.m = p.v; return s * 1000 + p.x.m(); }
var Hooked = {};
Object.defineProperty(Hooked, "m", { set: function (v) { T.prototype.m = v; }, configurable: true });

// A join: a call on one arm, a keyed store on the other, the read after.
function U() { this.n = 4; }
U.prototype.m = function () { return this.n; };
function join(p, c, g) {
  var s = p.x.m();
  if (c) g(); else p.Q.m = p.v;
  return s * 1000 + p.x.m();
}

// A loop whose call comes last in its body and whose read comes first: the read after the back
// edge needs the test.
function V() { this.n = 5; }
V.prototype.m = function () { return this.n; };
function loop(p, n, k, g) {
  var s = 0;
  for (var i = 0; i < n; i++) { s = s + p.x.m(); p.Q.m = p.v; if (i == k) g(); }
  return s;
}

// The store's receiver is another class's prototype, which code read a method through too.
function W() { this.n = 6; }
W.prototype.m = function () { return this.n; };
function Y() { this.n = 7; }
Y.prototype.m = function () { return this.n * 2; };
function cross(p) { var s = p.x.m() + p.y.m(); p.Q.m = p.v; return s * 1000 + p.x.m() + p.y.m(); }

function nothing() {}
var out = [];
var i;

var pl = { x: mkL(1), Q: null, v: 5 };
var s1 = 0;
for (i = 0; i < 300; i++) { pl.Q = { m: 0 }; s1 = s1 + shared(pl); }
out.push(s1);

var ps = { x: new S(), Q: S.prototype, v: sm };
var s2 = 0;
for (i = 0; i < 300; i++) s2 = s2 + self(ps);
out.push(s2);

var pt = { x: new T(), Q: null, v: 5 };
var s3 = 0;
for (i = 0; i < 300; i++) { pt.Q = { m: 0 }; s3 = s3 + setter(pt); }
out.push(s3);

var pu = { x: new U(), Q: { m: 0 }, v: 5 };
var s4 = 0;
for (i = 0; i < 300; i++) s4 = s4 + join(pu, i & 1, nothing);
out.push(s4);

var pv = { x: new V(), Q: { m: 0 }, v: 5 };
var s5 = 0;
for (i = 0; i < 300; i++) s5 = s5 + loop(pv, 3, 9, nothing);
out.push(s5);

var pw = { x: new W(), y: new Y(), Q: { m: 0 }, v: 5 };
var s6 = 0;
for (i = 0; i < 300; i++) s6 = s6 + cross(pw);
out.push(s6);
print(out.join(" "));

pl.Q = PL; pl.v = function () { return 11; };
print("shared", shared(pl), shared(pl));
ps.v = function () { return 12; };
print("self", self(ps), self(ps));
pt.Q = Object.create(Hooked); pt.v = function () { return 13; };
print("setter", setter(pt), setter(pt));
print("join", join(pu, 1, function () { U.prototype.m = function () { return 14; }; }), join(pu, 0, nothing));
print("loop", loop(pv, 4, 1, function () { V.prototype.m = function () { return 15; }; }), loop(pv, 2, 9, nothing));
pw.Q = Y.prototype; pw.v = function () { return 16; };
print("cross", cross(pw), cross(pw));
pw.Q = W.prototype; pw.v = function () { return 17; };
print("cross2", cross(pw), cross(pw));
