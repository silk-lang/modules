// A global exec loop, /\bfoo(\d+)\b/g, over a 200 KB text where most of the text is skipped and
// "foo" also appears inside words and before non-digits.
var UNITS = 160 * 200000;
var seed = 777;
function next(n) { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; }
var FILLER = ['lorem', 'ipsum', 'dolor', 'sit', 'amet', 'consectetur', 'adipiscing', 'elit', 'sed', 'do',
  'eiusmod', 'tempor', 'incididunt', 'ut', 'labore', 'et', 'dolore', 'magna', 'aliqua', 'food', 'fool'];
var parts = [];
var length = 0;
while (length < 200000) {
  var r = next(40);
  var word;
  if (r == 0) word = 'foo' + next(100000);
  else if (r == 1) word = 'xfoo' + next(1000);
  else if (r == 2) word = 'foo' + next(1000) + 'x';
  else if (r == 3) word = 'foobar';
  else word = FILLER[next(FILLER.length)];
  parts.push(word);
  length += word.length + 1;
}
var text = parts.join(' ').substring(0, 200000);
var pattern = /\bfoo(\d+)\b/g;
function kernel() {
  var sum = 0;
  for (var k = 0; k < 160; k++) {
    pattern.lastIndex = 0;
    var m;
    while ((m = pattern.exec(text)) !== null) sum += m[1].length + (m.index & 255);
    sum = sum % 1000000007;
  }
  return sum;
}
