// The string form of t53: a field read held across a call that overwrites the field, the
// field's string having no other owner. Strings are freed at once by engine code, so the
// caller pins every live tagged value across the call (contract 2.2.2) and the string survives
// until the caller drops its pin after the call.
function Box(s) { this.s = s; this.t = s + "!"; }
function overwrite(b, i) { b.s = "x" + i; b.t = null; return i; }
function held(b, i) {
  var old = b.s;
  var other = b.t;
  overwrite(b, i);
  return old.length + other.length + old.charCodeAt(0) + b.s.length;
}
function concatHeld(b, i) {
  var old = b.s;
  overwrite(b, i);
  return old + "|" + b.s;
}
// A string argument whose only other owner the callee drops: the outgoing cell is pinned.
function drop(b, s) { b.s = null; b.t = null; return s.length + s.charCodeAt(s.length - 1); }
function passAlong(b) { return drop(b, b.s); }
var out = [];
for (var i = 0; i < 300; i++) out.push(held(new Box("abc" + i), i));
for (var i = 0; i < 300; i++) out.push(concatHeld(new Box("q" + (i * 7)), i));
for (var i = 0; i < 300; i++) out.push(passAlong(new Box(String.fromCharCode(65 + (i % 26)) + i)));
// A receiver string: a method call on a string the callee's argument replaces.
function at(b, i) { var s = b.s; return s.charCodeAt(overwrite(b, i) % s.length) + s.length; }
for (var i = 0; i < 300; i++) out.push(at(new Box("long string " + i), i));
print(out.join(","));
