// Calls that a direct path must decline: a subclass with its own exec, RegExp.prototype.exec
// patched part way through, a Symbol.replace of a plain object, and Array.prototype.push replaced
// by a user function while match results are pushed.
class Counting extends RegExp {
  constructor(source, flags) { super(source, flags); this.calls = 0; }
  exec(s) { this.calls++; return super.exec(s); }
}
class Never extends RegExp { exec() { return null; } }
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
