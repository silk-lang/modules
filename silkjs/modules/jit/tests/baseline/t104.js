// Prototype watches and the stores between known method reads (F2, check.deps). A store by
// the one shape its site saw, or by the shapes it saw, leaves on any other object and cannot
// end a watch, so no test follows it; given the prototype itself it leaves, and the
// interpreter's store ends the watch. A store through the helper (an add, or an inlined body's
// store) ends it in compiled code, and the read after it must call the new method. A constant
// global and a known read after one call share one test. Each case has a class of its own: a
// prototype is watched once.
function mk(name) {
  var C = function (n) { this.n = n; };
  C.prototype.m = function () { return this.n; };
  C.prototype.name = name;
  return C;
}
var A = mk("keyed"), B = mk("site"), C = mk("add"), D = mk("inlined"), E = mk("loop"), F = mk("const");

// One shape at the store's site: the keyed form.
function keyed(p) { var s = p.x.m(); p.Q.m = p.v; return s * 1000 + p.x.m(); }
// Two shapes at the store's site: the site form.
function site(p) { var s = p.x.m(); p.Q.m = p.v; return s * 1000 + p.x.m(); }
// An add (the site saw only empty objects), through the helper.
function add(p) { var s = p.x.m(); p.Q.m = p.v; return s * 1000 + p.x.m(); }
// An inlined body's store, through the helper.
function H() {}
H.prototype.put = function (o, v) { o.m = v; };
function inlined(p) { var s = p.x.m(); p.h.put(p.Q, p.v); return s * 1000 + p.x.m(); }
// Stores in a loop between reads; the back edge comes after the store.
function loop(p, n) {
  var s = 0;
  for (var i = 0; i < n; i++) { s = s + p.x.m(); p.Q.m = p.v; s = s + p.x.m(); }
  return s;
}
// A constant global and a known read after a call.
var K = 5;
function after(p, g) { var s = p.x.m(); g(); return (s & K) * 1000 + p.x.m(); }
function nothing() {}

function warm(f, p, fresh) {
  var s = 0;
  for (var i = 0; i < 300; i++) { fresh(p, i); s = s + f(p); }
  return s;
}
var out = [];
var pa = { x: new A(3), Q: null, v: 5 };
out.push(warm(keyed, pa, function (p) { p.Q = { m: 0 }; }));
var pb = { x: new B(4), Q: null, v: 5 };
out.push(warm(site, pb, function (p, i) { p.Q = (i & 1) ? { m: 0 } : { z: 1, m: 0 }; }));
var pc = { x: new C(6), Q: null, v: 5 };
out.push(warm(add, pc, function (p) { p.Q = {}; }));
var pd = { x: new D(7), h: new H(), Q: null, v: 5 };
out.push(warm(inlined, pd, function (p) { p.Q = {}; }));
var pe = { x: new E(2), Q: { m: 0 }, v: 5 };
var se = 0;
for (var i = 0; i < 300; i++) se = se + loop(pe, 3);
out.push(se);
var pf = { x: new F(9) };
var sf = 0;
for (var i = 0; i < 300; i++) sf = sf + after(pf, nothing);
out.push(sf);
print(out.join(" "));

// Now each store reaches its class's prototype, between the two reads.
pa.Q = A.prototype; pa.v = function () { return 11; };
print("keyed", keyed(pa), keyed(pa));
pb.Q = B.prototype; pb.v = function () { return 12; };
print("site", site(pb), site(pb));
pc.Q = C.prototype; pc.v = function () { return 13; };
print("add", add(pc), add(pc));
pd.Q = D.prototype; pd.v = function () { return 14; };
print("inlined", inlined(pd), inlined(pd));
pe.Q = E.prototype; pe.v = function () { return 16; };
print("loop", loop(pe, 1), loop(pe, 2));
print("const", after(pf, function () { F.prototype.m = function () { return 15; }; }), after(pf, nothing));
print("const-global", after(pf, function () { K = 1; }), after(pf, nothing));
