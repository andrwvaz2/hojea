#!/bin/bash
# Compila Core.kt para escritorio y levanta el servidor de pruebas: server.sh <datos> <puerto>
cd "$(dirname "$0")/.."; mkdir -p out/jvm
J=/usr/share/java; CP=/usr/share/java/json-android.jar:$J/kotlin-stdlib.jar
kotlinc -no-stdlib -cp $CP android/src/Core.kt -d out/jvm && javac -cp out/jvm:$CP -d out/jvm test/Server.java
exec java -cp out/jvm:$CP Server web/www "$1" "$2"
