#!/usr/bin/env bash
# Runs the UI checks in headless Chromium. Prints each check and exits 1 on a failure.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
browser=$(command -v chromium || command -v google-chrome || command -v chromium-browser || true)
mac_chrome="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
if [ -z "$browser" ] && [ -x "$mac_chrome" ]; then browser=$mac_chrome; fi
if [ -z "$browser" ]; then echo "skip: no chromium"; exit 0; fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
# The page body of index.html, without its own scripts; the harness adds the shim first.
python3 - "$here/../web/index.html" "$here/harness.html" "$work/page.html" "$here" <<'PY'
import re, sys
index, harness, out, here = sys.argv[1:]
body = open(index).read().split("<body>")[1].split("</body>")[0]
body = body.replace('src="vendor/', 'src="../web/vendor/').replace('src="split.js"', 'src="../web/split.js"').replace('src="echo.js"', 'src="../web/echo.js"').replace('src="app.js"', 'src="../web/app.js"').replace('src="review.js"', 'src="../web/review.js"').replace('src="tasks.js"', 'src="../web/tasks.js"').replace('src="today.js"', 'src="../web/today.js"').replace('src="goals.js"', 'src="../web/goals.js"').replace('src="plugins.js"', 'src="../web/plugins.js"').replace('src="kurtosis.js"', 'src="../web/kurtosis.js"').replace('src="lenses.js"', 'src="../web/lenses.js"').replace('src="work.js"', 'src="../web/work.js"').replace('src="writing.js"', 'src="../web/writing.js"').replace('src="parts.js"', 'src="../web/parts.js"').replace('src="handover.js"', 'src="../web/handover.js"').replace('src="diagram.js"', 'src="../web/diagram.js"')
page = open(harness).read().replace("@@BODY@@", body)
open(out, "w").write(page.replace('src="shim.js"', f'src="{here}/shim.js"').replace('src="checks.js"', f'src="{here}/checks.js"').replace('"../web/', f'"{here}/../web/'))
PY
# A time zone with DST, for the burndown checks.
TZ="${SB_TEST_TZ:-America/New_York}" "$browser" --headless --disable-gpu --no-sandbox --allow-file-access-from-files --window-size=1600,1000 --virtual-time-budget=120000 --dump-dom "file://$work/page.html" 2>/dev/null >"$work/dom.html"
# The phone screens (SPEC 42.9), at phone width.
"$browser" --headless --disable-gpu --no-sandbox --allow-file-access-from-files --window-size=390,844 --virtual-time-budget=20000 --dump-dom "file://$here/m.html" 2>/dev/null >"$work/m.html"
# Today alone: its sections and the board of your open PRs.
"$browser" --headless --disable-gpu --no-sandbox --allow-file-access-from-files --window-size=1400,1000 --virtual-time-budget=20000 --dump-dom "file://$here/today.html" 2>/dev/null >"$work/today.html"
# The pairing screen of the phone app.
"$browser" --headless --disable-gpu --no-sandbox --allow-file-access-from-files --window-size=500,844 --virtual-time-budget=60000 --dump-dom "file://$here/pair.html" 2>/dev/null >"$work/pair.html"
# Your keys on a slow link (SPEC 29.15).
"$browser" --headless --disable-gpu --no-sandbox --allow-file-access-from-files --window-size=1000,600 --virtual-time-budget=600000 --dump-dom "file://$here/echo.html" 2>/dev/null >"$work/echo.html"
python3 - "$work/dom.html" "$work/m.html" "$work/pair.html" "$work/today.html" "$work/echo.html" <<'PY'
import html, json, re, sys
results = []
for f in sys.argv[1:]:
    dom = open(f).read()
    m = re.search(r'<pre id="__results"[^>]*>(.*?)</pre>', dom, re.S)
    if not m:
        print(f"FAIL: no results in {f}"); sys.exit(1)
    results += json.loads(html.unescape(m.group(1)))
bad = [r for r in results if not r["ok"]]
for r in results:
    print(("ok   " if r["ok"] else "FAIL ") + r["name"] + ("" if r["ok"] else f"  -> {r.get('info')}"))
print(f"{len(results) - len(bad)}/{len(results)} passed")
sys.exit(1 if bad else 0)
PY
