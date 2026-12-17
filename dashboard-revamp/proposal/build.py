"""Pack the proposal into one publishable file.

  python build.py            -> hearth-proposal.html (a page fragment: the publisher adds doctype/head/body)
                                preview.html         (the same, wrapped, for looking at locally)

Sources: index.src.html, hearth.css, hearth.js, page.css, page.js, current.jpg. Everything is inlined so the
page has no files beside it. Also checks that every source is ASCII (the repo rule).
"""
import base64
import io
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def read(name):
    with io.open(os.path.join(HERE, name), encoding="utf-8") as f:
        return f.read()


def main():
    bad = []
    parts = {}
    for name in ("index.src.html", "hearth.css", "hearth.js", "page.css", "page.js"):
        text = read(name)
        for i, line in enumerate(text.splitlines(), 1):
            if any(ord(c) > 127 for c in line):
                bad.append("%s:%d" % (name, i))
        parts[name] = text
    if bad:
        sys.exit("non-ASCII characters in: " + ", ".join(bad[:20]))
    with open(os.path.join(HERE, "current.jpg"), "rb") as f:
        img = "data:image/jpeg;base64," + base64.b64encode(f.read()).decode("ascii")
    html = parts["index.src.html"]
    for mark, name in (("/*HEARTH_CSS*/", "hearth.css"), ("/*PAGE_CSS*/", "page.css"), ("/*HEARTH_JS*/", "hearth.js"), ("/*PAGE_JS*/", "page.js")):
        assert html.count(mark) == 1, mark
        html = html.replace(mark, parts[name])
    assert html.count("/*IMG*/") == 1
    html = html.replace("/*IMG*/", img)
    with io.open(os.path.join(HERE, "hearth-proposal.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(html)
    wrapped = (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
        "<style>:root{color-scheme:light}body{margin:0;font:14px system-ui,sans-serif}img{max-width:100%}"
        "[hidden]{display:none!important}</style></head><body>" + html + "</body></html>"
    )
    with io.open(os.path.join(HERE, "preview.html"), "w", encoding="utf-8", newline="\n") as f:
        f.write(wrapped)
    print("built hearth-proposal.html (%d kB) and preview.html" % (len(html) // 1024))


if __name__ == "__main__":
    main()
