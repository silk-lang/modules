// Counted loops the counted-loop pass leaves alone since it takes only loops whose element
// accesses it proves (ssa_counted.provable): a loop with no element access, one whose only
// access has an index that is no induction variable, and one whose store may append. Each
// keeps its overflow tests, so some rounds push an Int step past 2^31. Then stores over an
// Int that need more than the element's address: undefined, null, an object, a string, a
// value read from another Array, into holes, and kinds that change in the middle of a loop.

function count(start, n) { var c = 0; for (var i = start; i < start + n; i++) c = c + 1; return i + ":" + c; }
function climb(n, s) { var j = 2147483640; for (var i = 0; i < n; i++) j = j + s; return j; }
function sink(n) { var j = -2147483640; for (var i = n; i > 0; i--) j = j - 3; return j; }
function gather(a, n) { var s = 0, j = 2147483644; for (var i = 0; i < n; i++) { s = (s + (a[(i * 7) % a.length] | 0)) | 0; j = j + 1; } return s + ":" + j; }
function append(a, n) { var j = 2147483645; for (var i = 0; i < n; i++) { var v = a[i] | 0; a[i + 3] = v + 1; j = j + 1; } return j + ":" + a.length + ":" + a.join(","); }

function over(a, n, kind, other) {
  var s = 0;
  for (var i = 0; i < n; i++) {
    var v = a[i] | 0;
    s = (s + v) | 0;
    if (kind === 0) a[i] = undefined;
    else if (kind === 1) a[i] = null;
    else if (kind === 2) a[i] = { v: v };
    else if (kind === 3) a[i] = "s" + v;
    else if (kind === 4) a[i] = other[i];
    else a[i] = v + 1;
  }
  return s;
}

// The element read is not always an Int: its kind changes at `at`, so the loop leaves there.
function shift(a, n, at) {
  var s = 0;
  for (var i = 0; i < n; i++) {
    var v = a[i];
    s = (s + (v | 0)) | 0;
    a[i] = i === at ? "k" + i : (v | 0) + 1;
  }
  return s;
}

function holes(a, n) { var s = 0; for (var i = 0; i < n; i++) { var v = a[i]; s = (s + (v === undefined ? 100 : v)) | 0; a[i] = i; } return s; }

function show(a) {
  var parts = [];
  for (var k = 0; k < a.length; k++) {
    var e = a[k];
    parts.push(e !== null && typeof e === "object" ? "o" + e.v : String(e));
  }
  return parts.join(",");
}

var sum = 0;
for (var r = 0; r < 120; r++) {
  var line = [count(r === 60 ? 2147483640 : r, 10), climb(r % 4, r === 70 ? 5 : 1), sink(r === 75 ? 3 : 1),
    gather([1, 2, 3, 4, 5], 5 + r % 3), append([1, 2, 3], r % 7 === 2 ? 3 : 0)];
  var a = [];
  for (var k = 0; k < 8; k++) a.push(k * 3 + r);
  var other = [1.5, true, null, "x", { v: 2 }, 7, undefined, 9];
  line.push(over(a, 8, r % 6, other), show(a));
  var b = [1, 2, 3, 4, 5, 6];
  line.push(shift(b, 6, r % 13 === 5 ? 3 : -1), show(b));
  var h = [1, , 3, , 5];
  line.push(holes(h, 5), h.join(","));
  var text = line.join(" ");
  for (var k = 0; k < text.length; k++) sum = (sum * 31 + text.charCodeAt(k)) | 0;
  if (r % 20 === 0 || r === 60 || r === 70 || r === 75 || r === 83 || r === 107) print(r, text);
}
print(sum);
