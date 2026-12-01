// Constant globals under code dependencies (increment CD, the guard study's F1): methods the
// optimizer inlines read global bindings that hold Ints, which the optimized caller takes for
// constants. Then every way such a binding changes while that code runs or will run again: a
// callee rewrites it between two reads of the caller (the test after the call), an optimized
// writer, a property write and a redefinition through the global object, a getter that the
// caller's own field read runs, a constructor entered after the change, a deletion, and
// recursion that rewrites it under suspended frames.
var MASK = 7;
var BIAS = 100;
var SHIFT = 2;
function Cell(v) { this.v = v; }
Cell.prototype.step = function (x) { return ((x & MASK) << SHIFT) + BIAS + this.v; };
Cell.prototype.low = function (x) { return x & MASK; };
function setBias(b) { BIAS = b; }
function drive(c, n, when, to) {
  var r = 0;
  for (var i = 0; i < n; i++) {
    r = (r + c.step(i)) & 0xfffff;
    if (i === when) {
      // The callee writes BIAS; the read right after it sees the new value.
      setBias(to);
      r = (r + c.step(i) * 3) & 0xfffff;
    }
  }
  return r;
}
var c = new Cell(1);
var total = 0;
for (var k = 0; k < 300; k++) total = (total + drive(c, 30, -1, 0)) & 0xffffff;
print("warm", total);
// The callee rewrites the binding in the middle of a run of the optimized caller.
print("mid", drive(c, 30, 10, 200), BIAS);
// Entries after the change, with the new value and with others.
total = 0;
for (var k = 0; k < 300; k++) total = (total + drive(c, 30, k === 150 ? 5 : -1, 300 + k)) & 0xffffff;
print("after", total, BIAS);

// An optimized writer: a hot function that keeps writing a global another one folded.
var LIMIT = 9;
Cell.prototype.cap = function (x) { return x < LIMIT ? x : LIMIT; };
function capAll(c, n) { var r = 0; for (var i = 0; i < n; i++) r = (r + c.cap(i)) | 0; return r; }
function bump(n) { for (var i = 0; i < n; i++) LIMIT = (LIMIT + 1) & 15; return LIMIT; }
total = 0;
for (var k = 0; k < 200; k++) total = (total + capAll(c, 20)) | 0;
print("cap", total);
for (var k = 0; k < 200; k++) { bump(3); total = (total + capAll(c, 20)) | 0; }
print("bumped", total, LIMIT);

// Through the global object: a property write, then a redefinition.
var SCALE = 3;
Cell.prototype.scale = function (x) { return x * SCALE; };
function scaleAll(c, n) { var r = 0; for (var i = 0; i < n; i++) r = (r + c.scale(i)) | 0; return r; }
total = 0;
for (var k = 0; k < 200; k++) total = (total + scaleAll(c, 20)) | 0;
print("scale", total);
globalThis.SCALE = 5;
print("scale5", scaleAll(c, 20));
Object.defineProperty(globalThis, "SCALE", { value: 7, writable: false });
print("scale7", scaleAll(c, 20));
SCALE = 11; // not writable now: no change
print("scale7again", scaleAll(c, 20), SCALE);

// A getter the caller's own field read runs (its site left optimized code before and is
// stepped since), which rewrites the binding the inlined body reads after it once armed.
var OFFSET = 1;
Cell.prototype.off = function (x) { return x + OFFSET; };
var holder = { plain: 1 };
function readAll(c, h, n) {
  var r = 0;
  for (var i = 0; i < n; i++) { r = (r + h.plain + c.off(i)) | 0; }
  return r;
}
total = 0;
for (var k = 0; k < 200; k++) total = (total + readAll(c, holder, 20)) | 0;
print("plain", total);
var calls = 0, armed = false;
var tricky = {};
Object.defineProperty(tricky, "plain", { get: function () { calls++; if (armed) OFFSET = OFFSET + 1; return 2; } });
for (var k = 0; k < 300; k++) total = (total + readAll(c, k & 1 ? tricky : holder, 20)) | 0;
armed = true;
for (var k = 0; k < 20; k++) total = (total + readAll(c, k & 1 ? tricky : holder, 20)) | 0;
print("getter", total, calls, OFFSET);

// A constructor whose inlined method reads a binding, entered by new after the change.
var START = 4;
Cell.prototype.start = function () { return START + this.v; };
function Box(c) { this.n = c.start(); }
var made = 0;
for (var k = 0; k < 300; k++) made = (made + new Box(c).n) | 0;
print("box", made);
START = 40;
for (var k = 0; k < 10; k++) made = (made + new Box(c).n) | 0;
print("box40", made);

// A binding deleted from the global object (an implicit global is configurable).
TEMP = 6;
Cell.prototype.temp = function () { return TEMP + 1; };
function tempAll(c, n) { var r = 0; for (var i = 0; i < n; i++) r = (r + c.temp()) | 0; return r; }
total = 0;
for (var k = 0; k < 200; k++) total = (total + tempAll(c, 10)) | 0;
print("temp", total);
delete globalThis.TEMP;
try { tempAll(c, 10); print("no throw"); } catch (e) { print("deleted", e instanceof ReferenceError); }
TEMP = 9;
print("temp9", tempAll(c, 10));

// Recursion: the deepest frame rewrites the binding the frames above it folded, once armed.
var DEPTH = 2;
Cell.prototype.depth = function () { return DEPTH; };
function down(c, n, arm) {
  if (n === 0) { if (arm) DEPTH = DEPTH + 10; return 0; }
  var before = c.depth();
  var below = down(c, n - 1, arm);
  return before + below + c.depth();
}
total = 0;
for (var k = 0; k < 100; k++) total = (total + down(c, 6, false)) | 0;
print("down", total);
print("armed", down(c, 6, true), DEPTH, down(c, 6, false));
