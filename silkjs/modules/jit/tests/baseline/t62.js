// WeakRef and FinalizationRegistry with targets the optimized frame holds across calls: while
// a frame holds a target (without a count, its stack map naming it), deref answers it and the
// registry does not call back for it. Only what the language fixes is printed: a target the
// program still references is never cleared, and the job keeps what deref answered.
function T(v) { this.v = v; }
var registry = new FinalizationRegistry(function (held) { log.push("fin " + held); });
var log = [];
function churn() { var a = []; for (var i = 0; i < 200; i++) a.push({ i: i }); return a.length; }
function hold(i) {
  var target = new T(i);
  var ref = new WeakRef(target);
  registry.register(target, i);
  var other = { t: target };
  churn();
  var r = ref.deref();
  other.t = null;
  churn();
  return (r === target ? 1 : 0) + (ref.deref() === target ? 2 : 0) + target.v;
}
function holdAcross(refs, i) {
  var s = 0;
  for (var k = 0; k < refs.length; k++) {
    var t = refs[k].deref();
    churn();
    if (t !== undefined) s = s + t.v;
  }
  return s + i;
}
var out = [];
for (var i = 0; i < 300; i++) out.push(hold(i));
var keep = [], refs = [];
for (var i = 0; i < 10; i++) { var t = new T(i); keep.push(t); refs.push(new WeakRef(t)); }
for (var i = 0; i < 100; i++) out.push(holdAcross(refs, i));
print(out.join(","));
Promise.resolve().then(function () { print("kept", refs.every(function (r, k) { return r.deref() === keep[k]; })); });
