// Octane RegExp's Exec on short subjects with its re0, re1, re3 and re9: one exec, then the
// result's elements and their lengths. 64 distinct subjects of each kind, built before kernel().
var UNITS = 5000 * 256;
function Exec(re, string) {
  var sum = 0;
  re.lastIndex = 0;
  var array = re.exec(string);
  if (array) {
    for (var i = 0; i < array.length; i++) {
      var substring = array[i];
      if (substring) sum += substring.length;
    }
  }
  return sum;
}
var re0 = /^ba/;
var re1 = /(((\w+):\/\/)([^\/:]*)(:(\d+))?)?([^#?]*)(\?([^#]*))?(#(.*))?/;
var re3 = /\bQBZPbageby_cynprubyqre\b/;
var re9 = /(^|\s)lhv\-h(\s|$)/;
var seed = 12345;
// Park and Miller's generator: every product stays below 2^53, so each engine computes the same
// exact sequence and the low bits vary as the high bits do.
function next(n) { seed = seed * 48271 % 2147483647; return seed % n; }
// Distinct copies of each base string, one character rotated as Octane's computeInputVariants does.
function variants(bases, n) {
  var out = [];
  for (var i = 0; i < n; i++) {
    var s = bases[i % bases.length];
    var pos = next(s.length);
    var chr = String.fromCharCode(97 + next(26));
    out.push(i < bases.length ? s.substring(0, s.length) : s.substring(0, pos) + chr + s.substring(pos + 1));
  }
  return out;
}
var s0 = variants(['ba', 'bar', 'banana', 'abc', 'zbqobkva', 'baz qux', 'qbphzrag', 'bo'], 64);
var s1 = variants(['http://jjj.tbbtyr.pbz:8080/frnepu?d=ertrkc#erfhygf', 'uggc://n.o/p', '/vzntrf/ybtb.cat',
  'svyr:///ubzr/hfre/qbp.ugzy', 'cntr.ugzy?n=1&o=2', 'uggcf://jjj.lnubb.pbz/', '#gbc', 'vaqrk.ugzy'], 64);
var s3 = variants(['QBZPbageby_cynprubyqre', 'n QBZPbageby_cynprubyqre o', 'QBZPbageby_cynprubyqreK',
  'gur dhvpx oebja sbk whzcf bire gur ynml qbt', 'K QBZPbageby_cynprubyqre', 'QBZPbageby'], 64);
var s9 = variants(['lhv-h', 'dm lhv-h', 'zbqobk', 'lhv-hq', 'n lhv-h o', 'qm', 'zbqobkva lhv-h', ''], 64);
function kernel() {
  var sum = 0;
  for (var k = 0; k < 5000; k++) {
    for (var i = 0; i < 64; i++) {
      sum += Exec(re0, s0[i]);
      sum += Exec(re1, s1[i]);
      sum += Exec(re3, s3[i]);
      sum += Exec(re9, s9[i]);
    }
    sum = sum % 1000000007;
  }
  return sum;
}
