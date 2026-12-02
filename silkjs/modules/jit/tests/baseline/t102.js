// Slot lists kept in registers (ssa_slots): keyed reads and stores of one object share its slot
// list until something may move it. Between the accesses here: properties added to the same
// object through another name, which grows and reallocates its slot list, in line and in a
// called function; a setter and a getter that add properties; an element store; a join whose
// arms both read the object, one of them after an add; and a loop that keeps reading after
// each turn adds. Each function first runs on objects of one shape so its sites are keyed.
function P(a, b, c) { this.a = a; this.b = b; this.c = c; }
function sum(o, k) {
  var s = o.a + o.b;
  o.c = s + k;
  return s + o.c + o.a;
}
function grow(o, n) {
  for (var i = 0; i < n; i++) o["g" + i] = i;
}
function viaAlias(o, q, k) {
  var s = o.a + o.b;
  q.x1 = k; q.x2 = k; q.x3 = k; q.x4 = k; q.x5 = k; q.x6 = k; q.x7 = k; q.x8 = k;
  o.c = s;
  return s + o.a + o.b + o.c;
}
function viaCall(o, k) {
  var s = o.a + o.b;
  grow(o, k);
  o.b = s;
  return s + o.a + o.b + o.c;
}
function viaElement(o, arr, k) {
  var s = o.a;
  arr[k & 3] = s;
  o.b = s + 1;
  return s + o.b + o.c;
}
function joined(o, q, k) {
  var s = o.a;
  if (k & 1) { s += o.b; q.extra = k; } else { s -= o.c; }
  o.c = s;
  return s + o.a + o.b + o.c;
}
function looped(o, q, n) {
  var s = 0;
  for (var i = 0; i < n; i++) {
    s += o.a + o.b;
    o.c = s & 1023;
    if ((i & 3) == 3) q["l" + i] = i;
  }
  return s + o.c;
}
var adder = {
  set more(v) { this.m1 = v; this.m2 = v; this.m3 = v; this.m4 = v; this.m5 = v; this.m6 = v; },
  get both() { this.n1 = 1; this.n2 = 2; this.n3 = 3; this.n4 = 4; this.n5 = 5; return 7; }
};
function viaAccessors(o, h, k) {
  var s = o.a + o.b;
  h.more = k;
  o.c = s;
  s += h.both;
  return s + o.a + o.b + o.c;
}
var out = [];
var t = 0;
for (var r = 0; r < 300; r++) {
  var o = new P(r, 2 * r, 3);
  t += sum(o, r);
  t += viaAlias(o, new P(1, 2, 3), r);
  t += viaElement(o, [0, 0, 0, 0], r);
  t += joined(o, new P(1, 1, 1), r);
  t += looped(o, new P(0, 0, 0), 8);
  t += viaAccessors(o, { __proto__: adder }, r);
  t += viaCall(o, 0);
}
out.push(t);
// Now the same objects take the adds: o is q, h is o, grow adds to o itself.
for (var r = 0; r < 200; r++) {
  var o = new P(r, r + 1, r + 2);
  var u = viaAlias(o, o, r);
  u += joined(o, o, r);
  u += looped(o, o, 12);
  u += viaCall(o, (r % 7) + 1);
  var h = new P(5, 6, 7);
  h.__proto__ = adder;
  u += viaAccessors(h, h, r);
  u += sum(o, r);
  var keys = Object.keys(o);
  out.push(u + ":" + keys.length + ":" + o.a + "," + o.b + "," + o.c + ":" + (o.g0 === undefined ? "-" : o.g0) + ":" + (h.m6 === undefined ? "-" : h.m6) + (h.n5 === undefined ? "-" : h.n5));
}
var last = out.length - 1;
console.log(out[0], out[1], out[57], out[last], out.join("|").length);
