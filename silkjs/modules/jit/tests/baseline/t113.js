// Products whose sign of zero nothing reads (ssa_zero): an int32 product of a zero and a
// negative number is -0 in the interpreter. Where only bitwise operators, shifts,
// comparisons, indexes or a sum with an Int read it, the compiled product may be +0. Where
// anything else can read it (a return, a division, Object.is, a store, a sum with a double, a
// local the frame keeps), it must stay -0. Each function loops, so that the optimizer takes it,
// and runs warm on products that are not zero, then on -0 products and on products that
// overflow. Adding a zero never overflows, so the exits that hand a -0 product to the
// interpreter on the operand stack are taken in the stress mode (--jit-opt-stress=3).
var out = [];
function sign(x) { return x === 0 ? (1 / x < 0 ? "-0" : "+0") : String(x); }

// Read only by bitwise operators, shifts, comparisons, an index, or a sum with an Int.
function masked(a, b, n) { var s = 0; for (var i = 0; i < n; i++) s = (s + ((a * b) & 0xff)) | 0; return s; }
function shifted(a, b, c, d, n) { var s = 0; for (var i = 0; i < n; i++) s = (s + ((a * b + c * d) >> 3)) | 0; return s; }
function compared(a, b, n) { var s = 0; for (var i = 0; i < n; i++) s = s + (a * b < 1 ? 1 : 2); return s; }
function indexed(arr, a, b, n) { var s = 0; for (var i = 0; i < n; i++) s = (s + arr[a * b]) | 0; return s; }
function summed(a, b, c, n) { var t = 0; for (var i = 0; i < n; i++) { var s = (c >> 2) + (c >> 30); t = s + a * b; } return t; }
function overflowInt(a, b, c, n) { var r = 0; for (var i = 0; i < n; i++) { var k = c | 0; r = (k + a * b) | 0; } return r; }
// Read by a return, a division, Object.is, a store, a sum with a double, a local.
function returned(a, b, n) { var r = 0; for (var i = 0; i < n; i++) r = a * b; return r; }
function divided(a, b, n) { var r = 0; for (var i = 0; i < n; i++) r = 1 / (a * b); return r; }
function same(a, b, n) { var r = false; for (var i = 0; i < n; i++) r = Object.is(a * b, -0); return r; }
function stored(arr, a, b, n) { for (var i = 0; i < n; i++) arr[i & 1] = a * b; return arr; }
function withDouble(a, b, d, n) { var r = 0; for (var i = 0; i < n; i++) r = d + a * b; return r; }
function kept(a, b, n) { var o = 0, m = 0; for (var i = 0; i < n; i++) { m = a * b; o = m & 7; } return o + ":" + sign(m); }
function differenceLeft(a, b, z, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b - z) * 1; return r; }
function differenceRight(a, b, n) { var r = 0; for (var i = 0; i < n; i++) r = 5 - a * b; return r; }
// Through a loop's parameter, as am3's c: a sum with an Int, then masked or returned.
function carried(arr, x, n) {
  var c = 0;
  for (var i = 0; i < n; i++) { var h = arr[i] >> 14; c = (c >> 28) + x * h; }
  return c;
}
function carriedMasked(arr, x, n) {
  var c = 0;
  for (var i = 0; i < n; i++) { var h = arr[i] >> 14; c = ((c >> 28) + x * h) & 0xffff; }
  return c;
}
// A product of a product: -0 * 5 is -0.
function twice(a, b, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) * 5; return r; }
function twiceMasked(a, b, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) * 5) | 0; return r; }

var arr = [];
for (var i = 0; i < 64; i++) arr.push((i * 7919 + 13) & 0xfffffff);
var small = [10, 11, 12, 13];
function all(a, b, n) {
  return [masked(a, b, n), shifted(a, b, 7, 9, n), compared(a, b, n), indexed(small, a & 1, b & 1, n), summed(a, b, 40, n),
    overflowInt(a, b, 7, n), returned(a, b, n), divided(a, b, n), same(a, b, n), stored([0, 0], a, b, n).map(sign).join("/"),
    withDouble(a, b, 0.5, n), kept(a, b, n), differenceLeft(a, b, 0, n), differenceRight(a, b, n), twice(a, b, n),
    twiceMasked(a, b, n)].map(sign).join(",");
}
for (var r = 0; r < 200; r++) out.push(all(3, 5, 4));
out.push("warm " + out[out.length - 1]);

// -0 products, either factor zero, and the products that overflow.
out.push(all(0, -5, 4), all(-5, 0, 4), all(0, 5, 4), all(65536, 65536, 4), all(-65536, 65536, 4), all(0, -5, 0));
// Through a carried parameter: x negative and h zero.
var zeros = []; for (i = 0; i < 64; i++) zeros.push(i & 0x3fff);
out.push(sign(carried(zeros, -3, 40)), sign(carried(zeros, 3, 40)), sign(carried(arr, -3, 0)), sign(carriedMasked(zeros, -3, 40)));
out.push(sign(carried(arr, 65536, 40)), sign(carried(arr, -65536, 40)), sign(carried(arr, 3, 40)));
// The tests the sign reads: a double -0 added to a -0 product, and a -0 product returned.
out.push(sign(withDouble(0, -5, -0, 3)), sign(withDouble(-5, 0, 0, 3)), sign(returned(0, -5, 3)), sign(twice(0, -5, 3)));
print(out.join(" "));

// A product thrown: the catch reads its sign. An exit at the add (o.x a double) leaves the
// sum on the stack, and the bytecode's next step is the throw.
function thrown(a, b, o) {
  for (var i = 0; i < 2; i++) {}
  throw a * b + o.x;
}
for (var r = 0; r < 100; r++) try { thrown(3, 5, { x: 1 }); } catch (e) {}
var caught = [];
try { thrown(0, -5, { x: -0 }); } catch (e) { caught.push(sign(e)); }
try { thrown(0, -5, { x: 0 }); } catch (e) { caught.push(sign(e)); }
try { thrown(3, 5, { x: 0.5 }); } catch (e) { caught.push(sign(e)); }
print("thrown " + caught.join(","));
