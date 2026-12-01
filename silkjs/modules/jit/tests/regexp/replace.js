// replace and replaceAll with strings, $ patterns and functions, global and not, sticky.
function withString(s) {
  return [s.replace(/\s+/g, ''), s.replace(/[\s\xa0]+$/g, ''), s.replace(/o/, '0'), s.replace(/(\w)(\w*)/g, '$2$1'),
    s.replace(/(?<first>\w+) (?<second>\w+)/, '$<second> $<first>'), s.replace(/l+/g, '[$&|$`|$\'|$$]'),
    s.replace(/(o)|(x)/g, '<$1$2$3$10>'), s.replace(/^/gm, '> '), s.replace(/(?:)/g, '.')].join(' # ');
}
function withFunction(s) {
  var calls = [];
  var r = s.replace(/(\w)(\w?)/g, function (all, a, b, offset, whole) {
    calls.push(offset);
    return b + a + (whole === s ? '' : '!');
  });
  var named = s.replace(/(?<v>[aeiou])/g, function () { return arguments[arguments.length - 1].v.toUpperCase(); });
  return r + ' ' + calls.join(',') + ' ' + named + ' ' + RegExp.lastMatch;
}
function all(s) {
  return [s.replaceAll('o', '()'), s.replaceAll(/o/g, '$&$&'), s.replaceAll('', '-'),
    s.replaceAll(/[lo]/g, function (c, at) { return at; })].join(' | ');
}
function sticky(s) {
  var re = /o/y;
  var out = [];
  for (var i = 0; i < s.length; i++) { re.lastIndex = i; out.push(s.replace(re, 'O') === s ? '.' : 'O' + re.lastIndex); }
  var g = /o/gy;
  return out.join('') + ' ' + s.replace(g, '0') + ' ' + g.lastIndex;
}
var subjects = ['hello world', '  spaced   out \xa0 ', 'foo boo zoo', '', 'll', 'one\ntwo\nthree', 'xox oxo'];
for (var round = 0; round < 30; round++) {
  var s = subjects[round % subjects.length] + (round % 4 === 3 ? ' tail' + round : '');
  print(withString(s));
  print(withFunction(s));
  print(all(s));
  print(sticky(s));
}
var total = 0;
for (var i = 0; i < 3000; i++) total += ('a b  c   d' + i).replace(/\s+/g, '').length;
print(total);
