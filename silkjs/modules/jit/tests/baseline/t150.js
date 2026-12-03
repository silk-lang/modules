// The test on a call's return path (ssa_consts.returns): a method call with several inlined
// targets keeps a general arm that calls, and the code after the arms' join reads methods of
// H.prototype as known (under a watch) and globals that hold Ints. The test after the general
// arm's call goes before its jump, with the exit of the first instruction past the join, the
// call's result in place of the join's parameter and the inlined body's releases as drops, so
// the arms that call nothing pass the join untested. Here the general arm's callee (D.run,
// seen only after the first compiles) rewrites the globals and replaces H.prototype's methods,
// so that test fails and the interpreter resumes past the join with the call's result: in
// `step`, a function with no loop inlined into `nested`'s loop, whose dispatch keeps its
// calling arm from the first compile (as Richards' scheduler does), and in `direct`, whose
// loop gets the calling arm when it is compiled again after the new receiver's exits.
var BIAS = 100;
var SCALE = 3;
function A(v) { this.v = v; }
A.prototype.run = function (x) { return x + this.v; };
function B(v) { this.v = v; }
B.prototype.run = function (x) { return x - this.v; };
function C(v) { this.v = v; }
C.prototype.run = function (x) { return (x ^ this.v) & 1023; };
function D(v) { this.v = v; }
D.prototype.run = function (x) {
  if (x === 779) BIAS = 5;
  if (x === 1555) SCALE = 11;
  if (x === 2335) BIAS = BIAS + 0.5;
  if (x === 1979) H.prototype.bias = function () { return BIAS * 2; };
  if (x === 2715) H.prototype.scale = function (y) { return y - SCALE; };
  return x * 2 + this.v;
};
function H() {}
H.prototype.bias = function () { return BIAS; };
H.prototype.scale = function (y) { return y * SCALE; };
var h = new H();
function direct(list, from, n) {
  var acc = 0;
  for (var i = from; i < from + n; i++) {
    var o = list[i % list.length];
    var r = o.run(i);
    acc = (acc + r + h.bias()) | 0;
  }
  return acc;
}
function step(o, i) { var r = o.run(i); return h.scale(r) + h.bias(); }
function nested(list, from, n) {
  var acc = 0;
  for (var i = from; i < from + n; i++) { acc = (acc + step(list[i % list.length], i)) | 0; }
  return acc;
}
var warm = [new A(1), new B(2), new C(3)];
var out = [];
for (var k = 0; k < 40; k++) { out.push(direct(warm, k * 10, 30) + nested(warm, k * 10, 30)); }
var mixed = [new A(1), new B(2), new C(3), new D(4)];
var t = 0;
for (var j = 0; j < 3000; j += 50) { t = (t + direct(mixed, j, 50) * 7 + nested(mixed, j, 50)) | 0; }
out.push(t, BIAS, SCALE);
for (var k = 0; k < 20; k++) { out.push(direct(mixed, k * 13, 40) - nested(mixed, k * 13, 40)); }
console.log(out[0], out[39], out[40], out[41], out[42], out[43], out[out.length - 1], out.join(",").length);
