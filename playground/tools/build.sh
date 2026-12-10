#!/usr/bin/env bash
# Assemble a deployable static site in playground/dist: page + pinned vendor files + the CSP patch.
set -euo pipefail
PG="$(cd "$(dirname "$0")/.." && pwd)"; D="$PG/dist"; cd "$PG"; [ -d node_modules ] || npm ci
rm -rf "$D"; mkdir -p "$D"
cp web/index.html web/app.js web/smn.js web/crawler_xml.js web/models.json "$D/"
cp node_modules/@mujoco/mujoco/mujoco.js node_modules/@mujoco/mujoco/mujoco.wasm "$D/"
cp node_modules/three/build/three.module.js node_modules/three/build/three.core.js node_modules/three/examples/jsm/controls/OrbitControls.js "$D/"
( cd "$D" && patch -p1 < "$PG/patches/mujoco-js-noeval.patch" )
# the two-layer disk page: its own sources + the same vendor files
mkdir -p "$D/disk"
cp disk/web/index.html disk/web/app.js disk/web/disk.js disk/web/disk.json "$D/disk/"
cp "$D/mujoco.js" "$D/mujoco.wasm" "$D/three.module.js" "$D/three.core.js" "$D/OrbitControls.js" "$D/disk/"
# the closed-bodies page (exploratory): its own sources + the bench ports it imports + the same vendor files
mkdir -p "$D/closed"
cp closed/web/index.html closed/web/app.js closed/web/closed.js closed/web/closed.json web/smn.js web/crawler_xml.js "$D/closed/"
cp "$D/mujoco.js" "$D/mujoco.wasm" "$D/three.module.js" "$D/three.core.js" "$D/OrbitControls.js" "$D/closed/"
echo "built $D  — serve it with:  python3 -m http.server -d $D 8000"
echo "  playground:      http://localhost:8000/"
echo "  two-layer disk:  http://localhost:8000/disk/"
echo "  ring & spoked disk (exploratory):  http://localhost:8000/closed/"
