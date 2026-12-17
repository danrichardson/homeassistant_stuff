"""Pack the directions study into one publishable file.

  python build.py            -> hearth-directions.html (a page fragment: the publisher adds doctype/head/body)
                                preview.html           (the same, wrapped, for looking at locally)

Sources: index.src.html, study.css, study.js, page.css, page.js. Everything is inlined so the page has no files
beside it. Also checks that every source is ASCII (the repo rule).
"""
import io
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
MARKS = (("/*PAGE_CSS*/", "page.css"), ("/*STUDY_CSS*/", "study.css"), ("/*STUDY_JS*/", "study.js"), ("/*PAGE_JS*/", "page.js"))


def read(name):
    with io.open(os.path.join(HERE, name), encoding="utf-8") as f:
        return f.read()


def main():
    bad = []
    parts = {}
    for name in ("index.src.html",) + tuple(m[1] for m in MARKS):
        text = read(name)
        for i, line in enumerate(text.splitlines(), 1):
            if any(ord(c) > 127 for c in line):
                bad.append("%s:%d" % (name, i))
        parts[name] = text
    if bad:
        sys.exit("non-ASCII characters in: " + ", ".join(bad[:20]))
    html = parts["index.src.html"]
    for mark, name in MARKS:
        assert html.count(mark) == 1, mark
        html = html.replace(mark, parts[name])
    with io.open(os.path.join(HERE, "hearth-directions.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(html)
    wrapped = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
        "<style>:root{color-scheme:light}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}"
        "[hidden]{display:none!important}</style></head><body>" + html + "</body></html>"
    )
    with io.open(os.path.join(HERE, "preview.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(wrapped)
    print("built hearth-directions.html (%d kB) and preview.html" % (len(html) // 1024))


if __name__ == "__main__":
    main()
