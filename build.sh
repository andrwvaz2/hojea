#!/bin/bash
# Compila y firma el APK con herramientas de Ubuntu/Debian:
#   apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java android-sdk-platform-23 android-framework-res kotlin \
#     dict-freedict-spa-eng dict-freedict-eng-spa mythes-es hunspell-es wordnet-base
# Uso: KS_PASS=... ./build.sh
#      DEBUG=1 KS_PASS=... ./build.sh   (APK depurable, solo para las pruebas en emulador)
set -euo pipefail
cd "$(dirname "$0")"
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
# Los recursos de Android 14 hacen falta para atributos nuevos del manifiesto
RES=/usr/share/android-framework-res/framework-res.apk
STD=/usr/share/java/kotlin-stdlib.jar
rm -rf out && mkdir -p out/classes out/assets dist
sh web/build.sh && cp -r web/www out/assets/www
kotlinc -no-jdk -no-stdlib -jvm-target 1.6 -cp $JAR:$STD android/src -d out/classes
dalvik-exchange --dex --min-sdk-version=26 --output=out/classes.dex out/classes $STD
OUT=dist/Hojea-1.1.3.apk; MODE=
if [ -n "${DEBUG:-}" ]; then OUT=dist/Hojea-debug.apk; MODE=--debug-mode; fi
aapt package $MODE -f -M android/AndroidManifest.xml -S android/res -A out/assets -I $RES -0 woff2 -0 bcmap -F out/raw.apk
(cd out && aapt add raw.apk classes.dex >/dev/null)
zipalign -f 4 out/raw.apk out/aligned.apk
apksigner sign --ks "${KS:-hojea.keystore}" --ks-key-alias hojea --ks-pass env:KS_PASS --out $OUT out/aligned.apk
apksigner verify --verbose --min-sdk-version 26 $OUT
