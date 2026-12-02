// A held object whose cycle is collected during a call: the caller holds an object without a
// count, the callee cuts the last outside reference to the cycle it is part of and makes
// garbage until the cycle collector runs; the caller's stack map holds the object through the
// collection, and the caller reads it and its cycle afterwards.
function Node(v) { this.v = v; this.peer = null; }
function cycle(v) { var a = new Node(v), b = new Node(v + 1); a.peer = b; b.peer = a; return a; }
var root = { c: cycle(0) };
function churn(n) {
  var keep = [];
  for (var i = 0; i < n; i++) {
    var x = cycle(i);
    keep.push(x);
    if (keep.length > 50) keep = [];
  }
  return keep.length;
}
function cut(i) { root.c = cycle(i * 10); return churn(400); }
function held(i) {
  var c = root.c;
  var peer = c.peer;
  var r = cut(i);
  return c.v + c.peer.v + peer.peer.v + (peer.peer === c ? 1 : 0) + r + root.c.v;
}
var out = [];
for (var i = 0; i < 200; i++) out.push(held(i));
print(out.join(","));
