#!/bin/bash
# Compila Hojea con la función "prueba" y ejecuta prueba.js en la ventana real, con una biblioteca vacía y aparte.
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
PY=$(command -v python3 || command -v python); "$PY" prueba/libros.py "$(cygpath -m "$T" 2>/dev/null || echo "$T")"
cargo build --locked --manifest-path src-tauri/Cargo.toml --features prueba,tauri/custom-protocol
W=$(cygpath -m "$T" 2>/dev/null || echo "$T"); X=
[ "$(uname)" = Linux ] && X="dbus-run-session -- xvfb-run -a"
cp prueba/prueba.js "$T/"
export HOJEA_DATOS=$W/datos HOJEA_PRUEBA=$W/prueba.js
$X "${CARGO_TARGET_DIR:-src-tauri/target}/debug/hojea" "$W/prueba.epub" "$W/camino.txt"
