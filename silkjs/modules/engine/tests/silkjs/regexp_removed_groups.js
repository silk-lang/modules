// SilkJS regression test: a group the compiler removes, as in (a){0}b, still counts in the
// result array, so such a pattern gets no whole-literal search hint (whose search fills group 0
// alone). Before the fix exec trapped in buildPlainResult. Expected values come from V8.
var r = [];
function show(m) { return m === null ? 'null' : JSON.stringify(Array.prototype.slice.call(m)) + '@' + m.index; }
r.push(show(/(a){0}b/.exec('b')), show(/(a|ab){0}b/.exec('xab')), show(/(?<n>a){0}bc/.exec('abc')), show(/(a){0}b/g.exec('bb')));
r.push('abab'.replace(/(a){0}b/g, '[$1]'), JSON.stringify('b'.match(/(a){0}b/)), 'abab'.split(/(a){0}b/).length, /(a){0}b/.test('b'));
r.push(JSON.stringify([...'bxb'.matchAll(/(a){0}b/g)].map(function (m) { return m.index + ':' + m.length; })));
const got = JSON.stringify(r.join(';'));
const expected = "\"[\\\"b\\\",null]@0;[\\\"b\\\",null]@2;[\\\"bc\\\",null]@1;[\\\"b\\\",null]@0;a[]a[];[\\\"b\\\",null];5;true;[\\\"0:2\\\",\\\"2:2\\\"]\"";
console.log(got === expected ? 'PASS regexp removed groups' : 'FAIL ' + got);
if (got !== expected) throw new Error('regexp removed groups regressions');
