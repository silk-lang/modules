// Named groups, the d flag, lookahead and lookbehind, back references, case folding.
function describe(m) {
  if (m === null) return 'null';
  var parts = [m.index, m.join('/')];
  if (m.groups) parts.push(JSON.stringify(m.groups));
  if (m.indices) parts.push(JSON.stringify(m.indices), JSON.stringify(m.indices.groups));
  return parts.join(' ');
}
var patterns = [
  /(?<year>\d{4})-(?<month>\d\d)(?:-(?<day>\d\d))?/d,
  /(?<=\$)\d+(\.\d\d)?/,
  /(?<!\$)\b\d+\b/,
  /\b(\w+)\s+\1\b/i,
  /(a)|(b)|(c)/d,
  /(?=(\w+))\1:/,
  /(?<a>.)(?<b>.)\k<b>\k<a>/,
  /^(?:(a)|b)*$/,
  /(?<!a)b(?=c)/g,
  /ſ|K/i,
  /[a-z]+/iu,
  /(x)?(?:y\1)+/
];
var subjects = ['2026-12-01', 'paid $42.50 and 17 more', 'the the cat', 'abc', 'word: word:', 'abba xyyx', 'abab', 'bcabcab',
  's K k', 'xyy', 'yyy', 'Hello Hello', '1999-07'];
for (var round = 0; round < 3; round++) {
  for (var i = 0; i < subjects.length; i++) {
    for (var p = 0; p < patterns.length; p++) {
      patterns[p].lastIndex = 0;
      print(p, i, describe(patterns[p].exec(subjects[i])), patterns[p].lastIndex);
    }
  }
}
