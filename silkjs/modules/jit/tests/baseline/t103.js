// The am3 analyses (step 1 design 5.7, increment 4x verification). Sums, differences and
// products whose operands' ranges end at the 32-bit edges: masks, shifts by 0, 31, 32, 33 and
// negative counts, `>>` of negative values; the ones the ranges prove lose their overflow test,
// the rest keep it and leave when the edges are met, and a product that is -0 is seen through
// 1 / x. Then an element read twice in a block with, between the reads, a store into the same
// array or an alias of it, an inlined callee that writes or truncates it, a getter, and a hole
// a getter on Array.prototype fills; and a store over an element read as an Int after the
// element, or an alias, became an object.
function f1(x, y) { return (x & 0xffff) * (y & 0x7fff); }
function f2(x, y) { return (x & 0xffff) * (y & 0x8000); }
function f3(x, y) { return (x & 0xffff) * ((y & 0xffff) + 1); }
function f4(x, y) { return (x >> 16) * (y >> 16); }
function f5(x, y) { return ((x & 0x3fffffff) + (y & 0x3fffffff)) + 1; }
function f6(x, y) { return ((x & 0x3fffffff) + (y & 0x3fffffff)) + 2; }
function f7(x, y) { return (x >> 1) - (y >> 1); }
function f8(x, y) { return ((x & 1) << 31) - 1; }
function f9(x, y) { return ((x & 0xffff) << 15) + (y & 0x7fff); }
function f10(x, y) { return ((x >> 31) << 31) - (y & 1); }
function f11(x, y) { return (x >> 15) * (y & 0xffff); }
function f12(x, y) { return (x >> 20) * (-(y & 0x7ff) | 0); }
function f13(x, y) { return ((x & 0x7fff) | (y & 0x4000)) * ((y >> 17) & 0xffff); }
function f14(x, y) { return ((x << 32) & 0xffff) * ((y >> 32) & 0xffff); }
function f15(x, y) { return ((x & 0xffff) << -16) + 0x7fffffff; }
function f16(x, y) { return (x >> 33) * (y >> 33); }
var fs = [f1, f2, f3, f4, f5, f6, f7, f8, f9, f10, f11, f12, f13, f14, f15, f16];
var E = [0, 1, -1, 2, 0x7fff, 0x8000, 0xffff, 0x10000, 0x3fffffff, 0x40000000, 0x7fffffff, -0x7fffffff, (1 << 31), -0x8000, -0x10000, 123456789];
function N(v) { return (v === 0 && 1 / v < 0) ? "-0" : String(v); }
function edges(f, warm) {
  var s = [];
  if (warm) for (var i = 0; i < 100; i++) f(i & 0xff, (i * 3) & 0xff);
  for (var a = 0; a < E.length; a++) for (var b = 0; b < E.length; b++) s.push(N(f(E[a], E[b])));
  return s.join(",");
}
for (var r = 0; r < 2; r++) for (var k = 0; k < fs.length; k++) console.log("f" + (k + 1) + " " + edges(fs[k], r === 0));

function H(s) { var h = 0; for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return h; }
function k1(a, i, b) { var v = a[i]; b[0] = 1; var w = a[i]; return (v | 0) * 10 + (w | 0); }
function k2(a, i) { var v = a[i]; var w = a[i]; return (v | 0) * 10 + (w | 0); }
function wr(a, i) { a[i] = 7; }
function k3(a, i) { var v = a[i]; wr(a, i); var w = a[i]; return v * 10 + w; }
function shrink(a) { a.length = 0; }
function k4(a, i) { var v = a[i]; shrink(a); var w = a[i]; return String(v) + ":" + String(w); }
function k5(a, i, o) { var v = a[i]; var g = o.g; var w = a[i]; return (v | 0) * 10 + (w | 0) + g; }
function k6(a, i) { var v = a[i]; a[i] = v + 1; return a[i]; }
function k7(a, b, i) { var v = a[i]; b[i] = {x: 1}; a[i] = v + 1; return a[i] + typeof b[i]; }
function am(xs, i, x, ws, j, c, n) {
  var xl = x & 0x3fff, xh = x >> 14;
  while (--n >= 0) {
    var l = xs[i] & 0x3fff;
    var h = xs[i++] >> 14;
    var m = xh * l + h * xl;
    l = xl * l + ((m & 0x3fff) << 14) + ws[j] + c;
    c = (l >> 28) + (m >> 14) + xh * h;
    ws[j++] = l & 0xfffffff;
  }
  return c;
}
function elements() {
  var out = [];
  var xs = [], ws = [];
  for (var k = 0; k < 24; k++) { xs.push((k * 7919) & 0xfffffff); ws.push(k & 7); }
  for (var r = 0; r < 200; r++) {
    var a = [1, 2, 3, 4, 5, 6, 7, 8], b = [0];
    out.push(k1(a, r & 7, b), k2(a, r & 7), k3([1, 2, 3, 4], r & 3), k4([5, 6, 7], r % 3));
    var o = {get g() { a[r & 7] = 100; return 1; }};
    out.push(k5(a, r & 7, r > 150 ? o : {g: 2}), k6(a, r & 7));
    var c = [1, 2, 3];
    out.push(k7(c, r > 120 ? c : [4, 5, 6], r % 3));
    if (r === 160) Object.defineProperty(Array.prototype, "3", {get: function () { this[3] = 55; return 9; }, configurable: true});
    if (r > 160) out.push(k1([1, 2, 3, , 5, 6, 7, 8], 3, b), k2([1, 2, 3, , 5], 3));
    if (r === 100) ws = xs;
    if (r === 150) xs[5] = {id: 1};
    if (r === 170) xs[5] = -1;
    if (r === 180) xs[6] = 0x7fffffff;
    out.push(am(xs, r & 3, (r * 40503) & 0xfffffff, ws, (r >> 2) & 3, r & 15, 16));
  }
  delete Array.prototype[3];
  return H(out.join(",")) + " " + ws.join(",");
}
for (var t = 0; t < 3; t++) console.log(elements());
