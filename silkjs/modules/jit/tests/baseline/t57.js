// A held object displaced by the frame's own store and used after: the store drops the field's
// last count (jitDisplaced queues the object, design 3.3) while the frame still holds it, and
// a call made afterwards reaches a drain; the stack map holds the object through it.
function Box(v) { this.o = { v: v, s: "s" + v }; }
function churn(n) { var a = []; for (var i = 0; i < n; i++) a.push({ i: i, t: "t" + i }); return a.length; }
function displace(b, i) {
  var old = b.o;
  b.o = { v: -i, s: "n" };
  var r = churn(300);
  return old.v + old.s.length + r + b.o.v;
}
function displaceTwice(b, i) {
  var first = b.o;
  b.o = null;
  churn(100);
  var second = { v: i, s: "x" };
  b.o = second;
  b.o = first;
  churn(100);
  return first.v + second.v + b.o.s.length;
}
var out = [];
for (var i = 0; i < 300; i++) out.push(displace(new Box(i), i));
var b = new Box(7);
for (var i = 0; i < 300; i++) out.push(displaceTwice(b, i));
print(out.join(","));
