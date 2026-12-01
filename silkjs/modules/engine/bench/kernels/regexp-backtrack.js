// Patterns that backtrack: alternations, (a|ab)*c, back references, lookahead and lookbehind,
// each tested and executed on 32 short subjects that match, nearly match or do not match.
var UNITS = 5000 * 32 * 8;
var seed = 99;
// Park and Miller's generator: every product stays below 2^53, so each engine computes the same
// exact sequence and the low bits vary as the high bits do.
function next(n) { seed = seed * 48271 % 2147483647; return seed % n; }
function pick(chars, n) { var s = ''; for (var i = 0; i < n; i++) s += chars.charAt(next(chars.length)); return s; }
var patterns = [
  /(a|ab)*c/,
  /^(?:a|b|ab|ba|abb)+$/,
  /(foo|foobar|fooba)baz/,
  /^(\w+)\s+\1\b/,
  /(\w)(\w)\2\1/,
  /(?<=\$)\d+(?=\.\d\d)/,
  /\b(?!the\b)\w+ing\b/,
  /(\w+)@(\w+)\.(?:com|org|net)\b/
];
var subjects = [];
for (var i = 0; i < 32; i++) {
  var kind = i % 8;
  var s;
  if (kind == 0) s = pick('ab', 6 + next(20)) + (next(2) ? 'c' : '');
  else if (kind == 1) s = pick('ab', 4 + next(16)) + (next(4) ? '' : 'x');
  else if (kind == 2) s = pick('xy ', next(6)) + ['foobarbaz', 'foobabaz', 'foobaz', 'foobarbax'][next(4)];
  else if (kind == 3) { var w = pick('abcdef', 2 + next(6)); s = w + ' ' + (next(2) ? w : pick('abcdef', w.length)) + ' tail'; }
  else if (kind == 4) s = pick('abcd', 8 + next(12));
  else if (kind == 5) s = 'total $' + next(10000) + (next(2) ? '.99' : '.9') + ' due';
  else if (kind == 6) s = ['the thing is running', 'nothing', 'sing the song', 'the bring'][next(4)] + ' ' + pick('xyz', 3);
  else s = pick('abc', 3 + next(5)) + '@' + pick('xyz', 2 + next(4)) + ['.com', '.org', '.net', '.edu'][next(4)];
  subjects.push(s);
}
function kernel() {
  var sum = 0;
  for (var k = 0; k < 5000; k++) {
    for (var i = 0; i < 32; i++) {
      var s = subjects[i];
      for (var p = 0; p < 8; p++) {
        var m = patterns[p].exec(s);
        if (m !== null) sum += m.index + m[0].length + m.length;
        else sum += 1;
      }
    }
    sum = sum % 1000000007;
  }
  return sum;
}
