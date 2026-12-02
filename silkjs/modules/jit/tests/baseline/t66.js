// Calls to natives and through call stubs that decline or retarget: methods of strings and
// arrays, Math, f.call and f.apply, bound functions, calls of what is no function, arguments
// of every representation boxed into the outgoing cells (Ints, booleans, doubles, objects,
// null and objects, strings), and a callee that writes its arguments and reads `arguments`.
function args3(a, b, c) { return typeof a + typeof b + typeof c; }
function writes(a, b) { a = b + 1; arguments[1] = "w"; return a + ":" + b + ":" + arguments.length; }
function many(i, s, o) {
  var flag = i > 3;
  var d = i / 3;
  var opt = (i & 1) ? o : null;
  return args3(i, flag, d) + args3(o, opt, s) + s.charCodeAt(0) + s.indexOf("b") + Math.max(i, 3, d)
    + [i, 2].indexOf(2) + args3.call(o, 1, 2, 3) + args3.apply(null, [s, d]) + writes(i, s);
}
function notFn(f) { try { return f(1); } catch (e) { return e instanceof TypeError ? "T" : "?"; } }
var bound = args3.bind(null, 1);
function viaBound(i) { return bound(i, "x"); }
var out = [];
var o = { n: 1 };
for (var i = 0; i < 300; i++) out.push(many(i, "ab" + i, o));
var callees = [Math.abs, function (x) { return x + 1; }, null, undefined, 3, "f", o, bound];
for (var i = 0; i < 400; i++) out.push(notFn(callees[i % 8]));
for (var i = 0; i < 300; i++) out.push(viaBound(i));
print(out.join(","));
