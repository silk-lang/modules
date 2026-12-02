// Known method reads without the exotic-flag test (increment F3). A site that reads a method
// from a watched prototype answers by the receiver's shape alone, so every exotic object that
// can have a shape such a site recorded must read the name as an ordinary object does: a
// String wrapper, an arguments object, a slow or fast Array and a typed array meet sites
// warmed by ordinary objects of the same prototype and the same records. Typed arrays answer
// canonical numeric names themselves (t.NaN is undefined however the prototype defines it),
// so a site whose name is one keeps its tests. A Proxy and a String wrapper whose prototype
// changes hold shapes of their own.
function Point(x) { this.x = x; }
Point.prototype.get = function () { return this.x; };
Point.prototype.name = function () { return "point"; };
function callGet(o) { return o.get(); }
function callName(o) { return o.name(); }

function poly(o) {
  // A dispatch over several shapes (knownArms) on one site.
  return o.name() + ":" + o.name();
}

String.prototype.tag = function () { return "s" + this.length; };
Array.prototype.tag = function () { return "a" + this.length; };
Float64Array.prototype.tag = function () { return "f" + this.length; };
Float64Array.prototype.NaN = function () { return "nan method"; };
Float64Array.prototype["1.5"] = function () { return "one and a half"; };
Float64Array.prototype.Infinity = function () { return "infinity"; };
Point.prototype["7"] = function () { return "seven"; };
function callTag(o) { return o.tag(); }
function callNaN(o) { try { return o.NaN(); } catch (e) { return e.constructor.name; } }
function callHalf(o) { try { return o["1.5"](); } catch (e) { return e.constructor.name; } }
function callInf(o) { try { return o.Infinity(); } catch (e) { return e.constructor.name; } }
function callSeven(o) { try { return o["7"](); } catch (e) { return e.constructor.name; } }

function args() { return arguments; }
function withLength(proto, n) {
  // An ordinary object with the records an arguments object has.
  var o = Object.create(proto);
  Object.defineProperty(o, "length", { value: n, writable: true, enumerable: false, configurable: true });
  return o;
}

var out = [];
function note(v) { out.push(String(v)); }

var points = [];
for (var i = 0; i < 40; i++) points.push(new Point(i));
var total = 0;
for (var r = 0; r < 300; r++) {
  for (var i = 0; i < points.length; i++) total += callGet(points[i]);
}
note(total);

// Exotic receivers of Point's prototype, after the sites saw only Points.
var s = new String("abc");
Object.setPrototypeOf(s, Point.prototype);
s.x = 5;
var a = args(1, 2, 3);
Object.setPrototypeOf(a, Point.prototype);
a.x = 6;
var mapped = (function (p, q) { return arguments; })(7, 8);
Object.setPrototypeOf(mapped, Point.prototype);
mapped.x = 7;
var arr = [1, 2, 3];
Object.setPrototypeOf(arr, Point.prototype);
arr.x = 8;
var slow = [1, 2, 3];
slow[1000] = 4;
delete slow[1000];
Object.setPrototypeOf(slow, Point.prototype);
slow.x = 9;
var t = new Float64Array(3);
Object.setPrototypeOf(t, Point.prototype);
t.x = 10;
var p = new Proxy({ x: 11 }, { get: function (target, key) { if (key === "get") return function () { return "trapped"; }; if (key === "name") return function () { return "proxy name"; }; return target[key]; } });
var receivers = [s, a, mapped, arr, slow, t, p];
for (var r = 0; r < 200; r++) {
  for (var i = 0; i < receivers.length; i++) {
    var v = callGet(receivers[i]);
    if (r === 199) note(v);
  }
  for (var i = 0; i < 4; i++) callGet(points[i]);
}

// Several shapes on one site: Points, then each exotic receiver among them.
var mixed = [new Point(1), withLength(Point.prototype, 2), Object.create(Point.prototype)];
for (var r = 0; r < 300; r++) {
  for (var i = 0; i < mixed.length; i++) poly(mixed[i]);
}
for (var i = 0; i < receivers.length; i++) note(poly(receivers[i]));
note(poly(withLength(Point.prototype, 3)));

// Ordinary objects of the String, Array and Float64Array prototypes warm the sites; then
// the exotic objects of those classes read the same names.
var plainString = Object.create(String.prototype);
Object.defineProperty(plainString, "length", { value: 2, writable: false, enumerable: false, configurable: false });
var plainArray = Object.create(Array.prototype);
plainArray.length = 4;
var plainTyped = Object.create(Float64Array.prototype);
for (var r = 0; r < 300; r++) {
  callTag(plainString); callTag(plainArray);
  callNaN(plainTyped); callHalf(plainTyped); callInf(plainTyped);
  callSeven(points[r % 40]);
}
var typed = new Float64Array(5);
var wrapper = new String("hello");
var array = [1, 2, 3, 4, 5, 6];
var holey = [1, , 3];
for (var r = 0; r < 50; r++) {
  callTag(wrapper); callTag(array); callTag(holey);
  callNaN(typed); callHalf(typed); callInf(typed);
}
note(callTag(wrapper)); note(callTag(array)); note(callTag(holey));
note(callNaN(typed)); note(callHalf(typed)); note(callInf(typed));
note(callNaN(plainTyped)); note(callHalf(plainTyped)); note(callInf(plainTyped));
var argsSeven = args(1, 2, 3, 4, 5, 6, 7, 8);
Object.setPrototypeOf(argsSeven, Point.prototype);
note(callSeven(argsSeven));
var arraySeven = [0, 1, 2, 3, 4, 5, 6, function () { return "own seven"; }];
Object.setPrototypeOf(arraySeven, Point.prototype);
note(callSeven(arraySeven));
note(callSeven(points[3]));

// A prototype that changes under a site that answered by shape.
Point.prototype.name = function () { return "renamed"; };
note(callName(points[0])); note(poly(points[1])); note(poly(s));
print(out.join(" "));
