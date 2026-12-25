package io.github.andrwvaz2.hojea

import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.io.RandomAccessFile
import java.net.URLDecoder
import java.security.MessageDigest
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

class Resource(val mime: String, val stream: InputStream, val headers: Map<String, String>)

/**
 * Datos y archivos de la app. No depende de Android a propósito:
 * las pruebas de escritorio ejecutan exactamente este mismo código.
 */
class Core(private val dir: File, private val asset: (String) -> InputStream?) {
    private val booksDir = File(dir, "books").apply { mkdirs() }
    private val coversDir = File(dir, "covers").apply { mkdirs() }
    private val dbFile = File(dir, "library.json")
    private val db: JSONObject = load()
    private var zipId: String? = null
    private var zip: ZipFile? = null
    private var build: Build? = null

    private class Build(val id: String, val file: File) {
        val zos = ZipOutputStream(FileOutputStream(file)).apply { setLevel(3) }
        val seen = HashSet<String>()
    }

    init {
        // Restos de importaciones interrumpidas.
        booksDir.listFiles()?.filter { it.name.endsWith(".tmp") }?.forEach { it.delete() }
    }

    // ---------- almacenamiento ----------

    private fun load(): JSONObject {
        for (f in listOf(dbFile, File(dir, "library.json.bak"))) {
            try {
                if (f.exists()) return normalize(JSONObject(f.readText()))
            } catch (e: Exception) { /* se intenta con el respaldo */ }
        }
        return normalize(JSONObject())
    }

    private fun normalize(o: JSONObject): JSONObject {
        if (o.optJSONObject("books") == null) o.put("books", JSONObject())
        if (o.optJSONObject("marks") == null) o.put("marks", JSONObject())
        if (o.optJSONObject("days") == null) o.put("days", JSONObject())
        if (o.optJSONObject("settings") == null) o.put("settings", JSONObject())
        return o
    }

    private fun save() {
        val tmp = File(dir, "library.json.new")
        FileOutputStream(tmp).use {
            it.write(db.toString().toByteArray(Charsets.UTF_8))
            it.fd.sync()
        }
        val bak = File(dir, "library.json.bak")
        if (dbFile.exists()) { bak.delete(); dbFile.renameTo(bak) }
        if (!tmp.renameTo(dbFile)) throw IllegalStateException("no se pudo guardar la biblioteca")
    }

    private val books get() = db.getJSONObject("books")
    private val marks get() = db.getJSONObject("marks")

    private fun bookFile(id: String): File {
        val b = books.getJSONObject(id)
        return File(booksDir, id + "." + b.getString("type"))
    }

    private fun keysOf(o: JSONObject): List<String> = o.keys().asSequence().map { it.toString() }.toList()

    private fun merge(into: JSONObject, patch: JSONObject) {
        for (k in keysOf(patch)) into.put(k, patch.get(k))
    }

    // ---------- llamadas desde la interfaz ----------

    @Synchronized
    fun call(method: String, a: JSONObject): Any = when (method) {
        "state" -> JSONObject(db.toString())
        "settings" -> { merge(db.getJSONObject("settings"), a); save(); true }
        "updateBook" -> {
            val b = books.optJSONObject(a.getString("id"))
            if (b != null) { merge(b, a.getJSONObject("patch")); save() }
            b != null
        }
        "deleteBook" -> { deleteBook(a.getString("id")); true }
        "putMark" -> { marks.put(a.getString("id"), a); save(); true }
        "deleteMark" -> { marks.remove(a.getString("id")); save(); true }
        "setCover" -> {
            val id = a.getString("id")
            books.getJSONObject(id)
            File(coversDir, "$id.jpg").writeBytes(base64(a.getString("data")))
            true
        }
        // Estadísticas: un registro por día ("2026-12-24").
        "putDay" -> { db.getJSONObject("days").put(a.getString("day"), a.getJSONObject("data")); save(); true }
        // MOBI, AZW3, FB2 y TXT se convierten una sola vez a EPUB al importarlos.
        "buildStart" -> {
            val id = a.getString("id")
            books.getJSONObject(id)
            abortBuild()
            build = Build(id, File.createTempFile("conv", ".tmp", booksDir))
            true
        }
        "buildEntry" -> {
            val b = build ?: throw IllegalStateException("sin conversión en curso")
            val name = a.getString("name")
            if (b.seen.add(name)) {
                b.zos.putNextEntry(ZipEntry(name))
                b.zos.write(if (a.has("b64")) base64(a.getString("b64")) else a.getString("text").toByteArray(Charsets.UTF_8))
                b.zos.closeEntry()
            }
            true
        }
        "buildAbort" -> { abortBuild(); true }
        "buildEnd" -> {
            val b = build ?: throw IllegalStateException("sin conversión en curso")
            b.zos.close()
            build = null
            val book = books.getJSONObject(b.id)
            val old = bookFile(b.id)
            if (!b.file.renameTo(File(booksDir, b.id + ".epub"))) throw IllegalStateException("no se pudo convertir")
            book.put("format", book.getString("type")).put("type", "epub")
            save()
            old.delete()
            true
        }
        "entries" -> {
            val o = JSONObject()
            val z = open(a.getString("id"))
            for (e in z.entries()) if (!e.isDirectory) o.put(e.name, e.size)
            o
        }
        else -> throw IllegalArgumentException("método desconocido: $method")
    }

    private fun abortBuild() {
        val b = build ?: return
        build = null
        try { b.zos.close() } catch (e: Exception) { }
        b.file.delete()
    }

    private fun deleteBook(id: String) {
        if (!books.has(id)) return
        if (zipId == id) closeZip()
        bookFile(id).delete()
        File(coversDir, "$id.jpg").delete()
        books.remove(id)
        val gone = keysOf(marks).filter { marks.getJSONObject(it).optString("book") == id }
        gone.forEach { marks.remove(it) }
        save()
    }

    /** Copia el archivo a la biblioteca. Devuelve {book}, {dup} o {err}. */
    fun importStream(name: String, input: InputStream): JSONObject {
        val tmp = File.createTempFile("imp", ".tmp", booksDir)
        try {
            val sha = MessageDigest.getInstance("SHA-1")
            FileOutputStream(tmp).use { out ->
                val buf = ByteArray(65536)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    sha.update(buf, 0, n)
                    out.write(buf, 0, n)
                }
            }
            val type = detect(tmp, name) ?: return JSONObject().put("err", "formato").put("name", name)
            val id = sha.digest().joinToString("") { "%02x".format(it) }.substring(0, 20)
            synchronized(this) {
                if (books.has(id)) return JSONObject().put("dup", id).put("name", name)
                if (!tmp.renameTo(File(booksDir, "$id.$type"))) throw IllegalStateException("no se pudo copiar")
                val b = JSONObject()
                    .put("id", id).put("type", type)
                    .put("title", name.replace(Regex("\\.(epub|pdf|mobi|azw3?|prc|fb2(\\.zip)?|txt|cbz|zip)$", RegexOption.IGNORE_CASE), "").replace('_', ' ').trim())
                    .put("author", "").put("size", File(booksDir, "$id.$type").length())
                    .put("added", System.currentTimeMillis()).put("opened", 0)
                    .put("progress", 0).put("ready", false)
                books.put(id, b)
                save()
                return JSONObject().put("book", JSONObject(b.toString()))
            }
        } finally {
            tmp.delete()
        }
    }

    private fun detect(f: File, name: String): String? {
        val head = ByteArray(4096)
        val n = FileInputStream(f).use { it.read(head) }
        if (n < 1) return null
        val start = String(head, 0, n, Charsets.ISO_8859_1)
        if (start.take(1024).contains("%PDF-")) return "pdf"
        if (start.startsWith("PK")) return detectZip(f)
        if (n >= 68 && start.substring(60, 68) == "BOOKMOBI") return "mobi"
        val plain = start.replace("\u0000", "")
        if (plain.contains("<FictionBook")) return "fb2"
        val lower = name.toLowerCase()
        if (lower.endsWith(".fb2") && plain.contains("<?xml")) return "fb2"
        if (lower.endsWith(".txt") || lower.endsWith(".text")) {
            val utf16 = start.startsWith("\u00ff\u00fe") || start.startsWith("\u00fe\u00ff")
            if (utf16 || !start.contains('\u0000')) return "txt"
        }
        return null
    }

    private fun detectZip(f: File): String? {
        try {
            var fb2: ByteArray? = null
            ZipFile(f).use { z ->
                if (z.getEntry("META-INF/container.xml") != null) return "epub"
                val files = z.entries().asSequence().filter { !it.isDirectory && !it.name.startsWith("__MACOSX") }.toList()
                val inner = files.filter { it.name.endsWith(".fb2", true) }
                if (inner.size == 1) fb2 = z.getInputStream(inner[0]).use { it.readBytes() }
                else {
                    val images = files.count { isImage(it.name) }
                    return if (images > 0 && images * 2 >= files.size) "cbz" else null
                }
            }
            f.writeBytes(fb2!!)
            return "fb2"
        } catch (e: Exception) { return null }
    }

    // ---------- recursos para el WebView ----------

    private fun closeZip() { try { zip?.close() } catch (e: Exception) {}; zip = null; zipId = null }

    private fun open(id: String): ZipFile {
        if (zipId != id) { closeZip(); zip = ZipFile(bookFile(id)); zipId = id }
        return zip!!
    }

    fun resource(rawPath: String, query: String?): Resource? {
        val path = rawPath.trimStart('/')
        return when {
            path.startsWith("b/") -> {
                val rest = path.substring(2)
                val id = rest.substringBefore('/')
                epubEntry(id, decode(rest.substringAfter('/', "")), query == "html")
            }
            path.startsWith("raw/") -> raw(path.substring(4))
            path.startsWith("covers/") -> {
                val id = path.substring(7).removeSuffix(".jpg")
                if (!id.matches(Regex("[0-9a-f]+"))) return null
                val f = File(coversDir, "$id.jpg")
                if (f.exists()) Resource("image/jpeg", FileInputStream(f), CACHE) else null
            }
            else -> {
                val p = if (path.isEmpty()) "index.html" else decode(path)
                if (p.contains("..")) return null
                asset(p)?.let { Resource(mime(p), it, APP) }
            }
        }
    }

    @Synchronized
    private fun epubEntry(id: String, name: String, asHtml: Boolean): Resource? {
        if (!books.has(id)) return null
        val z = open(id)
        val e = z.getEntry(name)
            ?: z.entries().asSequence().firstOrNull { it.name.equals(name, ignoreCase = true) }
            ?: return null
        // Se lee completo: el zip puede cerrarse antes de que el WebView termine.
        val bytes = z.getInputStream(e).use { it.readBytes() }
        val m = if (asHtml) "text/html" else mime(name)
        return Resource(m, ByteArrayInputStream(bytes), BOOK)
    }

    private fun raw(spec: String): Resource? {
        val (id, range) = spec.split('/').let { if (it.size == 2) it else return null }
        val f = synchronized(this) { if (books.has(id)) bookFile(id) else return null }
        val start = range.substringBefore('-').toLong()
        val end = minOf(range.substringAfter('-').toLong(), f.length())
        if (start < 0 || end <= start || end - start > 16 * 1024 * 1024) return null
        val buf = ByteArray((end - start).toInt())
        RandomAccessFile(f, "r").use { it.seek(start); it.readFully(buf) }
        return Resource("application/octet-stream", ByteArrayInputStream(buf), APP)
    }

    companion object {
        private const val APP_CSP = "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
            "script-src 'self' blob: 'wasm-unsafe-eval'; worker-src 'self' blob:; font-src 'self' data: blob:; " +
            "object-src 'none'; form-action 'none'"
        // Los libros nunca ejecutan código ni salen a la red.
        private const val BOOK_CSP = "default-src 'self' data: blob:; style-src 'self' 'unsafe-inline' data:; " +
            "script-src 'none'; object-src 'none'; frame-src 'none'; form-action 'none'"
        private val APP = mapOf("Content-Security-Policy" to APP_CSP, "Cache-Control" to "no-store",
            "X-Content-Type-Options" to "nosniff")
        private val BOOK = mapOf("Content-Security-Policy" to BOOK_CSP, "Cache-Control" to "no-store")
        private val CACHE = mapOf("Cache-Control" to "max-age=86400")

        fun isImage(name: String) = Regex("\\.(jpe?g|png|webp|gif|bmp|avif)$", RegexOption.IGNORE_CASE).containsMatchIn(name)

        /** Extensiones que se buscan al importar una carpeta. Los .txt no: casi siempre son otra cosa. */
        fun isBook(name: String) = Regex("\\.(epub|pdf|mobi|azw3?|prc|fb2|fb2\\.zip|cbz)$", RegexOption.IGNORE_CASE).containsMatchIn(name)

        // URLDecoder trata "+" como espacio; en una ruta es un signo literal.
        fun decode(s: String): String = URLDecoder.decode(s.replace("+", "%2B"), "UTF-8")

        fun mime(name: String): String = when (name.substringAfterLast('.', "").toLowerCase()) {
            "html" -> "text/html"
            "htm", "xhtml", "xht" -> "application/xhtml+xml"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "svg" -> "image/svg+xml"
            "jpg", "jpeg" -> "image/jpeg"
            "png" -> "image/png"
            "gif" -> "image/gif"
            "webp" -> "image/webp"
            "bmp" -> "image/bmp"
            "avif" -> "image/avif"
            "txt" -> "text/plain"
            "woff2" -> "font/woff2"
            "woff" -> "font/woff"
            "ttf" -> "font/ttf"
            "otf" -> "font/otf"
            "xml", "opf", "ncx" -> "application/xml"
            else -> "application/octet-stream"
        }

        fun base64(s: String): ByteArray {
            val abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
            val map = IntArray(128) { -1 }
            abc.forEachIndexed { i, c -> map[c.toInt()] = i }
            val out = java.io.ByteArrayOutputStream(s.length * 3 / 4)
            var acc = 0
            var bits = 0
            for (c in s) {
                val v = if (c.toInt() < 128) map[c.toInt()] else -1
                if (v < 0) continue
                acc = (acc shl 6) or v
                bits += 6
                if (bits >= 8) { bits -= 8; out.write((acc shr bits) and 0xff) }
            }
            return out.toByteArray()
        }
    }
}
