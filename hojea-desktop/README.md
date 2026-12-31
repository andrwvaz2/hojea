<div align="center">
  <br>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../marca/logo-sobre-anil.svg">
    <img src="../marca/logo.svg" alt="Hojea" width="260">
  </picture>
  <p>
    <strong>Lee en calma. Sin que nadie te mire.</strong><br>
    Hojea para Windows, Linux y Mac: lector de EPUB, MOBI y TXT.<br>
    Gratis, de código abierto, sin anuncios, sin cuentas y sin conexión.
  </p>
  <p>
    <a href="#capturas">Capturas</a> ·
    <a href="#qué-hace">Funciones</a> ·
    <a href="#instalar">Instalar</a> ·
    <a href="#privacidad">Privacidad</a> ·
    <a href="#compilar">Compilar</a>
  </p>
</div>

---

## Capturas

<table>
  <tr>
    <td align="center" width="50%"><img src="capturas/biblioteca.png" alt="Biblioteca con portadas y avance de cada libro"><br><sub><b>Biblioteca</b></sub></td>
    <td align="center" width="50%"><img src="capturas/lectura.png" alt="Una frase seleccionada y los colores para resaltarla o anotarla"><br><sub><b>Lectura y resaltados</b></sub></td>
  </tr>
  <tr>
    <td align="center"><img src="capturas/diccionario.png" alt="Definición y sinónimos de una palabra sobre la página"><br><sub><b>Diccionario sin conexión</b></sub></td>
    <td align="center"><img src="capturas/apariencia.png" alt="Ajustes de letra, interlineado y tema sepia"><br><sub><b>Texto y temas</b></sub></td>
  </tr>
</table>

---

## Qué hace

| Área | Detalles |
|---|---|
| **Biblioteca** | Abre archivos sueltos o carpetas completas, o arrastra los libros a la ventana. Recuerda cada libro con su portada, tu avance y la última página que leíste. |
| **Lectura** | Índice de capítulos, avance, búsqueda dentro del libro, tamaño de letra, interlineado, márgenes, cuatro tipografías, temas claro, sepia, noche y negro, y pantalla completa. |
| **Resaltados y notas** | Cuatro colores, notas y marcadores guardados por libro. En la pestaña **Notas**, el botón de descarga de cada libro los exporta a un archivo de texto. |
| **Diccionario** | Doble clic en una palabra: definiciones en español, sinónimos, traducción español ↔ inglés y definiciones en inglés. Es el mismo diccionario de Hojea para Android y no usa internet. |
| **Lectura diaria** | Meta, racha y tiempo por libro. Se calcula y se queda en tu computadora. |

### Formatos

| Formato | Soporte |
|---|---|
| **EPUB** (2 y 3) | Índice, portada, resaltados y diccionario. |
| **MOBI / AZW3** | Se convierten a EPUB en tu computadora, una sola vez, al agregarlos. Solo sin DRM. |
| **TXT** | Se detectan capítulos, párrafos e idioma. |

### Teclado y ratón

| Acción | Cómo |
|---|---|
| Pasar página | <kbd>←</kbd> <kbd>→</kbd>, <kbd>Espacio</kbd>, la rueda del ratón o un clic en los márgenes |
| Mostrar u ocultar los controles | Clic en el texto |
| Diccionario | Doble clic en una palabra |
| Resaltar o anotar | Selecciona el texto |
| Buscar en el libro | <kbd>Ctrl</kbd> + <kbd>F</kbd> (<kbd>⌘</kbd> + <kbd>F</kbd> en Mac) |
| Pantalla completa | <kbd>F11</kbd>, o el botón junto al marcador |
| Regresar | <kbd>Esc</kbd> |

---

## Instalar

Descarga el archivo de tu sistema en [Releases](https://github.com/andrwvaz2/hojea/releases), en la versión llamada **Hojea para computadora**.

> [!NOTE]
> Los instaladores no llevan una firma de pago, así que Windows y macOS muestran una advertencia la primera vez. No significa que hayan encontrado algo malo, solo que no conocen a quien lo publica. Descárgalos únicamente de esta página; si quieres comprobar que el archivo es el original, compara su SHA-256 con el de `SHA256SUMS.txt`.

### Windows 10 y 11

1. Descarga el instalador `.exe` (o el `.msi`, si lo prefieres) y ábrelo.
2. Si aparece **«Windows protegió su PC»** (SmartScreen), haz clic en **Más información** y luego en **Ejecutar de todas formas**.
3. Si el navegador retiene la descarga, elige **Conservar** en el menú del archivo.

Hojea usa WebView2, un componente que Windows 11 y Windows 10 actualizado ya traen. Si falta, el instalador lo descarga de Microsoft: es el único momento en que se necesita internet.

### Linux

**Ubuntu 22.04, Debian 12 o posteriores** (`.deb`):

```bash
sudo apt install ./Hojea_1.0.0_amd64.deb
```

**Otras distribuciones** (`.AppImage`):

```bash
chmod +x Hojea_1.0.0_amd64.AppImage
./Hojea_1.0.0_amd64.AppImage
```

Si el AppImage avisa que falta FUSE, instala `libfuse2` (`libfuse2t64` en Ubuntu 24.04) o ábrelo con `--appimage-extract-and-run`.

### Mac (Apple Silicon e Intel, macOS 11 o posterior)

1. Abre el `.dmg` y arrastra **Hojea** a **Aplicaciones**.
2. Ábrela. macOS dirá que no pudo verificarla (Gatekeeper): elige **OK** o **Listo**, no la muevas a la papelera.
3. Ve a **Ajustes del Sistema → Privacidad y seguridad**, baja hasta el aviso sobre Hojea y haz clic en **Abrir de todos modos**.

En macOS 14 y anteriores también puedes hacer clic derecho en la app y elegir **Abrir**. Si macOS dice que la app está dañada, quita la marca de descarga desde la Terminal:

```bash
xattr -dr com.apple.quarantine /Applications/Hojea.app
```

---

## Privacidad

> [!IMPORTANT]
> Hojea **no hace peticiones a internet**. No hay cuentas, telemetría, anuncios ni búsqueda de actualizaciones.

- **Todo se queda en tu computadora.** Libros, notas y avance están en una sola carpeta:

  | Sistema | Carpeta |
  |---|---|
  | Windows | `%APPDATA%\io.github.andrwvaz2.hojea` |
  | Linux | `~/.local/share/io.github.andrwvaz2.hojea` |
  | Mac | `~/Library/Application Support/io.github.andrwvaz2.hojea` |

  Cópiala para hacer un respaldo; bórrala para eliminar todo.
- **Los libros no ejecutan código ni cargan nada de fuera**, aunque lo intenten: una política de seguridad bloquea sus programas y cualquier dirección que no sea del propio libro.
- **Los enlaces se abren en tu navegador, y solo si tú lo pides.** Los que vienen dentro de un libro, y el de Wikcionario, preguntan antes.
- **Tu sistema va por su cuenta.** La ventana usa el motor web del sistema (WebView2, WebKitGTK o WebKit); sus actualizaciones dependen de Microsoft, de tu distribución o de Apple, no de Hojea.

---

## Compilar

Necesitas [Rust](https://rustup.rs), Node 20 o posterior y las [dependencias de Tauri](https://v2.tauri.app/start/prerequisites/). La interfaz y los diccionarios se arman en Ubuntu o Debian:

```bash
sudo apt install libwebkit2gtk-4.1-dev librsvg2-dev patchelf \
    dict-freedict-spa-eng dict-freedict-eng-spa mythes-es hunspell-es wordnet-base
./interfaz.sh
npx @tauri-apps/cli@2.13.1 build --bundles deb,appimage
```

En Windows y Mac, copia aquí la carpeta `www/` que genera `interfaz.sh` y ejecuta solo el último comando, con `--bundles msi,nsis` o `--bundles dmg --target universal-apple-darwin`.

Pruebas:

```bash
cargo test --manifest-path src-tauri/Cargo.toml   # biblioteca y archivos
prueba/correr.sh                                  # la ventana real, con un libro que intenta salir a la red
```

[GitHub Actions](../.github/workflows/escritorio.yml) compila los tres sistemas. Una etiqueta `escritorio-v1.0.0` deja además los instaladores en un release en borrador.

<details>
<summary><b>Estructura</b></summary>

- `../web/` — interfaz, lector, conversor y diccionarios, compartidos con Android. Lo propio de computadora se distingue con `PC`.
- `src-tauri/src/core.rs` — biblioteca y archivos; el equivalente de `Core.kt`.
- `src-tauri/src/main.rs` — ventana, diálogos de archivo y el esquema interno `hojea://`. No abre ningún puerto.
- `src-tauri/src/puente.js` — conecta la interfaz con Rust.
- `licencias.py` — reúne los avisos de las bibliotecas de Rust; ejecútalo al cambiar `Cargo.lock`.
- `prueba/` — prueba dentro de la ventana real.

</details>

---

## Licencia y apoyo

[GPL-3.0](../LICENSE), igual que Hojea para Android. Las licencias de tipografías, bibliotecas y diccionarios se instalan junto con la app, en `licencias/`.

<div align="center">
  <br>
  <p>Hojea es gratis y lo seguirá siendo. Si te sirve, puedes apoyar el proyecto:</p>
  <a href="https://ko-fi.com/andrwv"><img src="../marca/kofi.gif" alt="Apóyame en Ko-fi" width="240"></a>
</div>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="../.github/mostaza/mostaza-claro.svg">
    <img src="../.github/mostaza/mostaza-color.svg" alt="Mostaza" width="160">
  </picture>
  <br>
  <sub>una app de Mostaza · De lo pequeño, fruto</sub>
</p>
