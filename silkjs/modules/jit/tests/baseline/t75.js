// The register backend's am3 op set (increment 4), in functions with no call: element reads
// and stores of fast Arrays (Crypto's am3 itself, constant and variable indices, stores that
// put heap values into an array of numbers and drop the last reference to what they
// displace), and double arithmetic (unboxing Ints and Float64s, the four operators, every
// comparison with NaN among the operands, constants such as -0). Each part then meets what
// its guards did not expect: indices out of range, holes, arrays that stop being fast,
// values of other kinds.
function am3(i, x, w, j, c, n) {
  var this_array = this.array; var w_array = w.array;
  var xl = x & 0x3fff, xh = x >> 14;
  while (--n >= 0) {
    var l = this_array[i] & 0x3fff; var h = this_array[i++] >> 14;
    var m = xh * l + h * xl;
    l = xl * l + ((m & 0x3fff) << 14) + w_array[j] + c;
    c = (l >> 28) + (m >> 14) + xh * h;
    w_array[j++] = l & 0xfffffff;
  }
  return c;
}
function sum(a, n) { var s = 0; for (var i = 0; i < n; i++) { s = (s + a[i]) | 0; } return s; }
function ends(a) { return (a[0] + a[2]) | 0; }
function fill(a, v, n) { for (var i = 0; i < n; i++) { a[i] = v; } return a[0]; }
function put(a, i, v) { a[i] = v; return i; }
function dot(a, b, n) { var s = 0.5; for (var i = 0; i < n; i++) { s = s + a[i] * b[i]; } return s; }
function mix(x, y) { var p = x * y - 0.25; var q = x / y; return p + q * -0.5; }
function scale(a, k, n) { for (var i = 0; i < n; i++) { a[i] = a[i] * k + 1.5; } return a[n - 1]; }
function order(x, y) {
  var r = 0;
  if (x < y) r = r + 1;
  if (x <= y) r = r + 2;
  if (x > y) r = r + 4;
  if (x >= y) r = r + 8;
  if (x == y) r = r + 16;
  if (x != y) r = r + 32;
  if (!(x < y)) r = r + 64;
  return r;
}
function flags(x, y) { var a = x < y, b = x == y, c = x != y, d = x >= y; return (a ? 1 : 0) + (b ? 2 : 0) + (c ? 4 : 0) + (d ? 8 : 0); }
function half(v) { return v * 0.5; }
function negZero(v) { var z = -0; return 1 / (v * z); }

var out = [];
var self = { array: [] }, wa = { array: [] };
for (var k = 0; k < 40; k++) { self.array.push((k * 7919) & 0xfffffff); wa.array.push((k * 104729) & 0xfffffff); }
for (var r = 0; r < 60; r++) out.push(am3.call(self, r % 7, 0x3fff + r * 131, wa, r % 5, r & 3, 30));
out.push(wa.array.join(":"));
var ints = [1, 2, 3, 4, 5, 6, 7, 8];
for (var r = 0; r < 100; r++) out.push(sum(ints, 8), ends(ints));
var nums = [0, 0, 0, 0];
for (var r = 0; r < 100; r++) out.push(fill(nums, r, 4));
var cells = [1, 2, 3];
for (var r = 0; r < 100; r++) put(cells, r % 3, r);
var fa = [1.5, 2.25, -3, 4], fb = [0.5, 1, 2, 0.125];
for (var r = 0; r < 100; r++) out.push(dot(fa, fb, 4), mix(r + 0.5, 3), mix(r, 4));
var sc = [1, 2, 3.5, 4];
for (var r = 0; r < 50; r++) out.push(scale(sc, 0.5, 4));
var vs = [1, 2.5, -0, 0, NaN, Infinity, -Infinity, 3];
for (var r = 0; r < 64; r++) out.push(order(vs[r & 7], vs[(r >> 3) & 7]), flags(vs[r & 7], vs[(r >> 3) & 7]));
for (var r = 0; r < 100; r++) out.push(half(r), half(r + 0.5), negZero(r + 1));

// What the guards did not expect.
out.push(sum(ints, 9), sum([1, 2, , 4], 4), sum([1, "2", 3], 3), sum([1.5, 2, 3], 3));
out.push(ends([1]), ends([1, 2]), ends({ 0: 4, 2: 5 }), ends("abc"));
var heap = [1, 2, 3, 4];
var o = { name: "o" };
for (var r = 0; r < 100; r++) put(heap, r & 3, r);
put(heap, 2, o);
out.push(heap.indexOf(o), heap.lastIndexOf(o), heap.includes(o));
put(heap, 1, "s" + out.length);
put(heap, 1, "t" + out.length);
put(heap, 2, 7);
out.push(heap.join("/"), heap.indexOf(o));
var objs = [{ v: 1 }, { v: 2 }, { v: 3 }];
for (var r = 0; r < 100; r++) put(objs, r % 3, { v: r });
out.push(objs.map(function (x) { return x.v; }).join("/"));
out.push(put(cells, 3, 9), put(cells, -1, 9), cells.length, cells.join("/"));
var slow = [1, 2, 3, 4];
slow[100] = 5;
out.push(sum(slow, 4), fill(slow, 3, 4));
var frozen = Object.freeze([1, 2, 3]);
try { out.push(fill(frozen, 9, 3)); } catch (e) { out.push("frozen"); }
out.push(frozen.join("/"));
out.push(dot([1, "2"], [3, 4], 2), dot([1, 2], [3], 2), mix("3", 2), mix(true, 2), half({}), negZero(-1));
out.push(order("a", "b"), order(1, "1"), order(undefined, 1), flags(null, 0));
print(out.join(","));
