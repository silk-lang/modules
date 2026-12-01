// A 1 MB subject (deep backtracking stacks and long scans) and a pattern with 255 captures, the
// engine's limit: the whole match and 254 groups.
var parts = [];
for (var i = 0; i < 65536; i++) parts.push(i % 997 === 0 ? 'needle' + i : 'abcdefghijklmno');
var big = parts.join('');
print(big.length);
var re = /needle(\d+)/g;
var n = 0, sum = 0, m;
while ((m = re.exec(big)) !== null) { n++; sum += +m[1]; }
print(n, sum);
print(/^(?:a|b)*$/.test('ab'.repeat(500000)), /^(a|b)*$/.test('ab'.repeat(500000) + 'c'));
print(/(?:abcdefghijklmno)+n/.exec(big.slice(0, 200000)) === null, big.replace(/needle\d+/g, '').length);
print(big.split(/needle/).length, (big.match(/o(?=n)/g) || []).length, big.search(/needle6/));
var source = '';
for (var i = 0; i < 254; i++) source += '(' + String.fromCharCode(97 + i % 26) + ')?';
var wide = new RegExp(source);
var subject = 'abcdefghijklmnopqrstuvwxyz'.repeat(10);
for (var round = 0; round < 3; round++) {
  var r = wide.exec(subject.slice(round));
  var defined = 0;
  for (var i = 1; i < r.length; i++) if (r[i] !== undefined) defined++;
  print(r.length, r[0].length, defined, r[254]);
}
