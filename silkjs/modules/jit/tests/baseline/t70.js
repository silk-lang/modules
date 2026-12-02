// Prototype watches as code dependencies (increment F2). A known method read takes its method
// by the receiver's shape and does not test the watch of the prototypes it reads through: the
// code depends on them, and a change to one invalidates it. Each part warms a loop of known
// reads, then changes a prototype from somewhere the loop does not see it happen: a callee, a
// method the read itself called, a getter, a valueOf, the loop's own store, a prototype two
// levels up, a shadowing property on the middle one, a prototype swapped under the receivers.
// Every read after the change must see it.
function Shape(n) { this.n = n; }
Shape.prototype.area = function () { return this.n; };
Shape.prototype.name = function () { return "shape"; };
function Square(n) { this.n = n; }
Square.prototype = Object.create(Shape.prototype);
Square.prototype.constructor = Square;
Square.prototype.side = function () { return this.n * 2; };

var out = [];
function note(v) { out.push(String(v)); }

// 1. A callee replaces the method.
var change1 = -1;
function maybe1(i) { if (i === change1) Shape.prototype.area = function () { return -this.n; }; }
function loop1(o, k) {
  var s = 0;
  for (var i = 0; i < k; i++) { s += o.area(); maybe1(i); s += o.area(); }
  return s;
}
var a = new Shape(3);
for (var r = 0; r < 60; r++) loop1(a, 50);
change1 = 7;
note(loop1(a, 20));
change1 = -1;
note(loop1(a, 5));

// 2. The method the read called changes its own prototype.
Shape.prototype.tick = function () { if (this.n === 99) Shape.prototype.tick = function () { return 1000; }; return 1; };
function loop2(xs) {
  var s = 0;
  for (var i = 0; i < xs.length; i++) s += xs[i].tick() + xs[i].tick();
  return s;
}
var xs = [];
for (var i = 0; i < 30; i++) xs.push(new Shape(i));
for (var r = 0; r < 80; r++) loop2(xs);
xs[10] = new Shape(99);
note(loop2(xs));
note(loop2(xs));

// 3. A getter on another object, read between two known reads, adds a property to the
// prototype (its shape changes, a store into it).
var trigger = { get flip() { Shape.prototype.name = function () { return "flipped"; }; Shape.prototype.extra = 1; return 0; } };
var quiet = { flip: 0 };
function loop3(o, t) { return o.name() + (t.flip + o.name()); }
var b = new Shape(1);
for (var r = 0; r < 3000; r++) loop3(b, quiet);
note(loop3(b, trigger));
note(loop3(b, quiet));

// 4. valueOf, run by an operator between the reads.
var sneaky = { valueOf: function () { Square.prototype.side = function () { return 7; }; return 1; } };
function loop4(o, v) { return o.side() + (v * 1) + o.side(); }
var sq = new Square(5);
for (var r = 0; r < 3000; r++) loop4(sq, 2);
note(loop4(sq, sneaky));
note(loop4(sq, 2));

// 5. The loop's own store into the prototype.
function loop5(o, k, at) {
  var s = 0;
  for (var i = 0; i < k; i++) {
    s += o.area();
    if (i === at) Shape.prototype.area = function () { return 100; };
  }
  return s;
}
var c = new Shape(4);
Shape.prototype.area = function () { return this.n; };
for (var r = 0; r < 80; r++) loop5(c, 40, -1);
note(loop5(c, 10, 3));
Shape.prototype.area = function () { return this.n; };

// 6. A method two levels up (Square -> Shape); the middle prototype gets a shadowing
// property from a callee.
function shadow(i) { if (i === 4) Square.prototype.name = function () { return "square"; }; }
function loop6(o, k) {
  var s = "";
  for (var i = 0; i < k; i++) { s += o.name()[0]; shadow(i); }
  return s;
}
var sq2 = new Square(2);
for (var r = 0; r < 80; r++) loop6(sq2, 3);
note(loop6(sq2, 8));

// 7. The prototype of the receivers' prototype is swapped by a callee.
function Base() {}
Base.prototype.kind = function () { return "base"; };
function Mid() {}
Mid.prototype = Object.create(Base.prototype);
var other = { kind: function () { return "other"; } };
var swapAt = -1;
function swap(i) { if (i === swapAt) Object.setPrototypeOf(Mid.prototype, other); }
function loop7(o, k) {
  var s = "";
  for (var i = 0; i < k; i++) { s += o.kind()[0]; swap(i); }
  return s;
}
var m = new Mid();
for (var r = 0; r < 80; r++) loop7(m, 5);
swapAt = 2;
note(loop7(m, 6));

// 8. Deleted, and replaced by a getter, from a callee.
function Thing() {}
Thing.prototype.go = function () { return 1; };
var how = 0;
function mutate(i) {
  if (how === 1 && i === 2) delete Thing.prototype.go;
  if (how === 2 && i === 2) Object.defineProperty(Thing.prototype, "go", { get: function () { return function () { return 5; }; }, configurable: true });
}
function loop8(o, k) {
  var s = 0;
  for (var i = 0; i < k; i++) {
    try { s += o.go(); } catch (e) { s += 1000; }
    mutate(i);
  }
  return s;
}
var t = new Thing();
for (var r = 0; r < 80; r++) loop8(t, 5);
how = 1;
note(loop8(t, 5));
Thing.prototype.go = function () { return 2; };
for (var r = 0; r < 80; r++) loop8(t, 5);
how = 2;
note(loop8(t, 5));

// 9. Several shapes on one site (a dispatch) with one prototype changed by a callee.
function P1() {} P1.prototype.v = function () { return 1; };
function P2() {} P2.prototype.v = function () { return 2; };
function P3() {} P3.prototype.v = function () { return 3; };
var objs = [new P1(), new P2(), new P3()];
var poke = -1;
function maybe9(i) { if (i === poke) P2.prototype.v = function () { return 20; }; }
function loop9(k) {
  var s = 0;
  for (var i = 0; i < k; i++) { s += objs[i % 3].v(); maybe9(i); }
  return s;
}
for (var r = 0; r < 80; r++) loop9(30);
poke = 4;
note(loop9(12));
note(loop9(12));
// 10 to 13: functions with no call, which the register backend takes; their known reads
// rely on the watches, so a prototype changed between two entries must send the next entry
// to baseline code (the entry tests the validity byte the change set), and the next code
// compiled must read the method again.
function Circle(r) { this.r = r; }
Circle.prototype.size = function () { return this.r; };
function Pair(a, b) { this.a = a; this.b = b; }
function total(p) { return p.a.size() + p.b.size(); }
var pair = new Pair(new Circle(2), new Circle(3));
function warm(f, x, n) { var s = 0; for (var i = 0; i < n; i++) s += f(x); return s; }
note(warm(total, pair, 5000));
Circle.prototype.size = function () { return this.r * 10; };
note(total(pair));
note(warm(total, pair, 5000));
Circle.prototype.extra = 1;
note(total(pair));
Circle.prototype.size = function () { return 1; };
note(warm(total, pair, 5000));

function Top() {} Top.prototype.who = function () { return 1; };
function Middle() {} Middle.prototype = Object.create(Top.prototype);
function Leaf() {} Leaf.prototype = Object.create(Middle.prototype);
function Holder(x, y) { this.x = x; this.y = y; }
function whos(h) { return h.x.who() + h.y.who(); }
var holder = new Holder(new Leaf(), new Leaf());
note(warm(whos, holder, 5000));
Middle.prototype.who = function () { return 2; };
note(whos(holder));
note(warm(whos, holder, 5000));
Object.setPrototypeOf(Middle.prototype, { who: function () { return 3; } });
delete Middle.prototype.who;
note(whos(holder));
note(warm(whos, holder, 5000));
Leaf.prototype.who = function () { return 4; };
note(whos(holder));

function Cell(v) { this.v = v; }
Cell.prototype.value = function () { return this.v; };
function Box(c) { this.c = c; }
function unbox(b) { return b.c.value(); }
var box = new Box(new Cell(7));
note(warm(unbox, box, 5000));
Object.defineProperty(Cell.prototype, "value", { get: function () { return function () { return -7; }; }, configurable: true });
note(unbox(box));
note(warm(unbox, box, 5000));
Object.freeze(Cell.prototype);
note(unbox(box));
print(out.join(" "));
