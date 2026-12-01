// exec and test, plain, global and sticky, with lastIndex read and written between calls and
// the legacy RegExp statics read after each.
function statics() { return [RegExp.$1, RegExp.$2, RegExp.lastMatch, RegExp.leftContext.length, RegExp.rightContext.length].join('|'); }
function execOnce(re, s) {
  var m = re.exec(s);
  if (m === null) return 'null ' + re.lastIndex;
  return m.index + ':' + m.join(',') + ' ' + re.lastIndex + ' ' + statics();
}
function execAll(re, s) {
  var out = [];
  re.lastIndex = 0;
  var m;
  while ((m = re.exec(s)) !== null) {
    out.push(m.index + '=' + m[0]);
    if (m[0].length === 0) re.lastIndex++;
  }
  return out.join(' ') + ' ' + statics();
}
function testFrom(re, s, start) { re.lastIndex = start; var r = re.test(s); return r + '@' + re.lastIndex; }
var plain = /(\d+)-(\w+)/;
var global = /(\d+)-(\w+)/g;
var sticky = /(\d+)-(\w+)/y;
var empty = /x*/g;
var subjects = ['', '1-a', 'abc 12-xy 345-z', '9-', '-1-2-3', 'aa 7-b 8-c 9-d', 'no digits here'];
for (var round = 0; round < 40; round++) {
  var s = subjects[round % subjects.length] + (round > 20 ? ' ' + round + '-r' : '');
  print(execOnce(plain, s));
  print(execOnce(global, s), execOnce(global, s));
  print(execAll(global, s), execAll(empty, s));
  for (var start = 0; start <= s.length; start += 3) {
    print(testFrom(sticky, s, start), testFrom(global, s, start), testFrom(plain, s, start), statics());
  }
}
var counted = 0;
for (var i = 0; i < 2000; i++) if (/^(?:ab|cd)+$/.test(i % 3 ? 'abcdab' : 'abc')) counted++;
print(counted);
