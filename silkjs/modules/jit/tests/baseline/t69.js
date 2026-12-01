// Register pressure and spills around calls: a function with more live values than registers
// across several calls (each value stored to its home at its definition and loaded back after
// every call), values that live across a call inside a loop and change place at the back edge,
// doubles across calls, and calls whose results feed the next call's arguments directly.
function id(x) { return x; }
function add(a, b) { return a + b; }
function pressure(i) {
  var a = i + 1, b = i + 2, c = i + 3, d = i + 4, e = i + 5, f = i + 6, g = i + 7, h = i + 8;
  var j = i + 9, k = i + 10, l = i + 11, m = i + 12, n = i + 13, o = { p: i };
  var x = id(a) + id(b);
  var y = add(c, d) + add(e, f);
  var z = id(o).p + add(g, h);
  return a + b + c + d + e + f + g + h + j + k + l + m + n + o.p + x + y + z;
}
function loopCalls(n) {
  var s = 0, t = 1, u = 0.5;
  for (var i = 0; i < n; i++) {
    s = add(s, i);
    t = (t * 3 + id(i)) & 0xffff;
    u = u + id(0.25);
  }
  return s + t + u;
}
function chained(i) { return add(add(id(i), id(i + 1)), add(id(2), add(i, id(3)))); }
var out = [];
for (var i = 0; i < 300; i++) out.push(pressure(i));
for (var i = 0; i < 300; i++) out.push(loopCalls(i % 20));
for (var i = 0; i < 300; i++) out.push(chained(i));
print(out.join(","));
