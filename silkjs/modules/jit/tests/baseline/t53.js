// Calls from register-backend code (increment 5b), object form: a field read held across a
// call that overwrites the field with its last count. The caller holds the old object
// without a count (step 1 design 3.1); the frame's stack map holds it while the callee runs
// and the engine drains (H3, H4), and the caller reads it afterwards.
function Box(v) { this.v = v; this.inner = { n: v, tag: "t" + v }; }
function replace(b, i) { b.inner = { n: -i, tag: "r" }; return i; }
function replaceAll(b, i) { b.inner = null; b.v = i; var junk = []; for (var k = 0; k < 8; k++) junk.push({ k: k }); return junk.length; }
function held(b, i) {
  var old = b.inner;
  var r = replace(b, i);
  return old.n + old.tag.length + r + b.inner.n;
}
function heldMany(b, i) {
  var a = b.inner, c = a, d = { x: a };
  var r = replaceAll(b, i);
  return a.n + c.n + d.x.n + r + (b.inner === null ? 1 : 0);
}
function chain(list, i) {
  var s = 0;
  for (var t = list; t !== null; t = t.next) {
    var keep = t.next;
    t.next = (i & 1) ? null : keep;
    s = s + t.v + (keep === null ? 0 : keep.v);
    t.next = keep;
  }
  return s;
}
function N(v, next) { this.v = v; this.next = next; }
var out = [];
for (var i = 0; i < 300; i++) out.push(held(new Box(i), i));
for (var i = 0; i < 300; i++) out.push(heldMany(new Box(i), i));
var list = new N(1, new N(2, new N(3, null)));
for (var i = 0; i < 200; i++) out.push(chain(list, i));
// A box whose field the callee replaces many times while the caller holds each old value.
function churn(b, n) {
  var s = 0;
  for (var i = 0; i < n; i++) { var old = b.inner; replace(b, i); s = (s + old.n) | 0; }
  return s;
}
var b = new Box(5);
for (var i = 0; i < 100; i++) out.push(churn(b, 20));
print(out.join(","));
