// Checks that only test (x64_ra.SHAPE_ALIAS): a `check.array` and a `nonnull.ref` result is
// its operand's word, with no register of its own. The operand is read again after each check
// (other elements of the array, the list node's other fields), across a loop's back
// edge and around calls, and the checks fail on later turns: a non-array, a holey array, a
// list that ends early, so the exits read the operand where the check left it.
function Node(v, next) { this.v = v; this.next = next; this.w = v * 2; }
function list(n) {
  var head = null;
  for (var i = n; i > 0; i--) head = new Node(i, head);
  return head;
}
function walk(head, k) {
  var s = 0, t = head, steps = 0;
  while (t !== null) {
    s = s + t.v + (t.w & k);
    if (t.next !== null) s = s + t.next.v;
    t = t.next;
    steps++;
  }
  return s * 8 + steps;
}
function touch(x) { return x | 0; }
function sumArray(a, n) {
  var s = 0;
  for (var i = 0; i < n; i++) {
    s = s + a[i] + a[0];
    s = s + touch(a[(i + 1) & 1]) + a[n - 1];
  }
  return s + a[1];
}
function pick(a, b, k) {
  var x = (k & 1) ? a : b;
  var y = x[k & 1];
  return y + x[0] + a[0] + b[0];
}
function main() {
  var out = [];
  var nodes = list(12);
  var arr = [1, 2, 3, 4, 5, 6, 7, 8];
  var other = [9, 8, 7];
  for (var r = 0; r < 400; r++) {
    var u = walk(nodes, r);
    u += walk(r % 50 === 49 ? null : nodes, r & 7);
    if (r === 300) nodes.next.next.next = null;
    var a = arr;
    if (r % 97 === 96) a = { length: 3, 0: 1, 1: 2, 2: 3 };
    if (r === 350) { arr = [1, 2, 3]; arr[10] = 4; }
    u += sumArray(a, 3);
    u += pick(arr, other, r);
    out.push(u);
  }
  return out;
}
var out = main();
var last = out.length - 1;
console.log(out[0], out[96], out[300], out[351], out[last], out.join(",").length);
