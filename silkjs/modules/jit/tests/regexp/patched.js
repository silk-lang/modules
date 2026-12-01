// Calls that a direct path must decline: a subclass with its own exec, RegExp.prototype.exec
// patched part way through, a Symbol.replace of a plain object, and Array.prototype.push replaced
// by a user function while match results are pushed.
// The subclasses are constructor functions over Reflect.construct, not class declarations: with a
// class in this script the shell compiled none of its functions at threshold 1 (1 December 2026, a
// tier-up fault of its own), which left every case below in the interpreter.
function Counting(source, flags) {
  var re = Reflect.construct(RegExp, [source, flags], Counting);
  re.calls = 0;
  return re;
}
Counting.prototype = Object.create(RegExp.prototype, { constructor: { value: Counting, writable: true, configurable: true } });
Counting.prototype.exec = function (s) { this.calls++; return RegExp.prototype.exec.call(this, s); };
Object.setPrototypeOf(Counting, RegExp);
function Never(source, flags) { return Reflect.construct(RegExp, [source, flags], Never); }
Never.prototype = Object.create(RegExp.prototype, { constructor: { value: Never, writable: true, configurable: true } });
Never.prototype.exec = function () { return null; };
Object.setPrototypeOf(Never, RegExp);
function use(re, s) {
  re.lastIndex = 0;
  return [re.test(s), s.replace(re, '#'), s.split(re).length, String(s.match(re)), s.search(re)].join(' ');
}
var c = new Counting('a(b)?', 'g');
var n = new Never('a');
var p = /a(b)?/g;
for (var i = 0; i < 20; i++) {
  var s = 'xab ya za' + i;
  print(use(c, s), c.calls);
  print(use(n, s));
  print(use(p, s));
}
var original = RegExp.prototype.exec;
var patchedCalls = 0;
for (var i = 0; i < 40; i++) {
  if (i === 20) RegExp.prototype.exec = function (s) { patchedCalls++; return original.call(this, s); };
  print(i, use(p, 'a ab abb' + i), patchedCalls);
}
RegExp.prototype.exec = original;
var fake = { [Symbol.replace](s, r) { return s + '/' + r; }, [Symbol.split](s) { return [s, s]; } };
for (var i = 0; i < 5; i++) print('abc'.replace(fake, 'x' + i), 'abc'.split(fake).length);
var originalPush = Array.prototype.push;
var pushes = 0;
function collect(s) { var out = []; var m; var re = /\d+/g; while ((m = re.exec(s)) !== null) out.push(m[0]); return out; }
for (var i = 0; i < 30; i++) {
  if (i === 15) Array.prototype.push = function (x) { pushes++; return originalPush.call(this, x + '!'); };
  print(collect('1 22 333 ' + i).join(','), pushes);
}
Array.prototype.push = originalPush;
