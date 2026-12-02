// The -0 test of a product and the bytecode after its exits (ssa_zero). A product whose -0
// test goes may be +0 where the interpreter holds -0. Each kernel makes a product, then reads
// a field o.x whose unbox exits when o.x holds a double, which hands the product to the
// interpreter on the operand stack. What the bytecode then does with it decides whether the
// sign shows: bitwise operators, comparisons, an index or typeof hide it; a return, a
// division, Object.is, a store, a negation, a string, Math functions and locals show it.
// Each kernel loops, so that the optimizer takes it, and runs warm on products that are not
// zero, then on -0 products with o.x a double -0, +0, 0.5, a string or missing.
function sign(x) { return typeof x !== "number" ? String(x) : x === 0 ? (1 / x < 0 ? "-0" : "+0") : String(x); }

// The product, then the guard on o.x, with the sum on the stack.
function k1(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) + o.x; return r; }
function k2(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) + o.x) | 0; return r; }
function k3(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = 1 / ((a * b) + o.x); return r; }
function k4(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = Object.is((a * b) + o.x, -0); return r; }
function k5(a, b, o, n) { var p = [1, 1]; for (var i = 0; i < n; i++) p[i & 1] = (a * b) + o.x; return p[0]; }
function k6(a, b, o, n) { var p = { y: 1 }; for (var i = 0; i < n; i++) p.y = (a * b) + o.x; return p.y; }
function k7(a, b, o, n) { var p = [10, 11, 12], s = 0; for (var i = 0; i < n; i++) s = (s + p[(a * b) + o.x]) | 0; return s; }
function k8(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = typeof ((a * b) + o.x); return r; }
function k9(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) + o.x) < 1 ? 1 : 2; return r; }
function k10(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = -((a * b) + o.x); return r; }
function k11(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) - o.x) * 3; return r; }
function k12(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) * o.x) & 7; return r; }
function k13(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = "" + ((a * b) + o.x); return r; }
function k14(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = Math.max((a * b) + o.x, -1); return r; }
function k15(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) + o.x) % 5; return r; }
function k16(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) { switch ((a * b) + o.x) { case 0: r = 1 / ((a * b) + o.x); break; default: r = 7; } } return r; }
function k17(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) + o.x) === 0 ? 5 : 6; return r; }
function k18(a, b, o, n) { var r = [0]; for (var i = 0; i < n; i++) r = [(a * b) + o.x]; return r[0]; }
function k19(a, b, o, n) { var r = {}; for (var i = 0; i < n; i++) r = { v: (a * b) + o.x }; return r.v; }
function k20(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = Math.atan2((a * b) + o.x, -1); return r; }
function k21(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (o.x ? (a * b) : 0) + o.x; return r; }
function k22(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) + o.x) ** 1; return r; }
function k23(a, b, o, n) { var r = 0, t; for (var i = 0; i < n; i++) { t = (a * b) + o.x; r = t | 0; } return t; }
function k24(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = Math.sign((a * b) + o.x); return r; }
function k25(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) + o.x) || 3; return r; }
function k26(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) + o.x) ?? 3; return r; }
function k27(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (o.x, a * b); return r; }
function k28(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = [a * b, o.x][0]; return r; }
function k29(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = String(a * b + o.x); return r; }
function k30(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) + o.x + o.x; return r; }
function k31(a, b, o, n) { var r = 0, t = 0; for (var i = 0; i < n; i++) { t = a * b; r = (t + o.x) >> 1; } return 1 / t; }
function k32(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = Math.min(0, a * b + o.x); return r; }
// A throw whose operand the bitwise or hides.
function k33(a, b, o, n) { for (var i = 0; i < n; i++) {} throw ((a * b) + o.x) | 0; }
// arguments, closures, handlers, compound and chained stores, post_inc, for-in, generators.
function m1(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) { a = a * b; r = (a + o.x) | 0; } return arguments[0]; }
function m2(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b + o.x) & 3; return arguments.length + r; }
function m3(a, b, o, n) { var c = 0; var g = function () { return c; }; for (var i = 0; i < n; i++) c = a * b; return g(); }
function m4(a, b, o, n) { var c = 0; for (var i = 0; i < n; i++) c = a * b; return (function () { return 1 / c; })(); }
function m5(a, b, o, n) { var r = 0; try { for (var i = 0; i < n; i++) r = (a * b) + o.x; } catch (e) { r = e; } return r; }
function m6(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) { try { r = ((a * b) + o.x) | 0; } finally { r = r + 0; } } return r; }
function m7(a, b, o, n) { var q = { f: 0 }; for (var i = 0; i < n; i++) q.f += (a * b) + o.x; return q.f; }
function m8(a, b, o, n) { var q = [0, 0]; for (var i = 0; i < n; i++) q[i & 1] += (a * b) + o.x; return q[0]; }
function m9(a, b, o, n) { var x = 0, y = 0; for (var i = 0; i < n; i++) x = y = (a * b) + o.x; return y; }
function m10(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) { var t = (a * b) + o.x; r = t++; } return r; }
function m11(a, b, o, n) { var r = 0, k; for (var i = 0; i < n; i++) { for (k in { p: 1 }) r = (a * b) + o.x; } return r; }
function m12(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) * (o.x - 1); return r; }
function m13(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) - 0; return r; }
function m14(a, b, o, n) { var r = 0, s = 0; for (var i = 0; i < n; i++) { s = a * b; r = s & 1; } return r; }
function m15(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) + (o.x | 0); return r; }
function m16(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) - (o.x | 0); return r; }
function m17(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (o.x | 0) - (a * b); return r; }
function m18(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) * (o.x | 0); return r; }
function m19(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) * (o.x | 0)) | 0; return r; }
function m20(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = Math.imul(a * b, 3) + (a * b < 0); return r; }
function m21(a, b, o, n) { var r = 0, c = 0; for (var i = 0; i < n; i++) { c = c + a * b; r = c & 1; } return c; }
function m22(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) + (a * b); return r; }
function m23(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) + 0; return r; }
function m24(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = ((a * b) * 65536 * 65536) | 0; return r; }
function* gen(a, b, n) { for (var i = 0; i < n; i++) yield a * b; }
function m25(a, b, o, n) { var r = 0; for (var v of gen(a, b, n)) r = v; return r; }
function m26(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = [1, 2, 3].indexOf(a * b) + (a * b); return r; }
function m27(a, b, o, n) { var r = 0; for (var i = 0; i < n; i++) r = (a * b) ? 1 : 2; return r + (a * b); }
// Around a loop's back edge: masked each time round, then returned.
function m28(a, b, o, n) { var c = 0; for (var i = 0; i < n; i++) c = ((c >> 1) + a * b + (o.x | 0)) | 0; return c; }
function m29(a, b, o, n) { var c = 0; for (var i = 0; i < n; i++) c = (c >> 30) + a * b; return c; }

var all = [k1, k2, k3, k4, k5, k6, k7, k8, k9, k10, k11, k12, k13, k14, k15, k16, k17, k18, k19, k20, k21, k22, k23, k24,
  k25, k26, k27, k28, k29, k30, k31, k32, k33, m1, m2, m3, m4, m5, m6, m7, m8, m9, m10, m11, m12, m13, m14, m15, m16, m17,
  m18, m19, m20, m21, m22, m23, m24, m25, m26, m27, m28, m29];
function run(a, b, o) {
  var res = [];
  for (var j = 0; j < all.length; j++) { try { res.push(sign(all[j](a, b, o, 4))); } catch (e) { res.push("E" + sign(e)); } }
  return res.join(",");
}
var out = [];
var hot = { x: 1 };
for (var r = 0; r < 200; r++) out.push(run(3, 5, hot));
out = ["warm " + out[out.length - 1]];
var negative = { x: 1 }; negative.x = -0;
var zero = { x: 1 }; zero.x = 0;
var half = { x: 1 }; half.x = 0.5;
out.push(run(0, -5, zero), run(0, -5, negative), run(-5, 0, negative), run(0, -5, half), run(0, 5, negative),
  run(65536, 65536, zero), run(-1, 0, { x: -0 }), run(0, -3, { x: "s" }), run(0, -3, { y: 1 }));
print(out.join("\n"));
