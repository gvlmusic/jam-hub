#!/bin/bash
# Подвійний клік: запускає JAM HUB на цьому комп'ютері і відкриває його в Chrome.
cd "$(dirname "$0")"
python3 -m http.server 8080 --bind 127.0.0.1 >/dev/null 2>&1 &
S=$!; trap "kill $S" EXIT
sleep 1; open -a "Google Chrome" "http://localhost:8080/"
echo "JAM HUB працює: http://localhost:8080  (закрий це вікно, щоб зупинити)"; wait $S
