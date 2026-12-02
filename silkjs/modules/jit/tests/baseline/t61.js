// Deep recursion with optimized frames suspended at many safepoints: each frame holds objects,
// strings and Ints across its recursive call, the innermost calls churn the heap until drains
// and the cycle collector run with all of them linked, and every frame reads what it held
// afterwards. Then recursion that throws from the bottom through every frame, and one deep
// enough to overflow the native stack.
function T(v, s) { this.v = v; this.s = s; }
function churn() { var a = []; for (var i = 0; i < 50; i++) { var x = { i: i }; x.self = x; a.push(x); } return a.length; }
function deep(n, t) {
  var mine = new T(n, "d" + n);
  var str = "k" + n;
  if (n === 0) return churn() + t.v;
  var r = deep(n - 1, mine);
  return (r + mine.v + str.length + t.s.length + mine.s.length) | 0;
}
function thrower(n) {
  var mine = new T(n, "e" + n);
  if (n === 0) throw new Error("bottom " + mine.s);
  try { return thrower(n - 1) + mine.v; }
  finally { if (mine.v === 5) mine.v = 6; }
}
function catcher(n) {
  try { return thrower(n); } catch (e) { return e.message; }
}
var depth = 0;
function overflow(t) { depth++; return overflow(new T(t.v + 1, t.s)) + t.v; }
var out = [];
for (var i = 0; i < 40; i++) out.push(deep(200, new T(1, "root")));
for (var i = 0; i < 40; i++) out.push(catcher(60));
var caught = "none";
try { overflow(new T(0, "o")); } catch (e) { caught = e instanceof RangeError ? "range" : String(e); }
out.push(caught, depth > 100);
print(out.join(","));
