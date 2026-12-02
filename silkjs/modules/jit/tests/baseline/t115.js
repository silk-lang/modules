// Counted loops (ssa_counted) whose element accesses go through an elements pointer loaded
// once in front of the loop: what could change the Array part way. Each kernel warms with
// its hook's branch taken on harmless operands, then meets, inside the loop, a getter, a
// valueOf run by `<` or `==`, a Proxy's traps, or a store of an Array of the loop over the
// other's only reference; the hooks cut the Array, grow it past its storage, or fill it.
// Then: the arrays one array, nested counted loops over one Array, holes and Array.prototype
// elements, and an Array whose last reference goes before or during the loop (with
// --jit-reconcile-every-safepoint every poll frees what no frame holds).
var out = [];
var tgt = null, cut = -1, HK = 0;
function hit() {
  if (tgt === null) return;
  if (HK == 0) tgt.length = 0;
  else if (HK == 1) { for (var q = 0; q < 300; q++) tgt.push(q + 1000); }
  else if (HK == 2) tgt.length = 2;
  else tgt.fill(9);
}
var getter = {}; Object.defineProperty(getter, "g", { get: function () { hit(); return 1; } });
var vo = { valueOf: function () { hit(); return 5; } };
var px = new Proxy({ g: 1 }, { get: function (t, k) { hit(); return 1; } });
function mk(n) { var a = []; for (var k = 0; k < n; k++) a.push(k * 3 + 1); return a; }

function g1(a, n, o) { var s = 0, i = 0; do { s = (s + a[i]) | 0; if (i == cut) s = (s + o.g) | 0; } while (++i < n); return s; }
function g2(a, n, o) { var s = 0, i = 0; do { s = (s + a[i]) | 0; if (i == cut && s < o) s = s + 1; } while (++i < n); return s; }
function g3(a, n, o) { var s = 0, i = 0; do { s = (s + a[i]) | 0; if (i == cut && o == 5) s = s + 1; } while (++i < n); return s; }
function g4(a, n, o) { var s = 0, i = 0; do { a[i] = (a[i] + 1) | 0; if (i == cut) s = (s + o.g) | 0; } while (++i < n); return s + a[n - 1]; }
function g5(a, n, o) { var s = 0, i = n; while (--i >= 0) { s = (s * 3 + a[i]) | 0; if (i == cut) s = (s + o.g) | 0; } return s; }
var kernels = [g1, g2, g3, g4, g5];
var tame = [{ g: 1 }, 3, 5, { g: 1 }, { g: 1 }];
var wild = [[getter, px], [vo, vo], [vo, vo], [getter, px], [getter, px]];
function R(f, a, n, o) { try { return f(a, n, o); } catch (e) { return "E" + e.constructor.name; } }
for (var r = 0; r < 200; r++) { cut = 7; for (var q = 0; q < kernels.length; q++) out.push(R(kernels[q], mk(40), 40, tame[q])); }
for (var q = 0; q < kernels.length; q++) {
  for (var h = 0; h < 4; h++) {
    for (var w = 0; w < wild[q].length; w++) {
      var a = mk(40); tgt = a; HK = h; cut = 7;
      out.push(kernels[q].name + h + w + "=" + R(kernels[q], a, 40, wild[q][w]) + ":" + a.length + ":" + a[5]);
      tgt = null;
    }
  }
}

// One array read and written at two indexes, and nested counted loops over one Array.
function alias(a, b, i, j, n) { var s = 0; while (--n >= 0) { var x = a[i++]; s = (s + x * 3 + b[j]) | 0; b[j++] = x & 0xff; } return s; }
function nest(a, n, m) { var s = 0; for (var q = 0; q < m; q++) { var i = q; do { s = (s + a[i]) | 0; a[i] = (a[i] + q) & 1023; } while (++i < n); } return s; }
for (var r = 0; r < 200; r++) { var C = mk(64); out.push(alias(C, C, 0, 1, 40), alias(C, C, 1, 0, 40), nest(mk(30), 30, 5)); }
var C2 = mk(64); out.push(alias(C2, C2, 20, 0, 44), alias(C2, C2, 21, 0, 44), C2.join(","), nest(mk(30), 30, 31), nest(mk(30), 31, 3));

// Holes and Array.prototype elements met through them.
function sum(a, n) { var s = 0, i = 0; do { var x = a[i]; s = (s + (x === undefined ? 100 : x)) | 0; } while (++i < n); return s; }
function copy(a, b, n) { var i = 0; do { b[i] = a[i]; } while (++i < n); return b.join(","); }
for (var r = 0; r < 200; r++) out.push(sum(mk(10), 10), copy(mk(10), mk(10), 10));
var holed = [[1, , 3, 4, 5, 6, 7, 8, 9, 10], new Array(10), (function () { var a = mk(10); a.length = 12; return a; })(), (function () { var a = []; a[9] = 1; return a; })()];
for (var k = 0; k < holed.length; k++) out.push(sum(holed[k], 10), copy(holed[k], mk(10), 10), copy(mk(10), holed[k], 10));
Array.prototype[1] = 55;
for (var k = 0; k < holed.length; k++) out.push(sum(holed[k], 10), copy(holed[k], mk(10), 10));
delete Array.prototype[1];

// The Array's last reference goes before the loop, or in it by a store over it.
var holder = { arr: null };
function d1(h, n) { var b = h.arr; h.arr = null; var s = 0, i = 0; do { s = (s + b[i]) | 0; } while (++i < n); return s; }
function d2(h, n) { var b = h[0]; var s = 0, i = 0; do { s = (s + b[i]) | 0; h[i] = 0; } while (++i < n); return s; }
function d3(h, n) { var b = h[0]; var i = 0; do { b[i] = i; h[i] = 0; } while (++i < n); return b[n - 1]; }
function d4(h, n) { var b = h.arr; h.arr = null; var s = 0, i = 0; do { s = (s + b[i]) | 0; b[i] = { v: i }; } while (++i < n); return s + b[3].v; }
var total = 0;
for (var r = 0; r < 300; r++) {
  holder.arr = mk(200); total = (total + d1(holder, 200)) | 0;
  var H = mk(200); H[0] = mk(200); total = (total + d2(H, 200)) | 0;
  H = mk(200); H[0] = mk(200); total = (total + d3(H, 200)) | 0;
  holder.arr = mk(200); total = (total + d4(holder, 200)) | 0;
}
out.push(total);
print(out.slice(1000).join(" "));
