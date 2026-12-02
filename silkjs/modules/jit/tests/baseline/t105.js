// The arms of a shape dispatch name their method by a constant (ssa_consts.callees): an exit
// from inside an arm's inlined body writes that arm's closure into the frame it rebuilds, and
// a call from the body writes it into the body's record. Four classes whose method bodies
// overflow an Int, read a field of another type, call a helper that throws, and call one
// that is never inlined, each only after the code was made; then a fifth class (the general
// call). Every class's method has a body of its own, so a wrong closure runs other code.
var out = [];
function A() { this.k = 1; this.v = 7; }
A.prototype.run = function (x) { var s = x + this.k; return (s * 3) | 0; };
function B() { this.k = 2; this.v = 8; this.b = 0; }
B.prototype.run = function (x) { var s = this.k + x; return s + this.v; };
function C() { this.k = 3; this.v = 9; this.c = 0; this.cc = 0; }
C.prototype.run = function (x) { return check(this, x) - this.k; };
function D() { this.k = 4; this.v = 10; this.d = 0; this.dd = 0; this.ddd = 0; }
D.prototype.run = function (x) { return (keep(x) << this.k) & 0xffff; };
var bad = -1;
function check(o, x) { if (x === bad) throw new Error("bad " + o.v); return x + o.v; }
function keep(x) { try { return x; } finally { } }

function dispatch(list, n, from) {
  var t = 0;
  for (var i = 0; i < n; i++) {
    var o = list[i & 3];
    t = (t + o.run(from + i)) | 0;
  }
  return t;
}
var list = [new A(), new B(), new C(), new D()];
for (var r = 0; r < 40; r++) out.push(dispatch(list, 200, r));
// A's sum overflows an Int: its add exits inside A's body.
out.push(dispatch(list, 8, 2147483640));
// B's k becomes a string: B's add exits inside B's body.
list[1].k = "k";
out.push(dispatch(list, 8, 5));
list[1].k = 2;
// C's helper throws from inside C's body.
bad = 6;
try { out.push(dispatch(list, 8, 4)); } catch (e) { out.push(e.message); }
bad = -1;
// D's helper is called from D's body throughout.
out.push(dispatch(list, 200, 3));
// A fifth class: the general call, then the arms again.
function E() { this.k = 5; this.v = 11; }
E.prototype.run = function (x) { return x + 100; };
list[2] = new E();
out.push(dispatch(list, 200, 1));
list[2] = new C();
for (var r = 0; r < 5; r++) out.push(dispatch(list, 100, r));
print(out.join(" "));
