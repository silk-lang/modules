// A guard on a loop's entry edge exits with the loop header's state as that edge carries it.
// Here x ends each turn as a, the value y holds all along without a parameter of its own, and
// edge unboxing gave x's parameter an unbox of a: compared by value the two looked unrelated,
// so the exit of the unbox hoisted in front of the loop wrote a into x. When the loop does
// not run, x must still be 7 (found by the differential's deadlocals flavour).
function P(x, y) { this.x = x; this.y = y; }
function f(a, b) {
  let x = 7;
  let y = a;
  let z = 0;
  for (let i = 0; i < (b & 7); i = i + 1) {
    x = z - y;
    z = (z + x) & 0xffff;
    x = a;
  }
  return (x ^ y) + z;
}
var out = [];
for (var i = 0; i < 300; i++) out.push(f(new P(i, i + 1), i));
for (var j = 0; j < 40; j++) out.push(f(j * 3, j));
out.push(f("s", 3), f(2.5, 9), f(null, 0));
print(out.join(","));
