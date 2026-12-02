// Held mode's zero stack filling between polls (js_gc.zeroStackFull): optimized loops that
// drop thousands of objects an iteration batch, so the 256-entry stack fills long before the
// next poll. A full stack makes every context poll, and the poll reconciles. Among the dead,
// cells a suspended frame still names (kept in a variable across a call that allocates), cells
// stored again after their count reached zero (revived from the queue), and a weak reference
// whose target dies in a batch. Each result is a checksum over what survived.

function Node(v, next) { this.v = v; this.next = next; }

// Thousands of deaths an iteration: a list built and dropped.
function churn(n) {
  var sum = 0;
  for (var i = 0; i < n; i++) {
    var list = null;
    for (var k = 0; k < 600; k++) list = new Node(k + i, list);
    for (var p = list; p !== null; p = p.next) sum = (sum + p.v) | 0;
  }
  return sum;
}

// A cell held across a call that kills many: the frame names it, so it must survive the
// reconcile the call's deaths ask for.
function burst(m) { var t = null; for (var k = 0; k < m; k++) t = { k: k, prev: t }; return t.k; }
function held(n) {
  var sum = 0;
  for (var i = 0; i < n; i++) {
    var keep = new Node(i, null);
    sum = (sum + burst(700) + keep.v) | 0;
    sum = (sum + keep.v * 3) | 0;
  }
  return sum;
}

// Cells whose count reaches zero and comes back: each is dropped from one slot and stored in
// another before the reconcile, among hundreds of plain deaths.
var box = { a: null, b: null };
function revive(n) {
  var sum = 0;
  for (var i = 0; i < n; i++) {
    box.a = new Node(i, null);
    for (var k = 0; k < 400; k++) { var dead = { k: k }; sum = (sum + dead.k) | 0; }
    var moved = box.a;
    box.a = null;
    box.b = moved;
    sum = (sum + box.b.v) | 0;
  }
  return sum;
}

// A weak reference whose target dies in a batch: deref answers undefined once it is gone, and
// the object while something holds it.
function weak(n) {
  var hits = 0;
  var strong = new Node(7, null);
  var w = typeof WeakRef === "function" ? new WeakRef(strong) : null;
  for (var i = 0; i < n; i++) {
    for (var k = 0; k < 300; k++) { var x = new Node(k, null); hits = (hits + x.v) | 0; }
    if (w !== null && w.deref() === strong) hits = (hits + 1) | 0;
  }
  return hits;
}

var out = [];
for (var r = 0; r < 40; r++) {
  out.push(churn(3), held(3), revive(3), weak(3));
}
print(out.slice(0, 8).join(" "));
print(out.reduce(function (a, b) { return (a + b) | 0; }, 0));
