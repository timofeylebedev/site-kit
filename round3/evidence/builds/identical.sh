#!/usr/bin/env bash
# The qq PR changes no byte of the built site: four builds of the branch, each compared file by file (sha256 of every
# file in dist/) with a build of qq's main.
#   1 plain          npm run build
#   3 after a studio dev session: npm run studio (the bootstrap, predev, site-kit studio start), pages and the studio
#                    opened, a prototype op, a canvas page with a note (the kit's canvas command) and a comment
#                    written, the server stopped, then the build
#   2 prototype and canvas: the prototype and the canvas the session wrote, present for a build with no session
#   4 no plugin      vite.config.js without studio() and its import
#   identical.sh <qq branch checkout> <qq main checkout> <out dir>
set -u
B=$(cd "$1" && pwd); M=$(cd "$2" && pwd); OUT=$(mkdir -p "$3" && cd "$3" && pwd)
list() { (cd "$1/dist" && find . -type f -print0 | sort -z | xargs -0 sha256sum); }
build() { (cd "$1" && npm run build > "$OUT/$2.log" 2>&1) || { echo "$2: the build failed (see $2.log)"; return 1; }; list "$1" > "$OUT/$2.sha256"; }
same() { if diff -q "$OUT/main.sha256" "$OUT/$1.sha256" > /dev/null; then echo "$1: identical to main ($(wc -l < "$OUT/$1.sha256") files)"; else echo "$1: DIFFERS from main:"; diff "$OUT/main.sha256" "$OUT/$1.sha256" | head -20; fi; }
clean() { rm -rf "${B:?}/design/studio"; }

echo "main $(cd "$M" && git rev-parse --short HEAD), branch $(cd "$B" && git rev-parse --short HEAD), kit $(cd "$B" && node -p 'require("./node_modules/site-kit/package.json").version') $(cd "$B" && node -p 'require("./package-lock.json").packages["node_modules/site-kit"].resolved.split("#")[1]')"
build "$M" main || exit 1
echo "main: $(wc -l < "$OUT/main.sha256") files"
[ -e "$B/design/studio" ] && { echo "design/studio exists in the branch checkout already: move it away first"; exit 1; }

build "$B" 1-plain && same 1-plain

PORT=5391
cd "$B" && { setsid npm run studio -- --no-open --port $PORT > "$OUT/3-studio.log" 2>&1 & SPID=$!; }; cd - > /dev/null
PG=$(ps -o pgid= -p "$SPID" | tr -d ' ')
URL=""; for i in $(seq 1 240); do URL=$(grep -o "The studio: http[^ ]*" "$OUT/3-studio.log" 2>/dev/null | head -1 | sed 's/The studio: //'); [ -n "$URL" ] && [ "$(curl -s -o /dev/null -w '%{http_code}' "${URL}api/state")" = 200 ] && break; sleep 1; done
echo "3: the studio at ${URL:-nowhere (see 3-studio.log)} (process group $PG)"
post() { curl -s -X POST -H 'content-type: application/json' -d "$2" "${URL}api/$1"; }
if [ -n "$URL" ]; then
  BASE=${URL%__studio/}
  for u in "" catalog/ coffee/q-optimistic/ about/ "__studio/" "__studio/api/state"; do echo "3: GET /$u $(curl -s -o /dev/null -w '%{http_code}' "$BASE$u")"; done
  echo "3: a prototype op: $(post proto/ops '{"add":[{"kind":"style","scope":"element","targets":[{"page":"","selector":"h1"}],"props":{"color":{"value":"var(--c-lavender)","token":"lavender"}}}],"label":"build check"}' | head -c 120)"
  CPAGE=$(cd "$B" && npx site-kit studio canvas page new "Build check" 2> "$OUT/3-canvas.log" | tail -1)
  echo "3: a canvas page $CPAGE and a note $(cd "$B" && npx site-kit studio canvas add "$CPAGE" note --text "A note on the canvas" 2>> "$OUT/3-canvas.log" | tail -1)"
  echo "3: a comment: $(post comments '{"text":"build check","page":""}' | head -c 80)"
fi
kill -- -"$PG" 2>/dev/null; for i in $(seq 1 20); do ps -o pid= -g "$PG" > /dev/null || break; sleep 0.5; done; kill -9 -- -"$PG" 2>/dev/null
ps -o pid= -g "$PG" > /dev/null && echo "3: the studio did not stop" || echo "3: the studio stopped"
echo "3: what the session left in design/studio: $(cd "$B" && find design/studio -type f 2>/dev/null | sed 's|design/studio/||' | sort | tr '\n' ' '); git status: $(cd "$B" && git status --porcelain | wc -l) changes"
echo "3: prototype ops $(node -p "(require('$B/design/studio/prototype.json').ops||[]).length" 2>/dev/null), canvas files $(find "$B/design/studio/canvas" -type f 2>/dev/null | wc -l)"
build "$B" 3-after-dev && same 3-after-dev
# 2: the same prototype and canvas present, no studio session before the build
mv "$B/design/studio" "$OUT/studio-left"; mkdir -p "$B/design/studio"
cp -r "$OUT/studio-left/prototype.json" "$OUT/studio-left/canvas" "$B/design/studio/"
(cd "$B" && npm run predev > /dev/null 2>&1)
build "$B" 2-prototype-canvas && same 2-prototype-canvas
clean

cp "$B/vite.config.js" "$OUT/vite.config.js.orig"
sed -i -e '/from "site-kit\/studio\/vite"/d' -e 's/, studio()//' "$B/vite.config.js"
grep -q "studio()" "$B/vite.config.js" && echo "4: studio() still in vite.config.js"
build "$B" 4-no-plugin && same 4-no-plugin
(cd "$B" && git checkout -q -- vite.config.js)
echo "branch left clean: $(cd "$B" && git status --porcelain | wc -l) changes"
