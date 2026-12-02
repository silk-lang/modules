// A loop whose result is boxed from a double register into a value the function returns
// (the 5a verification). Under --jit-opt-stress=3 the guards that fail make the optimizer
// take the loop's numbers as doubles, with five of them live; the register allocator then
// took the double register of the boxed result as a hint for the general registers of the
// value by its number (xmm5 is rbp's), handed out rbp, and the return crashed.
function f1(a, b) { var t = a; for (var i = 0; i < 4; i++) { if (t === b) t = t - a; else t = t + 3; } return t; }
function f2(a, b, c) { var t = a; for (var i = 0; i < 6; i++) { if (t === b) t = t - c; else t = t + c * 0.5; } return t; }
var out = [];
var s = 0;
for (var i = 0; i < 300; i++) { s = (s + f1(i, 100 - i)) | 0; }
out.push(s);
var d = 0;
for (var i = 0; i < 300; i++) { d = d + f2(i + 0.25, 100 - i, (i & 3) + 0.5); }
out.push(d);
out.push(f1(1.5, 2.5), f1("x", "x3"), f2(1, 4, 1), f2(0.5, 0.5, 2));
print(out.join(","));
