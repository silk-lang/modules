#!/usr/bin/env python3
"""Writes am3.js, the Crypto `am3` kernel the Step 1 `am3` gate line is measured on
(step1/plan.md 5.4, follow-up U3): `2026-11-30-evidence/model/kernels.js` up to its `timeIt`
helper, then `crypto(200); crypto(1000);` (1,642,800 inner iterations of am3's loop).

    python3 make_am3.py OUT.js     # prints the file's sha256

The sha256 of the file this writes from the evidence's kernels.js is
d290b42d91406c675fcc8d75747ca8821e36c9337e3061e6f17c2dffaf78ab99; the script fails if it differs.
"""
import hashlib
import pathlib
import sys

EXPECTED = "d290b42d91406c675fcc8d75747ca8821e36c9337e3061e6f17c2dffaf78ab99"
KERNELS = pathlib.Path(__file__).resolve().parents[3] / "2026-11-30-evidence" / "model" / "kernels.js"


def main() -> int:
    if len(sys.argv) != 2:
        print(__doc__, file=sys.stderr)
        return 2
    source = KERNELS.read_text()
    cut = source.index("\nfunction timeIt(")
    text = source[:cut + 1] + "crypto(200); crypto(1000);\n"
    digest = hashlib.sha256(text.encode()).hexdigest()
    pathlib.Path(sys.argv[1]).write_text(text)
    print(digest)
    if digest != EXPECTED:
        print(f"make_am3.py: sha256 {digest} is not the recorded {EXPECTED}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
