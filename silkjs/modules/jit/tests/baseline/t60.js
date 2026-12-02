// Exits at every guard of a loop that calls, with values of each representation live across
// the calls (an Int, a bool, a double, an object, a nullable object, a value of any type):
// after a warm-up, each guard meets what it did not expect in turn, at a call's exit and at
// the guards after a call, where the values are back in their registers.
function step(x) { return x + 1; }
function body(o, n, k) {
  var count = 0, flag = false, d = 0.5, obj = o, opt = o.next, any = o.v;
  for (var i = 0; i < n; i++) {
    count = step(count);
    flag = !flag;
    d = d * 1.25 + step(i) / 4;
    any = step(any);
    if (opt != null) count = count + opt.v;
    count = count + obj.v + k.k;
  }
  return count + (flag ? 1000 : 0) + Math.floor(d) + String(any).length + (opt == null ? 7 : opt.v);
}
var out = [];
var p = { v: 1, next: null };
var q = { v: 2, next: p };
for (var i = 0; i < 300; i++) out.push(body(i & 1 ? p : q, 10, { k: i }));
// Now each guard sees something new.
out.push(body(p, 10, { k: 1.5 }));
out.push(body(p, 10, { k: "s" }));
out.push(body({ v: "x", next: null }, 3, { k: 1 }));
out.push(body({ v: 1, next: { v: 2.5 } }, 3, { k: 1 }));
out.push(body({ v: 1, next: undefined }, 3, { k: 1 }));
out.push(body({ v: 2147483647, next: null }, 3, { k: 1 }));
var odd = { v: 1, next: q };
out.push(body(odd, 3, { k: 1 }));
step = function (x) { return x + "1"; };
out.push(body(p, 3, { k: 2 }));
print(out.join(","));
