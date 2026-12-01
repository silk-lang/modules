// split(/,\s*/) on comma-separated records and match(/\d+/g) on mixed text, 64 subjects each.
var UNITS = 2000 * 128;
var seed = 2024;
// Park and Miller's generator: every product stays below 2^53, so each engine computes the same
// exact sequence and the low bits vary as the high bits do.
function next(n) { seed = seed * 48271 % 2147483647; return seed % n; }
var records = [];
var texts = [];
for (var i = 0; i < 64; i++) {
  var fields = [];
  var n = 2 + next(12);
  for (var j = 0; j < n; j++) fields.push(next(3) ? 'field' + next(1000) : String(next(100000)));
  var r = '';
  for (var j = 0; j < n; j++) r += (j ? [',', ', ', ',  ', ',\t'][next(4)] : '') + fields[j];
  records.push(r);
  var t = '';
  var m = 1 + next(10);
  for (var j = 0; j < m; j++) t += ['item ', 'x', ' #', 'id=', ' and '][next(5)] + next(1000000);
  texts.push(t + (next(2) ? ' end' : ''));
}
var comma = /,\s*/;
var digits = /\d+/g;
function kernel() {
  var sum = 0;
  for (var k = 0; k < 2000; k++) {
    for (var i = 0; i < 64; i++) {
      var parts = records[i].split(comma);
      sum += parts.length + parts[parts.length - 1].length;
      var found = texts[i].match(digits);
      if (found !== null) sum += found.length * 7 + found[0].length;
    }
    sum = sum % 1000000007;
  }
  return sum;
}
