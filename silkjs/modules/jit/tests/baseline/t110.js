// A branch on whether a field read is null (x64_opt.nullDispatch): the `to.optref` of the read
// and its `is.null` go into the branch, which tests the tag: an Object goes one way, null the
// other, anything else leaves. Here as `=== null` and `!== null` on fields of array elements
// in loops, with values passed to the join on both edges, and with a field that later holds a
// number, a string, undefined and a function, which take the exit. The list walks read the
// `to.optref` again, so they keep it.
function Node(v, next) { this.v = v; this.next = next; }
function list(n) {
  var head = null;
  for (var i = n; i > 0; i--) head = new Node(i, head);
  return head;
}
function count(head) {
  var n = 0, t = head;
  while (t !== null) { n++; t = t.next; }
  return n;
}
function last(head) {
  var t = head;
  for (;;) {
    var nx = t.next;
    if (nx === null) return t.v;
    t = nx;
  }
}
function nulls(arr, n) {
  var c = 0;
  for (var i = 0; i < n; i++) { if (arr[i].next === null) c++; }
  return c;
}
function split(arr, n, k) {
  var s = 0, t = k;
  for (var i = 0; i < n; i++) {
    var o = arr[i];
    if (o.next !== null) { s = s + o.v; t = t + 1; }
    else { s = s - 1; t = t * 3; }
  }
  return s * 16 + (t & 255);
}
function main() {
  var out = [];
  var head = list(10);
  var odd = new Node(5, null);
  var arr = [head, odd, head.next, new Node(7, null)];
  for (var r = 0; r < 300; r++) {
    var u = count(head) + last(head) * 3 + nulls(arr, 4) * 5 + split(arr, 4, r);
    if (r === 120) odd.next = 4;
    if (r === 160) odd.next = "s";
    if (r === 200) odd.next = undefined;
    if (r === 240) odd.next = count;
    if (r === 250) odd.next = null;
    if (r === 270) head.next.next.next = null;
    out.push(u);
  }
  return out;
}
var out = main();
console.log(out[0], out[120], out[161], out[201], out[241], out[271], out[out.length - 1], out.join(",").length);
