// Method reads in inlined bodies whose sites the interpreter filled from its own caches
// (the guard study's F4), and the callee tests after known reads (F5): a scheduler-like
// object whose methods are read by task bodies that the optimizer inlines, then every way a
// known read must give way: a replaced method, a method added to a receiver, a prototype
// swapped under the receivers, a receiver of another shape, and a getter in the method's place.
function Sched() { this.count = 0; this.held = 0; }
Sched.prototype.queue = function (v) { this.count += v; return this.count & 1023; };
Sched.prototype.hold = function () { this.held++; return this.held & 7; };
function warm(s) { return s.queue(0) + s.hold(); }
var s0 = new Sched();
warm(s0); warm(s0);
function Task(s, k) { this.s = s; this.k = k; }
Task.prototype.run = function (v) { if (v & 1) return this.s.queue(v + this.k); return this.s.hold(); };
function Other(s) { this.s = s; }
Other.prototype.run = function (v) { return this.s.queue(v) + this.s.hold(); };
function drive(t, n) { var r = 0; for (var i = 0; i < n; i++) r = (r + t.run(i)) & 0xffff; return r; }
var sched = new Sched();
var t1 = new Task(sched, 3), t2 = new Other(sched);
var total = 0;
for (var i = 0; i < 400; i++) total = (total + drive(i & 1 ? t1 : t2, 20)) & 0xffffff;
print(total, sched.count, sched.held);
// The method replaced on the prototype, then restored.
var saved = Sched.prototype.queue;
Sched.prototype.queue = function (v) { return v * 2; };
total = 0;
for (var i = 0; i < 200; i++) total = (total + drive(t1, 20)) & 0xffffff;
print(total);
Sched.prototype.queue = saved;
for (var i = 0; i < 200; i++) total = (total + drive(t1, 20)) & 0xffffff;
print(total, sched.count);
// An own method on one receiver: its shape is another.
var odd = new Sched();
odd.hold = function () { return 100; };
var t3 = new Task(odd, 1);
total = 0;
for (var i = 0; i < 300; i++) total = (total + drive(i % 3 ? t1 : t3, 20)) & 0xffffff;
print(total, odd.count);
// The receivers' prototype swapped: same constructor, a new method table.
var Alt = { queue: function (v) { return 7; }, hold: function () { return 9; } };
Object.setPrototypeOf(sched, Alt);
total = 0;
for (var i = 0; i < 100; i++) total = (total + drive(t1, 20) + drive(t2, 20)) & 0xffffff;
print(total);
Object.setPrototypeOf(sched, Sched.prototype);
// A getter in the method's place.
var gets = 0;
Object.defineProperty(Sched.prototype, "hold", { get: function () { gets++; return function () { return 2; }; }, configurable: true });
total = 0;
for (var i = 0; i < 100; i++) total = (total + drive(t1, 20)) & 0xffffff;
print(total, gets);
