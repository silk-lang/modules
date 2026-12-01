// A guard on a loop's entry edge exits with the loop header's state as that edge carries it.
// Here x is dead at the header (each turn writes it before reading it) and ends each turn as
// a, the value y holds all along without a parameter of its own: the exit must give y the
// argument, not x's first value.
function f(a, b, n) {
  let x = 87;
  let y = a;
  let z = b;
  for (let i = 0; i < n; i = i + 1) {
    x = (z << 1) + 3;
    z = (z + x) & 0xffff;
    x = a;
  }
  return x + y + z;
}
var out = [];
for (var t = 0; t < 80; t++) out.push(f(t, t * 3, t % 7));
out.push(f(null, 1.5, 3), f("s", 2.5, 2), f(4, undefined, 1), f(undefined, 0.5, 0));
print(out.join(","));
