#!/usr/bin/env python3
"""Runs the RegExp fixture corpus on the JIT shell in each configuration of regexp_scripts.py.

    python3 scripts/regexp_corpus.py <silkjs-jit-shell>
    python3 scripts/regexp_corpus.py --write corpus.js

The corpus is engine/scripts/verify_regexp.py's fixtures(), the one list of RegExp fixtures. This
script writes JavaScript that compiles every fixture's pattern twice, with its flags plus g and
with its flags plus y (g and y dropped first), and execs both at every start of every subject
through lastIndex. Each exec prints the match index, lastIndex after it, every capture, and the d
flag's indices and the named groups when present; a pattern that does not compile prints its
error's name. A configuration passes when it prints what the interpreter prints and exits as it
does (silkjs/docs/jit/designs-draft/step5-regexp.md, section 8.3).

What the fixtures' runs mean here:
- A subject runs at every start from 0 to its length when it has at most 32 units, and at the
  starts its fixture lists when longer (the stack and long-loop fixtures, up to 40,002 units, where
  every start would make the run quadratic).
- A fixture's UTF-16 copy of a text whose units are all below 256 is the same JavaScript string:
  the engine keeps a string narrow exactly when every unit is below 256 (js_strings.substring), so
  each text runs once. Wide subjects are the texts with a unit above 255.
- Fixtures that run past their interrupt budget in verify_regexp.py are skipped, since the shell
  has no budget flag: the typed-timeout controls, the backtracking ^(a?){96}a{96}$, and the
  empty-matching atoms counted 999999999999999999999999 times. None of them finished in 60 s on
  the interpreter (1 December 2026).
"""
import argparse
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(HERE)), "engine", "scripts"))
import verify_regexp  # noqa: E402
from regexp_scripts import CONFIGS, output  # noqa: E402

ALL_STARTS = 32
# Patterns without an end on the shell, beside the typed-timeout fixtures (see above).
UNBOUNDED = {"^(a?){96}a{96}$", "(?:a?){999999999999999999999999}b", "(?=a){999999999999999999999999}b"}

PRELUDE = r"""var say = typeof print === 'function' ? print : console.log.bind(console);
function esc(s) {
  var out = '';
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    out += c >= 32 && c < 127 && c !== 92 ? s.charAt(i) : '\\u' + (c + 0x10000).toString(16).slice(1);
  }
  return out;
}
function show(m, re) {
  if (m === null) return 'null ' + re.lastIndex;
  var out = m.index + ' ' + re.lastIndex;
  for (var i = 0; i < m.length; i++) out += m[i] === undefined ? ' -' : ' "' + esc(m[i]) + '"';
  if (m.indices) out += ' ' + JSON.stringify(m.indices) + ' ' + JSON.stringify(m.indices.groups);
  if (m.groups) out += ' ' + esc(JSON.stringify(m.groups));
  return out;
}
function make(pattern, flags) {
  try { return new RegExp(pattern, flags); } catch (e) { return e.name; }
}
function fixture(index, pattern, flags, subjects) {
  var base = flags.replace('g', '').replace('y', '');
  var g = make(pattern, base + 'g');
  var y = make(pattern, base + 'y');
  if (typeof g === 'string' || typeof y === 'string') { say(index + ' ' + g + ' ' + y); return; }
  for (var s = 0; s < subjects.length; s++) {
    var text = subjects[s][0];
    var starts = subjects[s][1];
    for (var k = 0; k < starts.length; k++) {
      g.lastIndex = starts[k];
      say(index + ' ' + s + ' g ' + starts[k] + ' ' + show(g.exec(text), g));
      y.lastIndex = starts[k];
      say(index + ' ' + s + ' y ' + starts[k] + ' ' + show(y.exec(text), y));
    }
  }
}
"""


def literal(text):
    """A JavaScript string literal of `text`, one escape per UTF-16 unit outside printable ASCII."""
    out = []
    for char in text:
        code = ord(char)
        if 32 <= code < 127 and char not in "\\'":
            out.append(char)
        elif code > 0xFFFF:
            code -= 0x10000
            out.append("\\u%04x\\u%04x" % (0xD800 + (code >> 10), 0xDC00 + (code & 0x3FF)))
        else:
            out.append("\\u%04x" % code)
    return "'" + "".join(out) + "'"


def script():
    lines = [PRELUDE]
    for index, case in enumerate(verify_regexp.fixtures()):
        pattern = case.pattern.decode("utf-8", errors="surrogatepass")
        if case.label.startswith("typed-timeout") or pattern in UNBOUNDED:
            continue
        flags = "".join(name for name, bit in verify_regexp.FLAGS.items() if case.flags & bit)
        texts = {}
        for run in case.runs:
            text = run.data.decode("utf-16-le" if run.wide else "latin1", errors="surrogatepass")
            texts.setdefault(text, set()).add(run.start)
        subjects = []
        for text, starts in texts.items():
            # Starts count UTF-16 units; a non-BMP character is two of them.
            units = len(text.encode("utf-16-le", errors="surrogatepass")) // 2
            chosen = range(units + 1) if units <= ALL_STARTS else sorted(starts)
            subjects.append("[%s, [%s]]" % (literal(text), ", ".join(map(str, chosen))))
        lines.append("fixture(%d, %s, '%s', [%s]);" % (index, literal(pattern), flags, ", ".join(subjects)))
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("shell", nargs="?", help="the JIT shell to run the corpus on")
    parser.add_argument("--write", help="write the corpus script here and run nothing")
    args = parser.parse_args()
    if args.write:
        with open(args.write, "w", encoding="utf-8") as f:
            f.write(script())
        return
    if not args.shell:
        parser.error("name the shell, or --write a file")
    with tempfile.TemporaryDirectory(prefix="regexp-corpus-") as folder:
        path = os.path.join(folder, "corpus.js")
        with open(path, "w", encoding="utf-8") as f:
            f.write(script())
        expected = output([args.shell, path])
        lines = expected[1].count(b"\n")
        failed = 0
        if expected[0] != 0:
            failed += 1
            print("FAIL the interpreter (status %s): %s" % (expected[0], expected[1][-400:].decode(errors="replace")))
        else:
            for config in CONFIGS:
                got = output([args.shell, *config, path])
                if got != expected:
                    failed += 1
                    print("FAIL with %s (status %s, interpreter %s)" % (" ".join(config), got[0], expected[0]))
    names = ", ".join(" ".join(config) for config in CONFIGS)
    print("corpus of %d lines against the interpreter with %s: %s" % (lines, names, "%d runs differ" % failed if failed else "all agree"))
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
