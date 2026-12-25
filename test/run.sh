#!/bin/bash
# Prueba completa: genera libros, levanta el servidor y ejecuta e2e.js
cd "$(dirname "$0")"; rm -rf /tmp/hd; pkill -f 'Server web/www /tmp/hd' ; [ -f files/comic.cbz ] || python3 make.py
nohup ./server.sh /tmp/hd 8765 >/tmp/server.log 2>&1 &
until curl -s -o /dev/null --noproxy '*' localhost:8765/; do sleep 1; done; node ${1:-e2e.js}; r=$?; pkill -f 'Server web/www /tmp/hd'; exit $r
