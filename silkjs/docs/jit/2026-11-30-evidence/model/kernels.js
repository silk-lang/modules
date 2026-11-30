// Crypto's am3 and NavierStokes' lin_solve, as kernels with the benchmarks' own shapes and sizes.
var __print = (typeof print === 'function') ? print : console.log.bind(console);
var __now = (typeof process !== 'undefined') ? function () { var t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; } : function () { return Date.now(); };

function BigNum(n) { this.array = new Array(n); for (var i = 0; i < n; i++) this.array[i] = (i * 7919 + 13) & 0xfffffff; this.t = n; }
function am3(i, x, w, j, c, n) {
  var this_array = this.array;
  var w_array = w.array;
  var xl = x & 0x3fff, xh = x >> 14;
  while (--n >= 0) {
    var l = this_array[i] & 0x3fff;
    var h = this_array[i++] >> 14;
    var m = xh * l + h * xl;
    l = xl * l + ((m & 0x3fff) << 14) + w_array[j] + c;
    c = (l >> 28) + (m >> 14) + xh * h;
    w_array[j++] = l & 0xfffffff;
  }
  return c;
}
BigNum.prototype.am = am3;

var width = 128, height = 128, rowSize = width + 2, iterations = 20;
function lin_solve(x, x0, a, c) {
  var invC = 1 / c;
  for (var k = 0; k < iterations; k++) {
    for (var j = 1; j <= height; j++) {
      var lastRow = (j - 1) * rowSize;
      var currentRow = j * rowSize;
      var nextRow = (j + 1) * rowSize;
      var lastX = x[currentRow];
      ++currentRow;
      for (var i = 1; i <= width; i++)
        lastX = x[currentRow] = (x0[currentRow] + a * (lastX + x[++currentRow] + x[++lastRow] + x[++nextRow])) * invC;
    }
  }
}

function crypto(reps) {
  var a = new BigNum(37), w = new BigNum(74), c = 0;
  for (var r = 0; r < reps; r++) {
    for (var i = 0; i < 37; i++) c = a.am(0, a.array[i], w, i, c & 0xfffffff, 37) & 0xffff;
  }
  return c;
}
function navier(reps) {
  var size = (width + 2) * (height + 2), x = new Array(size), x0 = new Array(size);
  for (var i = 0; i < size; i++) { x[i] = 0.5 + i * 1e-4; x0[i] = 0.25 + i * 2e-4; }
  for (var r = 0; r < reps; r++) lin_solve(x, x0, 0.1, 1.4);
  return x[size >> 1];
}
function timeIt(name, f, reps, inner) {
  f(reps / 10); // warm
  var best = 1e9;
  for (var round = 0; round < 5; round++) {
    var t = __now(); var r = f(reps); var e = __now() - t;
    if (e < best) best = e;
  }
  __print(name + ' ' + (best * 1e6 / (reps * inner)).toFixed(3) + ' ns/inner-iteration (result ' + r + ')');
}
timeIt('am3', crypto, 20000, 37 * 37);
timeIt('lin_solve', navier, 40, 20 * 128 * 128);
