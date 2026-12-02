// Steps (increment 5b): the interpreter runs one instruction on the frame of register-backend
// code (HOW_STEP lends the frame's state to its cells, HOW_STEPPED gives it back): a field
// read that left compiled code before and meets a getter or a primitive, a field store that
// meets a setter or adds a property, an abstract equality that coerces, generic instructions
// with one value and with several (call.result), and steps that throw or end the activation.
function P(x) { this.x = x; }
function read(o) { return o.x; }
function readSum(list) { var s = 0; for (var i = 0; i < list.length; i++) s = s + read(list[i]); return s; }
function write(o, v) { o.x = v; return o.x; }
function eq(a, b) { return (a == b ? 1 : 0) + (a != b ? 2 : 0); }
function own(o, k) { return (k in o ? 1 : 0) + (delete o.zz ? 2 : 0); }
function spread(a) { var [p, q, ...r] = a; return p + q + r.length; }
function keys(o) { var s = ""; for (var k in o) s = s + k; return s; }
function typed(v) { return typeof v + (v instanceof Object ? "o" : "p"); }
var getterCalls = 0;
var withGetter = Object.create({ get x() { getterCalls++; if (getterCalls === 500) throw new Error("getter"); return 3; } });
var withSetter = Object.create({ set x(v) { this.y = v * 2; }, get x() { return this.y; } });
var out = [];
for (var i = 0; i < 300; i++) out.push(readSum([new P(i), new P(1)]));
// The site leaves compiled code, then steps what the helper declines.
for (var i = 0; i < 300; i++) {
  try { out.push(readSum([new P(i), withGetter, "str", 5, new P(2)])); } catch (e) { out.push(e.message); }
}
for (var i = 0; i < 300; i++) out.push(write(i & 1 ? new P(0) : withSetter, i));
for (var i = 0; i < 300; i++) { var o = {}; out.push(write(o, i)); }
var vals = [1, "1", 1.0, null, undefined, { valueOf: function () { return 1; } }, true, "x"];
for (var i = 0; i < 400; i++) out.push(eq(vals[i % 8], vals[(i >> 3) % 8]));
var thrower = { valueOf: function () { throw new Error("coerce"); } };
try { eq(thrower, 1); } catch (e) { out.push(e.message); }
for (var i = 0; i < 300; i++) out.push(own({ a: 1, zz: 2 }, i & 1 ? "a" : "b"));
for (var i = 0; i < 300; i++) out.push(spread([i, 2, 3, 4]));
for (var i = 0; i < 200; i++) out.push(keys({ a: 1, b: 2, c: i }));
for (var i = 0; i < 200; i++) out.push(typed(i & 1 ? i : { i: i }));
print(out.join(","));
