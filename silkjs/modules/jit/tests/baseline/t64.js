// `new` from register-backend code: constructors with baseline code (their arguments, which
// the engine may move into the object, carry a count of their own), constructors that return
// an object, natives, a constructor that throws, something that is no constructor, and
// new.target.
function Point(x, y) { this.x = x; this.y = y; this.name = "p" + x; }
function Wrap(o) { this.o = o; this.s = o.name; }
function Other(x) { return { other: x }; }
function Fails(x) { if (x === 13) throw new TypeError("thirteen"); this.x = x; }
function Target() { this.t = new.target === Target ? 1 : 2; }
function build(i) {
  var p = new Point(i, i + 1);
  var w = new Wrap(p);
  var o = new Other(i);
  var arr = new Array(3);
  var d = new Date(0);
  var t = new Target();
  return p.x + p.y + w.o.y + w.s.length + o.other + arr.length + d.getTime() + t.t;
}
function failing(i) { try { return new Fails(i).x; } catch (e) { return e.message; } }
function notCtor(f) { try { return new f(); } catch (e) { return e instanceof TypeError ? "type" : "other"; } }
function strings(i) { var s = new String("ab" + i); return s.length + new Error("e" + i).message.length; }
var out = [];
for (var i = 0; i < 300; i++) out.push(build(i));
for (var i = 0; i < 300; i++) out.push(failing(i % 20));
var notCtors = [Math.max, (x) => x, 3, "s", Point];
for (var i = 0; i < 100; i++) { var r = notCtor(notCtors[i % 5]); out.push(typeof r === "object" ? "obj" : r); }
for (var i = 0; i < 300; i++) out.push(strings(i));
print(out.join(","));
