// Adopted call results (design 3.1): what a call answers comes back with a count, which the
// caller drops, holding the result without one. Results dropped at once, kept in locals,
// stored into objects and arrays, returned, passed on to other calls, and results that are
// strings, numbers, objects, functions, undefined and BigInts.
function make(i) { return { i: i, s: "m" + i }; }
function str(i) { return "s" + i + "!"; }
function num(i) { return i * 1.5; }
function big(i) { return BigInt(i) * 99999999999n; }
function nothing() { }
function fn(i) { return function () { return i; }; }
function use(i) {
  make(i); str(i); num(i); nothing(); big(i);
  var a = make(i), s = str(i), n = num(i), f = fn(i), z = big(i);
  var holder = { a: a, s: s };
  var list = [a, s, n];
  return holder.a.i + holder.s.length + list[2] + f() + String(z).length + (nothing() === undefined ? 1 : 0) + make(make(i).i).i;
}
function passOn(i) { return str(make(i).s.length) + str(i); }
function returned(i) { return make(i); }
var out = [];
for (var i = 0; i < 300; i++) out.push(use(i));
for (var i = 0; i < 300; i++) out.push(passOn(i));
var keep = [];
for (var i = 0; i < 300; i++) keep.push(returned(i));
var s = 0;
for (var i = 0; i < keep.length; i++) s = s + keep[i].i + keep[i].s.length;
out.push(s);
print(out.join(","));
