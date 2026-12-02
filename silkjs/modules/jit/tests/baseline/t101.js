// A value the code holds without a count across a step, whose last other owner the stepped
// instruction drops (5b verification): a field read that left compiled code before meets a
// getter that overwrites the string, the BigInt and the object the caller read from its own
// object; a field store meets a setter that does the same; an abstract equality's valueOf
// does it too. The cells give the step's lent counts back (HOW_STEPPED) before the pins come
// off, so the pin must still hold the value then: a string or BigInt whose count reached zero
// there was freed at once, and the caller read freed memory.
var P = {
  get g() { this.s = "a" + this.id; this.b = BigInt(this.id) * 3n; this.c = { id: -this.id }; this.v = "v" + this.id; return 1; },
  set g(x) { this.s = "set" + x; this.b = BigInt(x) + 7n; }
};
function plain(i) { var o = { id: i, s: "s" + i, b: BigInt(i) * 1000000000000000000001n, c: { id: i } }; o.g = i; return o; }
function accessor(i) { var o = Object.create(P); o.id = i; o.s = "p" + i; o.b = BigInt(i) - 99999999999999999999n; o.c = { id: i }; return o; }
function len(v) { return typeof v === "string" ? v.length + v.charCodeAt(0) : Number(BigInt.asIntN(20, v)); }
function read(o) {
  var st = o.s, bi = o.b, ob = o.c;
  var x = o.g;
  var y = o.g;
  return x + y + len(st) + len(bi) + ob.id;
}
function write(o, i) {
  var st = o.s, bi = o.b;
  o.g = i;
  return len(st) + len(bi);
}
var holder = { s: null };
var coerce = { valueOf: function () { holder.s = "x" + holder.id; return 1; } };
function equal(h, v) {
  var st = h.s;
  var e = v == 1;
  return (e === true ? 1 : 0) + len(st);
}
var out = [];
for (var i = 0; i < 300; i++) {
  var o = (i % 3) === 0 && i > 100 ? accessor(i) : plain(i);
  out.push(read(o));
  out.push(write((i % 4) === 0 && i > 120 ? accessor(i) : plain(i), i));
  holder.id = i;
  holder.s = "h" + i;
  out.push(equal(holder, i > 150 ? coerce : 1));
}
print(out.join(","));
