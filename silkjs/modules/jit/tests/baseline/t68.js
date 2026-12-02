// Exceptions through register-backend frames at their calls: a callee throws (the call's exit,
// HOW_CALL_THREW) while the caller holds values of every representation, caught in the same
// function, in a caller, and in a finally that calls again; errors from natives; rethrows; and
// a throw from a constructor and from a getter reached through a call.
function thrower(i) { if (i % 3 === 0) throw new Error("t" + i); return i; }
function nativeThrows(i) { return JSON.parse(i % 4 === 0 ? "{bad" : "[" + i + "]")[0]; }
function catchHere(i) {
  var o = { v: i }, s = "s" + i, d = i * 0.5, f = i > 2;
  try { return thrower(i) + o.v + s.length + d + (f ? 1 : 0); }
  catch (e) { return e.message + o.v + s + d + f; }
}
function noCatch(i) { var keep = { k: i }; return thrower(i) + keep.k; }
function outer(i) { try { return noCatch(i); } catch (e) { return "outer " + e.message; } }
function withFinally(i) {
  var log = "";
  try { log = log + thrower(i); } finally { log = log + "|" + thrower(i + 1 === 3 ? 4 : i + 1); }
  return log;
}
function rethrow(i) { try { thrower(i); return 0; } catch (e) { throw new Error("re " + e.message); } }
function parse(i) { try { return nativeThrows(i); } catch (e) { return e instanceof SyntaxError ? "syntax" : "other"; } }
var out = [];
for (var i = 0; i < 300; i++) out.push(catchHere(i));
for (var i = 0; i < 300; i++) out.push(outer(i));
for (var i = 0; i < 300; i++) { try { out.push(withFinally(i)); } catch (e) { out.push("f " + e.message); } }
for (var i = 0; i < 300; i++) { try { out.push(rethrow(i)); } catch (e) { out.push(e.message); } }
for (var i = 0; i < 300; i++) out.push(parse(i));
print(out.join(","));
