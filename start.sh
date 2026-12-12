#!/usr/bin/env bash
# Sobe o servidor local do Setlister e abre o browser.
# Uso: ./start.sh   (ou: bash start.sh)

cd "$(dirname "$0")"
PORT="${1:-8000}"
URL="http://localhost:${PORT}"

if curl -sf -o /dev/null "$URL"; then
    echo "Servidor já está rodando em $URL"
else
    echo "Subindo servidor em $URL ..."
    python3 -m http.server "$PORT" >/dev/null 2>&1 &
    sleep 1
fi

if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$URL" >/dev/null 2>&1 &
else
    echo "Abra manualmente: $URL"
fi
