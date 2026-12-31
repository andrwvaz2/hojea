#!/bin/sh
# Genera www/ con la misma interfaz y los mismos diccionarios que la app de Android.
set -e
cd "$(dirname "$0")"
[ -d ../web/node_modules ] || npm ci --prefix ../web
sh ../web/build.sh
rm -rf www && cp -r ../web/www www
rm -r www/pdf www/licenses/pdfjs.txt # el visor de PDF es solo de Android
