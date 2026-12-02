// Counted loops (ssa_counted), the turn count of every comparison form: each form counts up
// or down by one, tests the stepped counter (or the old one, which the pass leaves alone)
// with <, <=, > or >= on the true or the false edge, in do-while, for, while and
// while (true) shapes. Each (form, input) pair gets its own copy of the kernel (new
// Function), warmed on inputs the proofs hold for and then run once on one that is not:
// the last index at the end of the array or one past it, a start below zero or past the
// end, no turn at all, a second variable that passes the end, a step past 2^31 - 1 or below
// -2^31, the arrays one array. The cap c (stepping by two) ends every loop after 300 turns.
var out = [];
var FORMS = [
  ["do {", "} while (++i < n);", 1],
  ["do {", "} while (++i <= n);", 1],
  ["do {", "} while (--i > n);", -1],
  ["do {", "} while (--i >= n);", -1],
  ["do {", "i++; } while (i < n);", 1],
  ["do {", "} while (n > ++i);", 1],
  ["do {", "} while (!(++i >= n));", 1],
  ["for (; i < n; i++) {", "}", 1],
  ["for (; i <= n; i++) {", "}", 1],
  ["for (; i > n; i--) {", "}", -1],
  ["for (; i >= n; i--) {", "}", -1],
  ["while (++i < n) {", "}", 1],
  ["while (true) {", "if (++i >= n) break; }", 1],
  ["while (true) {", "if (--i < n) break; }", -1],
  ["while (--n >= 0) {", "i++; }", 0],
  ["while (--n > 0) {", "i++; }", 0],
  ["while (n-- > 0) {", "i++; }", 0]
];
function body(head, tail, dir) {
  var j = dir < 0 ? "j--;" : "j++;";
  return "var s = 0, i = s0, j = j0, c = 0; " + head +
    " if ((c = c + 2) > 600) break; s = (s * 3 + a[i]) | 0; b[j] = (s + i) & 1023; " + j + " " + tail +
    " return [s, i, j, n, b[3]];";
}
function ints(n, k) { var a = []; for (var q = 0; q < n; q++) a.push((q * k + 3) & 1023); return a; }
// The inputs, as [s0, n, j0, a length, b length, one array], for a form counting up (dir 1),
// down (-1), or by n with i stepping up in the body (0). The first is the warm input.
function inputs(dir) {
  var M = 2147483647, m = -2147483648;
  if (dir > 0) return [[2, 20, 30, 64, 64, 0], [2, 63, 30, 64, 100, 0], [2, 64, 30, 64, 100, 0], [2, 65, 30, 64, 100, 0],
    [-1, 20, 30, 64, 64, 0], [64, 70, 30, 64, 64, 0], [5, 5, 30, 64, 64, 0], [5, 4, 30, 64, 64, 0], [5, -100, 30, 64, 64, 0],
    [2, 20, 50, 64, 64, 0], [2, 20, 45, 64, 64, 0], [M - 3, M, 30, 64, 64, 0], [M - 1, M, 30, 64, 64, 0], [M, M, 30, 64, 64, 0],
    [m, m + 5, 30, 64, 64, 0], [2, 20, 0, 64, 64, 1], [2, 20, 3, 64, 64, 1], [0, 1, 30, 64, 64, 0], [0, 0, 30, 1, 64, 0]];
  if (dir < 0) return [[40, 20, 50, 64, 64, 0], [63, 0, 50, 64, 64, 0], [63, -1, 50, 64, 64, 0], [64, 10, 50, 64, 64, 0],
    [40, -1, 50, 64, 64, 0], [40, 40, 50, 64, 64, 0], [40, 41, 50, 64, 64, 0], [40, 100, 50, 64, 64, 0], [40, 20, 15, 64, 64, 0],
    [40, 20, 21, 64, 64, 0], [m + 3, m, 50, 64, 64, 0], [m + 1, m, 50, 64, 64, 0], [m, m, 50, 64, 64, 0], [M, M - 5, 50, 64, 64, 0],
    [40, 20, 50, 64, 64, 1], [40, 20, 41, 64, 64, 1], [1, 0, 50, 64, 64, 0], [0, 0, 50, 1, 64, 0]];
  return [[2, 20, 30, 64, 64, 0], [44, 20, 30, 64, 64, 0], [45, 20, 30, 64, 64, 0], [2, 0, 30, 64, 64, 0], [2, -5, 30, 64, 64, 0],
    [2, 1, 30, 64, 64, 0], [-1, 20, 30, 64, 64, 0], [2, 20, 44, 64, 64, 0], [2, 20, 45, 64, 64, 0], [M - 10, 20, 30, 64, 64, 0],
    [2, M, 30, 64, 64, 0], [2, m, 30, 64, 64, 0], [2, 20, 0, 64, 64, 1], [2, 20, 3, 64, 64, 1], [0, 64, 0, 64, 64, 0], [0, 65, 0, 64, 64, 0]];
}
function call(f, input) {
  var a = ints(input[3], 7), b = input[5] ? a : ints(input[4], 13);
  var r;
  try { r = f(a, b, input[0], input[1], input[2]); } catch (e) { r = "E" + e.constructor.name; }
  return String(r) + "/" + b.length + "/" + a.length + ":" + a[0] + ":" + a[a.length - 1];
}
for (var k = 0; k < FORMS.length; k++) {
  var form = FORMS[k], all = inputs(form[2]), text = body(form[0], form[1], form[2]);
  var line = [];
  for (var e = 0; e < all.length; e++) {
    var f = new Function("a", "b", "s0", "n", "j0", text);
    var warm = "";
    for (var w = 0; w < 30; w++) warm = call(f, all[0]);
    line.push(e == 0 ? warm : call(f, all[e]));
    // The same copy on the warm input again, after it left (or not).
    line.push(call(f, all[0]) == warm ? "=" : "!" + call(f, all[0]));
  }
  out.push(k + ": " + line.join(" "));
}
print(out.join("\n"));
