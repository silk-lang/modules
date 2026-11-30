var __print = (typeof print === 'function') ? print : console.log.bind(console);
var __now = (typeof process !== 'undefined' && process.hrtime && typeof process.hrtime.bigint === 'function')
  ? function () { return Number(process.hrtime.bigint()) / 1e6; }
  : (typeof __hrtime === 'function')
    ? function () { return __hrtime() / 1e6; }
    : (typeof performance !== 'undefined' && typeof performance.now === 'function')
      ? function () { return performance.now(); }
      : null;
if (!__now) { throw new Error('calls.js: high-resolution monotonic timer required (refusing Date.now)'); }

function fib(n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
function Node(l, r, v) { this.left = l; this.right = r; this.value = v; }
Node.prototype.sum = function () { var s = this.value; if (this.left) s += this.left.sum(); if (this.right) s += this.right.sum(); return s; };
function build(d) { return d == 0 ? null : new Node(build(d - 1), build(d - 1), d); }
function bench(name, f, sourceCalls) {
  f();
  var samples = [], r;
  for (var i = 0; i < 15; i++) {
    var s = __now();
    r = f();
    samples.push(__now() - s);
  }
  samples.sort(function (a, b) { return a - b; });
  var best = samples[0], med = samples[7];
  __print(
    name +
    ' best_ms=' + best.toFixed(3) +
    ' med_ms=' + med.toFixed(3) +
    ' source_calls=' + sourceCalls +
    ' best_ns_per_source_call=' + (best * 1e6 / sourceCalls).toFixed(2) +
    ' med_ns_per_source_call=' + (med * 1e6 / sourceCalls).toFixed(2) +
    ' result=' + r
  );
}
// C(0) = 1, C(1) = 1, C(n) = 1 + C(n-1) + C(n-2) = 2 * F(n+1) - 1.
// F(28) = 317811, so fib(27) executes exactly 2 * 317811 - 1 = 635621 source invocations.
bench('fib', function () { return fib(27); }, 2 * 317811 - 1);
var tree = build(16);
bench('tree-sum', function () { var s = 0; for (var k = 0; k < 10; k++) s += tree.sum(); return s; }, 10 * 65535);
