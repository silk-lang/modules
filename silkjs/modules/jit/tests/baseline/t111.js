// Tails in their homes (x64_ra.tailsOf): values read by code before a loop and then only by
// the exit records in it (frame slots of every exit) are in their home slots through the
// loop. The loops' checks fail on later turns (an overflow, a field that changes type, an
// element that is not an int32, a call target replaced), so the exits rebuild frames from
// those homes: an object, a string and a double read once, a `value` pair, a block parameter
// joined before the loop, and a value that lives across calls in the loop.
function Box(v) { this.v = v; this.w = v + 1; }
function bump(x) { return x + 1; }
function plain(o, n) {
  var q = o.inner, d = o.ratio * 2, t = o.name;
  var y = (q.a | 0) + (d > 1 ? 1 : 0) + t.length;
  var s = 0;
  for (var i = 0; i < n; i++) { s = s + i * o.step; }
  return s + y;
}
function joined(o, n, k) {
  var p;
  if (k & 1) p = o.inner; else p = o;
  var base = p.a | 0;
  var s = base;
  for (var i = 0; i < n; i++) { s = s + o.arr[i]; }
  return s;
}
function calls(o, n, f) {
  var keep = o.inner, kv = o.ratio;
  var z = keep.a + (kv > 0 ? 2 : 3);
  var s = 0;
  for (var i = 0; i < n; i++) { s = f(s) + i; }
  return s * 4 + z;
}
function main() {
  var out = [];
  var o = { inner: { a: 3 }, ratio: 0.75, name: "abc", step: 2, arr: [1, 2, 3, 4, 5, 6], a: 9 };
  var g = bump;
  for (var r = 0; r < 300; r++) {
    var u = plain(o, 6) + joined(o, 6, r) * 3 + calls(o, 5, g) * 7;
    if (r === 100) o.step = 1e9;
    if (r === 140) o.step = 2;
    if (r === 160) o.arr[3] = 2.5;
    if (r === 200) o.arr[3] = true;
    if (r === 220) o.arr[3] = 4;
    if (r === 240) g = function (x) { return x - 1; };
    if (r === 260) o.inner = { a: 7.5 };
    out.push(u);
  }
  return out;
}
var out = main();
console.log(out[0], out[101], out[161], out[201], out[241], out[261], out[out.length - 1], out.join(",").length);
