// Global replaces with a string: s.replace(/\s+/g, '') and s.replace(/[\s\xa0]+$/g, '') over
// 64 subjects of 40 to 400 units, words separated by runs of spaces, tabs, newlines and \xa0.
var UNITS = 1000 * 128;
var seed = 4242;
// Park and Miller's generator: every product stays below 2^53, so each engine computes the same
// exact sequence and the low bits vary as the high bits do.
function next(n) { seed = seed * 48271 % 2147483647; return seed % n; }
var SPACES = [' ', '  ', '\t', ' \n ', '\xa0', '   ', '\r\n'];
function subject(length) {
  var s = '';
  while (s.length < length) {
    var word = '';
    var n = 1 + next(9);
    for (var i = 0; i < n; i++) word += String.fromCharCode(97 + next(26));
    s += word + SPACES[next(SPACES.length)];
  }
  return s.substring(0, length) + (next(2) ? '' : ' \xa0\t ');
}
var subjects = [];
for (var i = 0; i < 64; i++) subjects.push(subject(40 + Math.floor(i * 360 / 63)));
var spaces = /\s+/g;
var trailing = /[\s\xa0]+$/g;
function kernel() {
  var sum = 0;
  for (var k = 0; k < 1000; k++) {
    for (var i = 0; i < 64; i++) {
      var s = subjects[i];
      var a = s.replace(spaces, '');
      var b = s.replace(trailing, '');
      sum += a.length * 3 + b.length + a.charCodeAt(a.length >> 1);
    }
    sum = sum % 1000000007;
  }
  return sum;
}
