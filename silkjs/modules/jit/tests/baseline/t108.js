// Counted loops (ssa_counted): a counter's test bounds the turns, and what the loop's induction
// steps and element accesses would test on every turn is proved once in front of the loop. Each
// function runs warm on inputs the proofs hold for, then on inputs where a guard in front fails
// (an index past the end or below zero, a step past 2^31 - 1, no turn left), where the loop
// leaves early, where the arrays are one, hold holes or objects, or where the loop calls,
// stores where it cannot prove, or the arrays change length.
var out = [];

// am3's shape: --n >= 0, two arrays, i and j counting up.
function down(a, b, i, j, n) {
  var s = 0;
  while (--n >= 0) { var x = a[i++]; s = (s + x * 3 + b[j]) | 0; b[j++] = x & 0xff; }
  return s;
}
// do-while forms: > 0, < n, <= n.
function gt(a, n) { var s = 0, i = 0; do { s = (s + a[i]) | 0; i++; } while (--n > 0); return s; }
function lt(a, n) { var s = 0, i = 0; do { s = (s + a[i]) | 0; } while (++i < n); return s; }
function le(a, n) { var s = 0, i = 0; do { s = (s * 31 + a[i]) | 0; } while (++i <= n); return s; }
// A loop that may leave early.
function find(a, n, k) { var i = 0; do { if (a[i] === k) return i; } while (++i < n); return -1; }
// A call in the loop (pushes onto the array it reads) and a store at an index that is no
// induction variable: no access is proved, the steps still are.
function grow(a, n) { var s = 0, i = 0; do { s = (s + a[i]) | 0; if ((i & 7) == 0) a.push(i); } while (++i < n); return s + a.length; }
function scatter(a, b, n) { var s = 0, i = 0; do { s = (s + a[i]) | 0; b[(i * 7) & 15] = i; } while (++i < n); return s; }
// Objects stored and read in a counted loop.
function boxes(a, b, n) { var i = 0; do { b[i] = { v: a[i] }; } while (++i < n); var s = 0; i = 0; do { s = (s + b[i].v) | 0; } while (++i < n); return s; }
// i counting up near 2^31 - 1: its step would pass it.
function high(a, i, n) { var s = 0; do { s = (s + a[i & 15]) | 0; i++; } while (--n > 0); return [s, i]; }

function ints(n, k) { var a = []; for (var i = 0; i < n; i++) a.push((i * k + 3) & 1023); return a; }
var A = ints(64, 7), B = ints(64, 13);
for (var r = 0; r < 400; r++) {
  out.push(down(A, B, 0, 0, 32), gt(A, 20), lt(A, 20), le(A, 20), find(A, 30, A[17]));
  out.push(grow(ints(16, 3), 16), scatter(A, ints(16, 5), 30), boxes(A, new Array(40).fill(null), 40), high(A, 5, 8)[0]);
}
out.push("warm " + out.slice(-9).join(","));

// Guards in front fail.
out.push(down(A, B, 40, 0, 32));          // a's index passes the end on the last turns
out.push(down(A, B, -1, 0, 4));           // a's index below zero
out.push(down(A, B, 0, 60, 8));           // b's index passes the end
out.push(down(A, B, 0, 0, 0));            // no turn at all
out.push(gt(A, 0), gt(A, -3));            // a do-while runs once whatever n is
out.push(lt(A, 70), le(A, 63), le(A, 64)); // past the end
out.push(String(high(A, 2147483640, 20))); // i's step passes 2^31 - 1
out.push(find(A, 64, -1), find(A, 64, A[63]));
// The arrays are one: a store of the loop is a read of the next turn.
var C = ints(64, 11);
out.push(down(C, C, 0, 1, 40), down(C, C, 1, 0, 40));
// Holes in range, and a non-Int element.
var H = ints(64, 9); delete H[10]; H[20] = 1.5;
out.push(lt(H, 30), down(H, B, 0, 0, 30));
// Length changes between calls.
var L = ints(64, 3); out.push(lt(L, 64)); L.length = 10; out.push(lt(L, 64)); L.push(5, 6, 7); out.push(lt(L, 13));
out.push(grow(ints(4, 1), 20), scatter(ints(8, 2), ints(4, 1), 30));
print(out.join(" "));
