<p align="center"><img src="marca/encabezado.svg" alt="Hojea" width="100%"></p>

# Hojea

[![Pruebas](https://github.com/andrwvaz2/hojea/actions/workflows/pruebas.yml/badge.svg)](https://github.com/andrwvaz2/hojea/actions/workflows/pruebas.yml)
[![Descargas](https://img.shields.io/github/downloads/andrwvaz2/hojea/total?label=descargas)](https://github.com/andrwvaz2/hojea/releases)

Lector de EPUB, PDF, MOBI, AZW3, FB2, TXT y CBZ para Android 8 o posterior, con subrayados, notas, diccionario sin conexión, lectura en voz alta y estadísticas. Gratis, sin anuncios, sin cuentas y sin permiso de internet.

<p align="center">
  <img src="docs/img/diccionario.webp" alt="Definición en español de una palabra" width="30%">
  <img src="docs/img/buscar.webp" alt="Búsqueda dentro del libro" width="30%">
  <img src="docs/img/bloqueo.webp" alt="Página bloqueada" width="30%">
</p>

## Qué hace

- **Lectura:** temas claro, sepia, noche y negro puro (OLED); tipografías integradas (Literata, Google Sans Flex, Atkinson Hyperlegible o la del libro); ajustes de tamaño, interlineado, márgenes y justificación; búsqueda dentro del libro, bloqueo de página, índice de capítulos y tiempo restante estimado según tu ritmo en cada libro.
- **Biblioteca:** importa archivos sueltos, carpetas completas o abre libros desde otras apps (*Abrir con* y *Compartir*). Vista en cuadrícula o lista, búsqueda por título o autor, filtros de avance y paletas de Material You (Android 12+) o seis paletas propias.
- **Notas y subrayados:** cuatro colores de subrayado, notas y marcadores en una sola pestaña, con opción para compartir las notas de un libro en Markdown agrupadas por capítulo.
- **Diccionario sin conexión:** al mantener presionada una palabra muestra definiciones en español (Wikcionario), sinónimos (RLA-ES), traducción español ↔ inglés (FreeDict) y definiciones en inglés (WordNet), reconociendo conjugaciones, irregulares y pronombres pegados. También puede buscar en otras apps instaladas o abrir Wikcionario en el navegador.
- **Lectura en voz alta:** usa solo voces descargadas en el teléfono, resalta la frase actual y cambia de página y capítulo automáticamente. Sigue leyendo con la pantalla apagada, con controles en la notificación, soporte para botones de audífonos, ajuste de velocidad y temporizador.
- **Estadísticas:** meta diaria, racha actual y mejor racha, gráficas por 7 días, 30 días o 12 meses y tiempo por libro. Solo cuenta mientras lees o escuchas.

## Formatos

| Formato | Soporte |
|---|---|
| EPUB (2 y 3) | Lectura adaptable con índice (`nav`/`ncx`), portada, subrayados, diccionario y voz. |
| PDF | Visor basado en `PDF.js` con carga por rangos, índice, zoom, modo noche, voz y archivos con contraseña (sin guardarla). |
| MOBI y AZW3 | Se convierten a EPUB dentro del teléfono una sola vez al importarlos (`foliate-js`), conservando portada, índice y enlaces. Solo sin DRM. |
| FB2 | Se convierte a EPUB al importarlo, conservando estructura, imágenes, poemas, epígrafes y notas al pie. |
| TXT | Se convierte a EPUB reconstruyendo párrafos y detectando capítulos e idioma. |
| CBZ | Visor de cómics (JPEG, PNG, WebP, GIF, BMP, AVIF) con zoom y lectura de `ComicInfo.xml`. |

## Privacidad

- No pide permiso de internet ni de almacenamiento general ([`AndroidManifest.xml`](android/AndroidManifest.xml)).
- Desactiva las métricas de WebView (`WebView.MetricsOptOut`) y el respaldo automático (`allowBackup="false"`).
- Los únicos tres permisos declarados (`FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK` y `WAKE_LOCK`) los concede Android sin preguntar y solo sirven para que la lectura en voz alta siga con la pantalla apagada.
- [`Speech.kt`](android/src/Speech.kt) descarta cualquier voz que requiera red o servidor para que el texto del libro nunca salga del teléfono.
- Los enlaces externos dentro de un libro piden confirmación antes de abrirse fuera de Hojea.

## Marca

El símbolo es un libro abierto con una página a medio pasar. Los archivos vectoriales, el ícono de la app, la vista previa para redes y las reglas de uso están en [`marca/`](marca/README.md).

| Color | Hex | Uso |
|---|---|---|
| Añil | `#3A4BA6` | Fondo del ícono y de la marca |
| Añil oscuro | `#2A3880` | Logotipo y texto sobre fondos claros |
| Coral | `#FFB59B` | Página que se pasa, sobre añil |
| Coral intenso | `#FF8F6B` | Página que se pasa, sobre fondos claros |
| Niebla | `#DDE1F0` | Fondos suaves |

La interfaz de la app sigue tomando sus colores de Material You y de las portadas.

## Estructura

- `android/src/MainActivity.kt`: ventana, selector de archivos y carpetas, colores del sistema, intents y WebView.
- `android/src/Core.kt`: biblioteca, marcadores, estadísticas y lectura de EPUB. No depende de Android.
- `android/src/Speech.kt`: voz del sistema sin internet, notificación y botones de audífonos.
- `web/src/`: interfaz (`main.js`, `style.css`, `theme.js`, `stats.js`) y motores de lectura (`epub.js`, `pdf.js`, `comic.js`).
- `web/src/convert.js`: convierte MOBI, AZW3, FB2 y TXT a EPUB al importarlos.
- `web/src/dict.js`, `web/dict.py`: diccionarios sin conexión (`web/wikcionario.py` actualiza las definiciones en español).
- `marca/`: logotipo, símbolo, ícono, imagen para redes y guía de uso.
- `test/`: pruebas en Chromium contra el mismo `Core.kt` y la misma interfaz que van en el APK, más pruebas en emulador.

## Compilar (Ubuntu 24.04)

No usa Gradle; se compila con las herramientas de Android y Kotlin de Ubuntu/Debian:

```bash
sudo apt install aapt apksigner zipalign dalvik-exchange libandroid-23-java android-sdk-platform-23 android-framework-res kotlin \
    dict-freedict-spa-eng dict-freedict-eng-spa mythes-es hunspell-es wordnet-base
cd web && npm install && cd ..
KS=/ruta/hojea.keystore KS_PASS=... ./build.sh
```

El APK firmado queda en `dist/Hojea-1.1.9.apk`. Con `DEBUG=1` genera un APK depurable para el emulador.

## Probar

```bash
sudo apt install libandroid-json-org-java calibre
pip install pillow reportlab
test/run.sh             # lectura, biblioteca y ajustes (ANIM=1: con animaciones)
test/run.sh nuevo.js    # formatos, notas, diccionario, voz y estadísticas
```

La voz se prueba con un motor simulado que emite los mismos eventos que `Speech.kt`.

Antes de la primera vez:

```bash
cd test && npm install && npx playwright install chromium
```

En cada cambio, [GitHub Actions](.github/workflows/pruebas.yml) corre estas pruebas y además `test/emulador.js`, que instala la app en emuladores de Android (API 33, 34 y 35) y la usa: importar, leer, girar, voz con la pantalla apagada y botón Atrás.

## Firma

Guarda `hojea.keystore` y su contraseña fuera del repositorio. Sin esa llave no se puede actualizar una app ya instalada.

## Licencia

Hojea se distribuye bajo la [GPL-3.0](LICENSE). Incluye código, tipografías y diccionarios de terceros (PDF.js, foliate-js, fflate, Material Color Utilities, Material Symbols, Literata, Google Sans Flex, Atkinson Hyperlegible, FreeDict, RLA-ES, Hunspell-es, WordNet y Wikcionario, este último bajo CC BY-SA 4.0); sus licencias van dentro del APK en `licenses/` y `dict/licencias/`.

Si te sirve, puedes apoyar el proyecto:

[<img src="marca/kofi.gif" alt="Apóyame en Ko-fi" width="300">](https://ko-fi.com/andrwv)
