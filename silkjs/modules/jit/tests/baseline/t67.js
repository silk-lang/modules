// Constant globals and calls (increment CD with 5b): an optimized caller whose inlined methods
// take global Ints for constants calls functions that rewrite those globals, from its own code,
// from an inlined body, and from the fallback arm of a dispatch over several receivers (the
// call whose test after it waits for the join, results/cd); every read after such a call sees
// the new value.
var LIMIT = 5, BIAS = 10;
function A(v) { this.v = v; }
function B(v) { this.v = v; }
function C(v) { this.v = v; }
A.prototype.run = function (x) { return x + BIAS + this.v; };
B.prototype.run = function (x) { return x * 2 + LIMIT; };
C.prototype.run = function (x) { BIAS = x; return x; };
A.prototype.size = function () { return LIMIT + this.v; };
function setLimit(x) { LIMIT = x; }
function drive(list, n, when) {
  var s = 0;
  for (var i = 0; i < n; i++) {
    var t = list[i % list.length];
    s = (s + t.run(i) + (t.size === undefined ? 0 : 1)) | 0;
    s = (s + list[0].size() + BIAS) | 0;
    if (i === when) setLimit(i);
  }
  return s;
}
var out = [];
var warm = [new A(1), new B(2)];
for (var i = 0; i < 300; i++) out.push(drive(warm, 8, -1));
var withC = [new A(1), new B(2), new C(3), new A(4)];
for (var i = 0; i < 50; i++) { BIAS = 10; out.push(drive(withC, 12, 5)); }
for (var i = 0; i < 50; i++) { LIMIT = 5; out.push(drive(warm, 8, 3)); }
print(out.join(","));
