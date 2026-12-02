// A known method (F2) inlined into register code whose body makes a call: the call puts a
// check.deps after it that only the code's prototype watches justify, with no constant
// global folded (5b verification: the verifier refused every such function, so none was
// optimized). The callee replaces the method on the prototype or shadows it on the receiver
// while the caller waits in the call; the test after the call leaves the code, and the next
// read takes the new method. A string the caller holds lives across it all.
function Acc(v) { this.v = v; this.s = "s" + v; }
function len(s) { return s.length; }
function bump(a, i) {
  if (i === 400) Acc.prototype.get = function () { return 1000 + this.v; };
  if (i === 450) a.get = function () { return -this.v; };
  return i & 3;
}
Acc.prototype.get = function () { return this.v; };
Acc.prototype.step = function (i) { var t = this.s; var r = bump(this, i); return r + this.get() + len(t); };
var one = new Acc(3);
function run(a, i) {
  var held = a.s;
  var x = a.step(i);
  var y = a.get();
  return x * 100000 + y * 10 + len(held);
}
var out = [];
for (var i = 0; i < 500; i++) out.push(run(i < 300 ? one : new Acc(i & 7), i));
print(out.slice(280).join(","));
print(out.length);
