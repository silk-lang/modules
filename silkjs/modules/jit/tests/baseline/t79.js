// Equality on the register backend: two int32s answered in line (each tag byte compared where
// it is, then the payloads, either operand a constant or in memory), and every other kind out
// of line: objects by identity, an object against null or undefined, booleans, null and
// undefined, a double against an int32 and text (the helper), loose and strict, as values and
// as the conditions of branches. Then method reads a shape dispatch answers by the receiver's
// shape (the closure into the value and into the ref that narrows it), over four shapes, and
// joins of || and && (branch threading).
function Box(v) { this.v = v; this.w = v & 3; }
function ints(o, k) {
  var n = 0;
  if (o.v == 7) n += 1;
  if (5 === o.w) n += 2;
  if (o.v == o.w) n += 4;
  if (k == o.v) n += 8;
  var e = o.w === 2;
  return n + (e ? 16 : 0);
}
function kinds(a, b) {
  var n = 0;
  if (a == b) n += 1;
  if (a === b) n += 2;
  if (a == null) n += 4;
  if (b === undefined) n += 8;
  if (a != b) n += 16;
  return n;
}
var values = [0, 1, 7, -3, 2147483647, -2147483648, 1.5, 7.0, NaN, "7", "x", true, false, null, undefined,
  { v: 1 }, [], -0, 0.0];
var one = { v: 9 };
values.push(one, one);
var out = [];
for (var r = 0; r < 60; r++) {
  var s = 0;
  for (var i = 0; i < 40; i++) s += ints(new Box(i + r), i);
  out.push(s);
}
for (var r = 0; r < 3; r++) {
  for (var i = 0; i < values.length; i++) {
    var row = [];
    for (var j = 0; j < values.length; j++) row.push(kinds(values[i], values[j]));
    if (r == 2) out.push(row.join(","));
  }
}
function A() { this.k = 1; }
A.prototype.run = function (x) { return x + this.k; };
function B() { this.k = 2; this.b = 0; }
B.prototype.run = function (x) { return x * this.k; };
function C() { this.k = 3; this.c = 0; this.cc = 0; }
C.prototype.run = function (x) { return x - this.k; };
function D() { this.k = 4; this.d = 0; this.dd = 0; this.ddd = 0; }
D.prototype.run = function (x) { return (x << this.k) & 0xffff; };
function dispatch(list, n) {
  var t = 0;
  for (var i = 0; i < n; i++) {
    var o = list[i & 3];
    var f = o.run;
    t = (t + f.call(o, i) + o.run(i)) & 0xfffffff;
  }
  return t;
}
var list = [new A(), new B(), new C(), new D()];
for (var r = 0; r < 30; r++) out.push(dispatch(list, 200));
// A fifth shape after the code was made: the dispatch's general way.
function E() { this.k = 5; }
E.prototype.run = function (x) { return x + 100; };
list[2] = new E();
out.push(dispatch(list, 200));
// Joins of || and && whose answer is tested again (ssa_thread takes the branch on the edges
// that know it), also when the answer is a value used after the join, and when an exit is
// taken right after a threaded edge.
function joins(o, k) {
  var n = 0;
  if (o.v == 1 || o.w === k) n += 1;
  if (o.v != k && o.w < 3) n += 2;
  var t = o.v > 4 || o.w == 0;
  if (t) n += 4;
  var u = (o.v & 1) == 0 && t;
  n += u ? 8 : 0;
  return n + (t ? 16 : 32) + (u === true ? 64 : 0);
}
var js = 0;
for (var r = 0; r < 400; r++) js = (js * 7 + joins(new Box(r % 9), r % 4)) & 0xfffffff;
out.push(js);
out.push(joins({ v: "1", w: 2 }, 2), joins({ v: 1.5, w: null }, 0), joins({ v: 6, w: undefined }, 1));
print(out.join("\n"));
