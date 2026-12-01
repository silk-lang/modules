// Code dependencies outlive the functions that took them (increment CD verification): a
// function made by `new Function` is optimized with a global its inlined method reads taken
// for a constant, the function then dies and new functions take its memory, and the global
// changes. The invalidation must not read the dead function's bytecode (the dependency
// table kept its address; the runtime keeps the function now).
var K = 3;
function C(v) { this.v = v; }
C.prototype.m = function (x) { return x + K; };
var c = new C(1);
var sum = 0;
for (var round = 0; round < 40; round++) {
  var f = new Function("c", "n", "var r = 0; for (var i = 0; i < n; i++) r = (r + c.m(i)) | 0; return r + " + round + ";");
  for (var j = 0; j < 30; j++) sum = (sum + f(c, 20)) | 0;
  f = null;
  // Functions that are never called take the memory the dead ones leave.
  var junk = [];
  for (var j = 0; j < 200; j++) junk.push(new Function("return " + j + " + " + round));
  junk = null;
}
print("before", sum);
K = 4;
print("after", c.m(1));
// A live function compiled again after the change sees the new value.
var g = new Function("c", "n", "var r = 0; for (var i = 0; i < n; i++) r = (r + c.m(i)) | 0; return r;");
for (var j = 0; j < 30; j++) sum = (sum + g(c, 20)) | 0;
K = 5;
for (var j = 0; j < 30; j++) sum = (sum + g(c, 20)) | 0;
print("end", sum, K);
