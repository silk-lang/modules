var __print = (typeof print === 'function') ? print : console.log.bind(console);
var __now = (typeof process !== 'undefined') ? function () { var t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; } : function () { return Date.now(); };
function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
function Node(l, r, v) { this.left = l; this.right = r; this.value = v; }
Node.prototype.sum = function () { var s = this.value; if (this.left) s += this.left.sum(); if (this.right) s += this.right.sum(); return s; };
function build(d) { return d == 0 ? null : new Node(build(d - 1), build(d - 1), d); }
function bench(name, f, calls) {
  f(); var best = 1e9, r;
  for (var i = 0; i < 5; i++) { var s = __now(); r = f(); var e = __now() - s; if (e < best) best = e; }
  __print(name + ' ' + (best * 1e6 / calls).toFixed(2) + ' ns/call (' + r + ')');
}
bench('fib', function () { return fib(27); }, 317810 + 196417 * 2 - 1 + 0 /* ~ fib(28)*2-1 calls */);
var tree = build(16);
bench('tree-sum', function () { var s = 0; for (var k = 0; k < 10; k++) s += tree.sum(); return s; }, 10 * 65535);
