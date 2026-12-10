#!/usr/bin/env bash
# Regenerate every bench reference, run the browser engine against it, and write web/models.json.
# Run from anywhere:  bash playground/tools/parity.sh      (needs: python3 + mujoco==4.0.1, node >= 20)
set -euo pipefail
PG="$(cd "$(dirname "$0")/.." && pwd)"; REPO="$(cd "$PG/.." && pwd)"; W="$PG/parity-out"; T="$PG/tools"
# Python: $PYTHON if set, else the repository's own .venv, else python3 on PATH. It must import numpy and mujoco.
PY="${PYTHON:-}"; if [ -z "$PY" ]; then if [ -x "$REPO/.venv/bin/python" ]; then PY="$REPO/.venv/bin/python"; else PY="$(command -v python3)"; fi; fi
"$PY" -c "import numpy, mujoco" 2>/dev/null || { echo "parity.sh: $PY cannot import numpy and mujoco. Install them there, or set PYTHON=/path/to/python." >&2; exit 1; }
echo "parity.sh: using $PY ($("$PY" -c 'import mujoco; print("mujoco", mujoco.__version__)'))"
mkdir -p "$W"; cd "$PG"; [ -d node_modules ] || npm ci
"$PY" "$T/gen_models.py"              "$REPO" "$W/models_full.json"
"$PY" "$T/ref_xml_cases.py"           "$REPO" "$W/xml_cases.json"
"$PY" "$T/ref_baseline.py"            "$REPO" "$W/models_full.json" "$W/ref_baseline.json"
"$PY" "$T/ref_contact_reafference.py" "$REPO" "$W/ref_contact_reafference.json"
"$PY" "$T/ref_terrain.py"             "$REPO" "$W/ref_terrain.json"
"$PY" "$T/floors.py"                  "$REPO" "$W"
node "$T/parity_xml.mjs" "$W"; node "$T/parity_baseline.mjs" "$W"; node "$T/parity_contact.mjs" "$W"; node "$T/parity_terrain.mjs" "$W"
"$PY" "$T/build_data.py" "$W" "$PG/web/models.json"
