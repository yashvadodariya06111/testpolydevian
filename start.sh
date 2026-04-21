#!/usr/bin/env bash
# Polymarket · Cosmos of Events — local launcher
# Запускает простой HTTP-сервер и открывает визуализацию в браузере по умолчанию.
set -euo pipefail

cd "$(dirname "$0")"

PORT="${PORT:-8765}"

echo "→ starting server on http://localhost:${PORT}/"
if command -v python3 >/dev/null 2>&1; then
  # open browser after small delay
  ( sleep 1 && xdg-open "http://localhost:${PORT}/" >/dev/null 2>&1 \
      || open "http://localhost:${PORT}/" >/dev/null 2>&1 \
      || true ) &
  exec python3 -m http.server "${PORT}"
elif command -v python >/dev/null 2>&1; then
  ( sleep 1 && xdg-open "http://localhost:${PORT}/" >/dev/null 2>&1 || true ) &
  exec python -m SimpleHTTPServer "${PORT}"
else
  echo "Need python3 to start the local server. Install it or open index.html another way."
  exit 1
fi
