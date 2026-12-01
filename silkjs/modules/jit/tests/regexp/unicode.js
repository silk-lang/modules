// Subjects with units above 255 and with surrogate pairs, with and without u and v, and case
// folding of non-Latin-1 letters.
function esc(s) {
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    out += c < 128 ? s.charAt(i) : '\\u' + c.toString(16);
  }
  return out;
}
function show(re, s) {
  re.lastIndex = 0;
  var m = re.exec(s);
  var all = s.match(new RegExp(re.source, re.flags.indexOf('g') < 0 ? re.flags + 'g' : re.flags));
  return (m === null ? 'null' : m.index + ':' + esc(m.join('/'))) + ' ' + (all === null ? 'null' : all.length + ':' + esc(all.join('|'))) + ' ' + re.lastIndex;
}
var patterns = [/./, /./u, /./gu, /^.$/u, /^.$/, /\u{1F600}/u, /[😀]/, /[\u{1F600}-\u{1F64F}]+/u,
  /σ+/i, /Σ/iu, /\p{L}+/u, /[\p{Lu}--[A-Z]]/v, /\w+/, /\W/u, /\bé/, /é\b/, /(?<=😀)a/u, /\S+/g, /\s+/g, /[^\x00-\x7f]+/g];
var subjects = ['😀a', 'a😀b', '\uD83D', '\uDE00x', 'σΣς', 'ÉtÉ été', 'Ωmega αβγ', 'x y z', 'mixé😀', 'plain ascii', '﻿bom'];
for (var round = 0; round < 3; round++) {
  for (var i = 0; i < subjects.length; i++) {
    var s = round === 2 ? subjects[i] + 'ā' : subjects[i];
    for (var p = 0; p < patterns.length; p++) print(p, i, show(patterns[p], s));
  }
}
print(esc('aĀbĀc'.replace(/Ā/g, '-')), 'aĀbĀc'.split(/Ā/).length, esc('😀😀'.replace(/(?:)/gu, '.')), esc('😀😀'.replace(/(?:)/g, '.')));
