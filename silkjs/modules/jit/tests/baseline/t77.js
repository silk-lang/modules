// Known method reads in register code (the fix before F2). The uncounted form narrows a method
// read's result to a ref before the callee test, and the register backend's known path
// (knownOne, and the shape dispatch knownArms) now sees through that narrowing: it gives the
// ref the target's closure and goes past the test, or straight into the arm. Functions here
// have no call, so the register backend takes them. Each part warms a known read, then meets
// receivers of other shapes, values that are not objects (the read's exit), methods replaced
// on a prototype and methods that are own properties.
function Circle(r) { this.r = r; }
Circle.prototype.size = function () { return this.r; };
function Square(s) { this.s = s; }
Square.prototype.size = function () { return this.s * this.s; };
function Tri(b) { this.b = b; }
Tri.prototype.size = function () { return this.b * 3; };
function Pair(a, b) { this.a = a; this.b = b; }

var out = [];
function note(v) { out.push(String(v)); }
function warm(f, x, n) { var s = 0; for (var i = 0; i < n; i++) s += f(x); return s; }

// One known target.
function one(p) { return p.a.size() + p.b.size(); }
var p1 = new Pair(new Circle(2), new Circle(5));
note(warm(one, p1, 4000));
note(one(new Pair(new Square(3), new Circle(1))));
note(one(new Pair(new Circle(1), { size: function () { return 100; } })));
try { note(one(new Pair(new Circle(1), 7))); } catch (e) { note(e.constructor.name); }
note(warm(one, p1, 4000));

// A shape dispatch: three shapes on one site.
function many(p) { return p.a.size() * 10 + p.b.size(); }
var ps = [new Pair(new Circle(1), new Square(2)), new Pair(new Square(3), new Tri(4)), new Pair(new Tri(5), new Circle(6))];
var s = 0;
for (var r = 0; r < 3000; r++) s += many(ps[r % 3]);
note(s);
note(many(new Pair(new Tri(1), new Tri(1))));
var own = new Circle(9); own.size = function () { return -1; };
note(many(new Pair(own, new Square(1))));
try { note(many(new Pair(null, new Square(1)))); } catch (e) { note(e.constructor.name); }
for (var r = 0; r < 3000; r++) s += many(ps[r % 3]);
note(s);

// The receiver read through the ref afterwards (this in the inlined body).
Circle.prototype.twice = function () { return this.r + this.r; };
function twice(p) { var x = p.a.twice(); return x + p.a.r; }
note(warm(twice, p1, 4000));
Circle.prototype.twice = function () { return 0; };
note(twice(p1));
note(warm(twice, p1, 4000));

// Doubles and strings through the known path.
function Named(n) { this.n = n; }
Named.prototype.label = function () { return "n" + this.n; };
function labels(p) { return p.a.label() + p.b.label(); }
var p2 = new Pair(new Named(1.5), new Named("x"));
var t = "";
for (var r = 0; r < 3000; r++) t = labels(p2);
note(t);
print(out.join(" "));
