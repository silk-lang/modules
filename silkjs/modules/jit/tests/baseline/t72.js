// A value live into a loop header is live through the whole loop, and in reverse postorder a
// loop's blocks need not end with its last back edge: here the inner loop's body and back
// edge come after the outer loop's back edge. The slot backend's allocator ended the
// interval of the mask 0xfffff (a constant in a callee-saved register, read again after the
// first loop) at the outer back edge, gave its register to the inner loop's values, and the
// second loop masked with whatever t held (found by a field generator in the 5a.0
// verification). Two shapes keep the reads cached, so the slot backend takes f at every
// threshold.
function f(p, q) {
  var s = 0, t = 1, u = 2, n = 3;
  s = ((255 - p.c) + q.a) & 1048575;
  for (var i0 = 0; i0 < (n | 1); i0++) {
    for (var i1 = 0; i1 < (n | 1); i1++) { t = (q.c & (q.o.d | (t ^ q.d))) | 0; }
  }
  for (var i0 = 0; i0 < (n | 1); i0++) {
    if (q.c <= q.e) { u = (((q.d * (q.b & 1048575)) & 1048575) & s) | 0; }
    else { t = ((-1 >> ((((((1 & q.o.a) | 0) * p.c) | 0) & 1048575) & 15)) | 0); }
  }
  return s + t + u;
}
function make(i, other) {
  var o = { a: (i * 3) % 97 - 20, b: (i * 4 + 1) % 97 - 20, c: (i * 5 + 2) % 97 - 20, d: (i * 6 + 3) % 97 - 20,
    e: (i * 7 + 4) % 97 - 20, o: { a: i % 13, d: (i + 3) % 13 } };
  if (other) o.z = 1;
  return o;
}
var out = [];
for (var i = 0; i < 300; i++) out.push(f(make(i, i % 7 === 3), make(i + 1, i % 5 === 1)));
print(out.join(","));
