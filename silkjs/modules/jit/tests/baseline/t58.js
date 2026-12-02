// A string displaced in a loop with no call: each turn's store drops the last count of the
// string it overwrites, which goes to the deferred list (jitDisplaced) while the frame may
// still hold it; when the list fills, the poll on the back edge reconciles. The frame reads
// every displaced string after its store.
function Box() { this.s = "start"; }
function loop(b, n) {
  var total = 0;
  for (var i = 0; i < n; i++) {
    var old = b.s;
    b.s = "v" + (i & 1023);
    total = (total + old.length + old.charCodeAt(0)) | 0;
  }
  return total;
}
function loopHeld(b, n) {
  var first = b.s;
  for (var i = 0; i < n; i++) b.s = "w" + i;
  return first + ":" + b.s;
}
var out = [];
var b = new Box();
for (var k = 0; k < 40; k++) out.push(loop(b, 3000));
for (var k = 0; k < 40; k++) { b.s = "f" + k; out.push(loopHeld(b, 600)); }
print(out.join(","));
