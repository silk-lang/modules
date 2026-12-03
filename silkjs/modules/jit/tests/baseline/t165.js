// Element stores that need only the element's address (x64_opt_elements.addressOnly): a
// counted loop reads a[i], proves it an Int with `| 0`, and stores a box of an Int, a bool or a
// double back over it through the Array's storage. Ten values live through each loop besides,
// so the store's one temporary competes for registers. Some rounds make the loop leave in the
// middle: an element that is a double, a string, a hole or an object with valueOf, and a
// second Array that is the first under another name.

function storeInt(a, b, n, x, y) {
  var c0 = x, c1 = y, c2 = x ^ y, c3 = x + 7, c4 = y * 3, c5 = 1, c6 = 2, c7 = 3, xl = x & 0x3fff, xh = y >> 3;
  for (var i = 0; i < n; i++) {
    var v = a[i] | 0;
    var u = b[i] | 0;
    c0 = (c0 + v * xl) | 0; c1 = (c1 ^ (u + xh)) | 0; c2 = (c2 + c0) | 0; c3 = (c3 - c1) | 0;
    c4 = (c4 + (c2 >> 2)) | 0; c5 = (c5 ^ c3) | 0; c6 = (c6 + c4) | 0; c7 = (c7 - c5) | 0;
    a[i] = (v + u + c7) & 0xfffff;
  }
  return (c0 + c1 + c2 + c3 + c4 + c5 + c6 + c7 + xl + xh) | 0;
}

function storeBool(a, b, n, x, y) {
  var c0 = x, c1 = y, c2 = x ^ y, c3 = x + 7, c4 = y * 3, c5 = 1, c6 = 2, c7 = 3, xl = x & 0x3fff, xh = y >> 3;
  for (var i = 0; i < n; i++) {
    var v = a[i] | 0;
    var u = b[i] | 0;
    c0 = (c0 + v * xl) | 0; c1 = (c1 ^ (u + xh)) | 0; c2 = (c2 + c0) | 0; c3 = (c3 - c1) | 0;
    c4 = (c4 + (c2 >> 2)) | 0; c5 = (c5 ^ c3) | 0; c6 = (c6 + c4) | 0; c7 = (c7 - c5) | 0;
    a[i] = v > u;
  }
  return (c0 + c1 + c2 + c3 + c4 + c5 + c6 + c7 + xl + xh) | 0;
}

function storeDouble(a, b, n, x, y) {
  var c0 = x, c1 = y, c2 = x ^ y, c3 = x + 7, c4 = y * 3, c5 = 1, c6 = 2, c7 = 3, xl = x & 0x3fff, xh = y >> 3;
  for (var i = 0; i < n; i++) {
    var v = a[i] | 0;
    var u = b[i] | 0;
    c0 = (c0 + v * xl) | 0; c1 = (c1 ^ (u + xh)) | 0; c2 = (c2 + c0) | 0; c3 = (c3 - c1) | 0;
    c4 = (c4 + (c2 >> 2)) | 0; c5 = (c5 ^ c3) | 0; c6 = (c6 + c4) | 0; c7 = (c7 - c5) | 0;
    a[i] = v * 0.25 + u;
  }
  return (c0 + c1 + c2 + c3 + c4 + c5 + c6 + c7 + xl + xh) | 0;
}

// The value stored is another Array's element, read as an Int.
function copyFrom(a, b, n) {
  var s = 0;
  for (var i = 0; i < n; i++) {
    var v = a[i] | 0;
    s = (s + v) | 0;
    a[i] = b[i] | 0;
  }
  return s;
}

function show(a) {
  var parts = [];
  for (var k = 0; k < a.length; k++) {
    var e = a[k];
    parts.push(typeof e === "boolean" ? (e ? "T" : "F") : typeof e === "object" ? "o" : String(e));
  }
  return parts.join(",");
}

var kinds = [storeInt, storeBool, storeDouble];
var sum = 0;
for (var r = 0; r < 150; r++) {
  var a = [], b = [];
  for (var k = 0; k < 12; k++) { a.push((k * 5 + r) & 63); b.push((k * 3 + 2 * r) & 31); }
  if (r === 70) a[6] = 2.5;
  if (r === 90) a[3] = "7";
  if (r === 100) b[8] = { valueOf: function () { return 4; } };
  if (r === 110) delete a[9];
  var other = r % 9 === 4 ? a : b;
  var got = kinds[r % 3](a, other, 12, r, r * 7);
  sum = (sum + got) | 0;
  if (r % 25 === 0 || r === 70 || r === 71 || r === 72 || r === 90 || r === 100 || r === 110 || r === 112) print(r, got, show(a));
  var c = [], d = [];
  for (var k = 0; k < 10; k++) { c.push(k + r); d.push(r - k); }
  if (r === 120) d[4] = 1.75;
  if (r === 130) c[5] = null;
  got = copyFrom(c, r % 7 === 3 ? c : d, 10);
  sum = (sum + got) | 0;
  if (r % 30 === 0 || r === 120 || r === 130) print(r, got, show(c));
}
print(sum);
