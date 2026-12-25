import pathlib
import sys

from fontTools.ttLib import TTFont

root = pathlib.Path(__file__).resolve().parent.parent
patterns = ["index.html", "styles/*.css", "scripts/**/*.js", "data/*.js"]
used = set()
for pattern in patterns:
    for path in root.glob(pattern):
        text = path.read_text(encoding="utf-8")
        used.update(ord(char) for char in text if ord(char) > 0x20 and char not in "\u200b\ufeff")

problems = []
for ttf in sorted((root / "assets" / "fonts").glob("*.ttf")):
    woff2 = ttf.with_suffix(".woff2")
    if not woff2.exists():
        problems.append((ttf.name, "woff2 missing"))
        continue
    source = set(TTFont(ttf).getBestCmap())
    web = set(TTFont(woff2).getBestCmap())
    missing = sorted((used & source) - web)
    if missing:
        problems.append((ttf.name, ["U+%04X" % code for code in missing]))

for name, detail in problems:
    print(name, detail)
if problems:
    sys.exit(1)
print("font coverage ok")
