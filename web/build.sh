#!/bin/sh
# Genera www/ (interfaz) a partir de src/
set -e
cd "$(dirname "$0")"
rm -rf www && mkdir -p www/fonts www/pdf
npx esbuild src/main.js --bundle --format=iife --target=chrome80 --minify --loader:.svg=text --charset=utf8 --outfile=www/app.js --log-level=warning
npx esbuild src/style.css --minify --target=chrome80 --outfile=www/style.css --log-level=warning
cp static/index.html www/
F=node_modules/@fontsource-variable; A=node_modules/@fontsource/atkinson-hyperlegible/files
cp $F/google-sans-flex/files/google-sans-flex-latin-rond-normal.woff2 www/fonts/sans.woff2
cp $F/literata/files/literata-latin-wght-normal.woff2 www/fonts/literata.woff2
cp $F/literata/files/literata-latin-wght-italic.woff2 www/fonts/literata-italic.woff2
cp $A/atkinson-hyperlegible-latin-400-normal.woff2 www/fonts/atkinson.woff2
cp $A/atkinson-hyperlegible-latin-400-italic.woff2 www/fonts/atkinson-italic.woff2
cp $A/atkinson-hyperlegible-latin-700-normal.woff2 www/fonts/atkinson-bold.woff2
cp $F/google-sans-flex/files/google-sans-flex-latin-ext-rond-normal.woff2 www/fonts/sans-ext.woff2
cp $F/literata/files/literata-latin-ext-wght-normal.woff2 www/fonts/literata-ext.woff2
cp $F/literata/files/literata-latin-ext-wght-italic.woff2 www/fonts/literata-italic-ext.woff2
cp $A/atkinson-hyperlegible-latin-ext-400-normal.woff2 www/fonts/atkinson-ext.woff2
cp $A/atkinson-hyperlegible-latin-ext-400-italic.woff2 www/fonts/atkinson-italic-ext.woff2
cp $A/atkinson-hyperlegible-latin-ext-700-normal.woff2 www/fonts/atkinson-bold-ext.woff2
P=node_modules/pdfjs-dist
cp $P/legacy/build/pdf.min.mjs $P/legacy/build/pdf.worker.min.mjs www/pdf/
cp -r $P/cmaps $P/standard_fonts www/pdf/
mkdir www/licenses
cp $P/LICENSE www/licenses/pdfjs.txt; cp $F/google-sans-flex/LICENSE www/licenses/google-sans-flex.txt; cp $F/literata/LICENSE www/licenses/literata.txt
cp node_modules/@fontsource/atkinson-hyperlegible/LICENSE www/licenses/atkinson.txt; cp node_modules/@material/material-color-utilities/LICENSE www/licenses/material-color-utilities.txt; cp node_modules/@material-symbols/svg-400/LICENSE www/licenses/material-symbols.txt
cp node_modules/foliate-js/LICENSE www/licenses/foliate-js.txt; cp node_modules/fflate/LICENSE www/licenses/fflate.txt
python3 dict.py www/dict
