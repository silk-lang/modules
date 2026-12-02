// Calls and polls inside inlined bodies: a method the optimizer inlines makes a call of its
// own, loops, and throws; the call runs on the inlined body's record (its activation shows
// between the callee's and the function's own), so a stack trace, a throw from the callee and
// a getter that reads the caller see it, and exits taken at the call leave the body part way.
function Acc(v) { this.v = v; }
function helper(x) { return x * 2 + 1; }
function boom(x) { if (x === 7) throw new Error("boom " + x); return x; }
function where() { var s = new Error().stack || ""; return s.split("\n").length > 2 ? 1 : 0; }
Acc.prototype.add = function (x) { this.v = (this.v + helper(x)) | 0; return this.v; };
Acc.prototype.loop = function (n) { var s = 0; for (var i = 0; i < n; i++) s = (s + i) | 0; return s + this.v; };
Acc.prototype.risky = function (x) { return boom(x) + this.v; };
Acc.prototype.trace = function () { return where(); };
Acc.prototype.nested = function (x) { return this.inner(x) + 1; };
Acc.prototype.inner = function (x) { return helper(x) + this.v; };
function drive(a, n) {
  var s = 0;
  for (var i = 0; i < n; i++) {
    s = (s + a.add(i) + a.loop(3) + a.nested(i)) | 0;
  }
  return s;
}
function risky(a, x) { try { return a.risky(x); } catch (e) { return e.message; } }
var out = [];
var a = new Acc(1);
for (var i = 0; i < 300; i++) out.push(drive(a, 5));
for (var i = 0; i < 300; i++) out.push(risky(a, i % 9));
for (var i = 0; i < 100; i++) out.push(a.trace());
helper = function (x) { return "h" + x; };
out.push(drive(new Acc(2), 3));
Acc.prototype.inner = function (x) { return -x; };
out.push(drive(new Acc(3), 3));
print(out.join(","));
