// split (with limits, captures and empty matches), match, matchAll and search.
function splits(s) {
  return [s.split(/,\s*/).join('|'), s.split(/,\s*/, 2).join('|'), s.split(/(,)\s*/).join('|'), s.split(/(?:)/).length,
    s.split(/x*/).join('|'), s.split(/(\d)?;/).join('|'), s.split(/,/, 0).length, s.split(/$/).length].join(' # ');
}
function matches(s) {
  var g = s.match(/\d+/g);
  var one = s.match(/(\d+)(\D)?/);
  var it = [];
  for (var m of s.matchAll(/(?<n>\d)(\d)?/g)) it.push(m.index + ':' + m[0] + ':' + m.groups.n + ':' + m[2]);
  return (g === null ? 'null' : g.join(',')) + ' ' + (one === null ? 'null' : one.index + '/' + one.join('/')) + ' ' + it.join(' ') +
    ' ' + s.search(/\d/) + ' ' + s.search(/z{3}/) + ' ' + RegExp.$1;
}
var subjects = ['a, b,c,  d', '1;2;;3', '', 'x,', 'no-commas-12-345', ',,, ,', 'a1b22c333d', '12,34, 56'];
for (var round = 0; round < 32; round++) {
  var s = subjects[round % subjects.length] + (round >= 16 ? ',' + round : '');
  print(splits(s));
  print(matches(s));
}
var lastIndexAfter = /a/g;
lastIndexAfter.lastIndex = 3;
print('banana'.match(lastIndexAfter).length, lastIndexAfter.lastIndex, 'banana'.search(lastIndexAfter), lastIndexAfter.lastIndex);
var count = 0;
for (var i = 0; i < 3000; i++) count += ('k' + i + ',v' + (i * 7) + ', w').split(/,\s*/).length + ('n' + i + 'x' + i).match(/\d+/g).length;
print(count);
