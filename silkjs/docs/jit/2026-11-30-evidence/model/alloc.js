// RayTrace-style vector temporaries: two short-lived objects per iteration, one in eight escapes.
var __print = (typeof print === 'function') ? print : console.log.bind(console);
var __now = (typeof process !== 'undefined') ? function () { var t = process.hrtime(); return t[0] * 1e3 + t[1] / 1e6; } : function () { return Date.now(); };
function Vec(x, y, z) { this.x = x; this.y = y; this.z = z; }
Vec.prototype.add = function (b) { return new Vec(this.x + b.x, this.y + b.y, this.z + b.z); };
Vec.prototype.scale = function (s) { return new Vec(this.x * s, this.y * s, this.z * s); };
Vec.prototype.dot = function (b) { return this.x * b.x + this.y * b.y + this.z * b.z; };
var keep = new Array(1024);
function kernel(n) {
  var o = new Vec(1.5, 2.5, 3.5), d = new Vec(0.25, -0.5, 0.75), nrm = new Vec(0.1, 0.2, 0.3);
  var acc = 0;
  for (var i = 0; i < n; i++) {
    var t = i * 0.001;
    var p = o.add(d.scale(t));
    acc += p.dot(nrm);
    if ((i & 7) == 0) keep[(i >> 3) & 1023] = p;
  }
  return acc;
}
kernel(100000);
var best = 1e9, r;
for (var round = 0; round < 5; round++) {
  var s = __now(); r = kernel(2000000); var e = __now() - s; if (e < best) best = e;
}
__print('alloc ' + (best * 1e6 / 2000000).toFixed(3) + ' ns/iteration (result ' + r + ')');
