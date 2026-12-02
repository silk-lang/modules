// The BigInt form of t53: a field holding a BigInt (freed at once by engine code, like a
// string) read and held across a call that overwrites the field, then used after it.
function Box(n) { this.n = n; }
function overwrite(b, i) { b.n = BigInt(i); return i; }
function held(b, i) {
  var old = b.n;
  overwrite(b, i);
  return String(old * 3n + b.n);
}
function sumHeld(boxes, k) {
  var s = 0n;
  for (var i = 0; i < boxes.length; i++) {
    var old = boxes[i].n;
    overwrite(boxes[i], k + i);
    s = s + old;
  }
  return String(s);
}
function passAlong(b) { return add(b, b.n); }
function add(b, x) { b.n = null; return String(x + 1n); }
var out = [];
for (var i = 0; i < 300; i++) out.push(held(new Box(BigInt(i) * 12345678901234567890n), i));
var boxes = [];
for (var i = 0; i < 6; i++) boxes.push(new Box(BigInt(i) ** 20n));
for (var k = 0; k < 100; k++) out.push(sumHeld(boxes, k));
for (var i = 0; i < 300; i++) out.push(passAlong(new Box(BigInt(i) << 70n)));
print(out.join(","));
