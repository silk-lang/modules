// node --require threadcpu.js SCRIPT: at exit, prints user+sys CPU ms of every thread of the
// process (from /proc/self/task/*/stat), so V8's helper-thread collector work shows up
// separately from the main thread.
const fs = require('fs');
process.on('exit', () => {
  const hz = 100;
  const rows = [];
  for (const tid of fs.readdirSync('/proc/self/task')) {
    try {
      const st = fs.readFileSync(`/proc/self/task/${tid}/stat`, 'utf8');
      const comm = st.slice(st.indexOf('(') + 1, st.lastIndexOf(')'));
      const f = st.slice(st.lastIndexOf(')') + 2).split(' ');
      const ms = (Number(f[11]) + Number(f[12])) * 1000 / hz;
      rows.push({ tid: Number(tid), comm, cpu_ms: ms, main: Number(tid) === process.pid });
    } catch (e) { }
  }
  process.stderr.write('THREADCPU ' + JSON.stringify(rows) + '\n');
});
