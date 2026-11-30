// Code compiled for one closure (check.owner): the function reads its own closure's variable
// cells by address. Then the same code runs as other closures of it: one made by the same
// factory with other values, one whose captured variable changes after it is made, one made
// while the variable is still in its frame (not yet detached), and a closure whose cell is
// written by a sibling between calls. Block lexicals keep cells of their own (scopes do not
// hold them), which is what the closure's variable reads go to.
function make(base, step) {
  { let scale = step * 2; let b = base; return function (x) { return (x * scale + b) % 1009; }; }
}
function sum(f, n) { var t = 0; for (var i = 0; i < n; i++) t = (t + f(i)) % 100003; return t; }
var first = make(3, 5), second = make(11, 7);
var total = 0;
for (var r = 0; r < 60; r++) total = (total * 3 + sum(first, 50)) % 1000003;
print(total);
for (var r = 0; r < 60; r++) total = (total * 3 + sum(second, 50) + sum(first, 7)) % 1000003;
print(total);
function counter() {
  { let count = 0, limit = 40;
    let read = function () { return count < limit ? count : -count; };
    let bump = function (k) { count = count + k; };
    return [read, bump]; }
}
var pair = counter(), other = counter();
for (var r = 0; r < 200; r++) { total = (total + pair[0]() * 5 + other[0]()) % 1000003; pair[1](1); if (r % 3 == 0) other[1](2); }
print(total);
function inFrame(n) {
  { let acc = 1;
    let peek = function (x) { return acc + x; };
    let t = 0;
    for (let i = 0; i < n; i++) { t = (t + peek(i)) % 10007; acc = (acc * 3) % 101; }
    return t; }
}
for (var r = 0; r < 40; r++) total = (total * 7 + inFrame(30)) % 1000003;
print(total);
var many = [];
for (var m = 0; m < 12; m++) many.push(make(m, m + 1));
for (var r = 0; r < 30; r++) for (var m = 0; m < many.length; m++) total = (total + sum(many[m], 9)) % 1000003;
print(total);
function late() { { let v; let f = function () { return v === undefined ? 1 : v * 2; }; v = 21; return f; } }
var loops = [];
for (let q = 0; q < 6; q++) loops.push(function (x) { return x * q + 1; });
for (var r = 0; r < 50; r++) for (var m = 0; m < loops.length; m++) total = (total + loops[m](r)) % 1000003;
print(total);
var lf = late();
for (var r = 0; r < 100; r++) total = (total + lf() + first(r)) % 1000003;
print(total);
// instanceof against the constructor a global's cell held when compiled (ssa.KnownCtor): then
// the global changes, the constructor's prototype changes, and it gains its own
// Symbol.hasInstance.
function GPair(a) { this.a = a; }
function Other() {}
var K0 = GPair;
function probe(x) { return x instanceof GPair ? 1 : 0; }
var objs = [new GPair(1), {}, null, 3, 'x', new Other(), Object.create(new GPair(2)), [1]];
function score() { var t = 0; for (var i = 0; i < objs.length; i++) t = t * 2 + probe(objs[i]); return t; }
for (var r = 0; r < 60; r++) total = (total * 3 + score()) % 1000003;
print(total);
GPair = Other;
for (var r = 0; r < 60; r++) total = (total * 3 + score()) % 1000003;
print(total);
GPair = K0;
GPair.prototype = Other.prototype;
for (var r = 0; r < 60; r++) total = (total * 3 + score()) % 1000003;
print(total);
Object.defineProperty(GPair, Symbol.hasInstance, { value: function (x) { return x === 3; } });
for (var r = 0; r < 60; r++) total = (total * 3 + score()) % 1000003;
print(total);
