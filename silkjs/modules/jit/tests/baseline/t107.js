// Arms of a shape dispatch (ssa_consts.callees) whose bodies leave the code in ways that
// name the arm's closure: a stack trace taken in a function an arm's body calls (its frames'
// names come from the closures the body records hold), a watch that the body itself ends
// (the prototype's method replaced while the arm's body runs, so the code is invalidated and
// the rest of the call is still the old closure's), an exit two inlined frames deep, and a
// recursion through the same dispatch.
var out = [];
function names(e) {
  var s = String(e.stack).split("\n");
  var r = [];
  for (var i = 0; i < s.length; i++) { var m = /at (\w+)/.exec(s[i]); if (m) r.push(m[1]); }
  return r.join(">");
}
function A() { this.k = 1; }
function trace(x) { out.push(names(new Error("a" + x))); return 1; }
A.prototype.run = function runA(x) { if (x === -7) return trace(x); return x + this.k; };
function B() { this.k = 2; this.b = 0; }
var runB2 = function runB2(x) { return x - 1000; };
function replaceB() { B.prototype.run = runB2; return 0; }
B.prototype.run = function runB(x) { if (x === -8) replaceB(); return (x + this.k) * 2; };
function C() { this.k = 3; this.c = 0; this.cc = 0; }
C.prototype.inner = function innerC(x) { return x + this.k * 5; };
C.prototype.run = function runC(x) { return this.inner(x) + 7; };
function D() { this.k = 4; this.d = 0; this.dd = 0; this.ddd = 0; }
D.prototype.run = function runD(x) { if (x > 0 && (x & 15) === 9) return go(list, 4, x - 1) + 1; return x * 3 + this.k; };
function go(list, n, from) {
  var t = 0;
  for (var i = 0; i < n; i++) {
    var o = list[i & 3];
    t = (t + o.run(from + i)) | 0;
  }
  return t;
}
function dispatch(list, n, from) {
  var t = 0;
  for (var i = 0; i < n; i++) {
    var o = list[i & 3];
    t = (t + o.run(from + i)) | 0;
  }
  return t;
}
var list = [new A(), new B(), new C(), new D()];
for (var r = 0; r < 40; r++) out.push(dispatch(list, 100, r));
// innerC's add overflows: an exit two inlined frames deep (runC, innerC).
list[2].k = 1e9;
out.push(dispatch(list, 8, 2147483000));
list[2].k = 3;
// A stack trace from a call that runA makes.
out.push(go(list, 1, -7));
for (var r = 0; r < 40; r++) out.push(go(list, 64, r));
out.push(go(list, 1, -7));
// D's body recurses through the dispatch.
out.push(dispatch(list, 64, 1));
// runB replaces itself while it runs: the rest of this call is still runB's.
out.push(dispatch(list, 4, -9));
out.push(dispatch(list, 64, 3));
for (var r = 0; r < 40; r++) out.push(dispatch(list, 100, r));
print(out.join(" "));
