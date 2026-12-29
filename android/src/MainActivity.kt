package io.github.andrwvaz2.hojea

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.util.Log
import android.graphics.Rect
import android.view.ActionMode
import android.view.KeyEvent
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import java.lang.reflect.InvocationHandler
import java.lang.reflect.Proxy
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.InputStream
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private lateinit var web: WebView
    private lateinit var core: Core
    private lateinit var speech: Speech
    @Volatile private var ownMenu = false
    private val worker = Executors.newSingleThreadExecutor()
    private var insets = JSONObject("{\"t\":24,\"b\":16,\"l\":0,\"r\":0}")
    @Volatile private var uiReady = false
    private val pending = ArrayList<Pair<String, String>>()
    private var barsDark = false
    private var barsHidden = false

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        allowOddZipPaths()
        core = Core(filesDir) { p ->
            try { assets.open("www/$p") } catch (e: java.io.IOException) { null }
        }

        speech = Speech(applicationContext) { emit("tts", it) }

        window.addFlags(FLAG_DRAWS_SYSTEM_BARS)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        if (Build.VERSION.SDK_INT >= 29) {
            reflect { window.javaClass.getMethod("setNavigationBarContrastEnforced", java.lang.Boolean.TYPE).invoke(window, false) }
        }
        if (Build.VERSION.SDK_INT >= 28) {
            // Usa también la zona de la cámara en pantalla completa.
            reflect {
                val lp = window.attributes
                lp.javaClass.getField("layoutInDisplayCutoutMode").setInt(lp, 1)
                window.attributes = lp
            }
        }

        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) WebView.setWebContentsDebuggingEnabled(true)
        web = ReaderWebView(this)
        web.setBackgroundColor(if (isDark()) 0xFF111318.toInt() else 0xFFF9F9FF.toInt())
        web.overScrollMode = View.OVER_SCROLL_NEVER
        web.isVerticalScrollBarEnabled = false
        web.isHorizontalScrollBarEnabled = false
        web.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            textZoom = 100
            setSupportZoom(false)
        }
        web.addJavascriptInterface(Bridge(), "Native")
        web.setWebViewClient(Client())
        web.setWebChromeClient(object : WebChromeClient() { // <input type=file>: elegir la portada
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                chooser?.onReceiveValue(null); chooser = callback
                try { startActivityForResult(params.createIntent(), REQ_IMAGE) } catch (e: Exception) { chooser = null; return false }
                return true
            }
        })
        web.setOnApplyWindowInsetsListener { _, wi ->
            // Los márgenes "estables" no cambian al ocultar las barras, así el texto no brinca.
            val d = resources.displayMetrics.density
            var t = wi.stableInsetTop; var b = wi.stableInsetBottom; var l = wi.stableInsetLeft; var r = wi.stableInsetRight
            // La app dibuja junto a la cámara, así que su hueco también es margen (Android 9+).
            // shortcut: PDF y cómic ocupan todo el ancho; añadir margen ahí si la cámara llega a tapar algo.
            if (Build.VERSION.SDK_INT >= 28) reflect {
                val cut = wi.javaClass.getMethod("getDisplayCutout").invoke(wi)
                if (cut != null) {
                    fun safe(side: String) = cut.javaClass.getMethod("getSafeInset$side").invoke(cut) as Int
                    t = maxOf(t, safe("Top")); b = maxOf(b, safe("Bottom")); l = maxOf(l, safe("Left")); r = maxOf(r, safe("Right"))
                }
            }
            insets = JSONObject()
                .put("t", Math.round(t / d)).put("b", Math.round(b / d))
                .put("l", Math.round(l / d)).put("r", Math.round(r / d))
            emit("config", config())
            wi
        }
        setContentView(web)
        applyBars()
        web.loadUrl("$ORIGIN/index.html")
        if (state == null) handleIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIntent(intent)
    }

    override fun onConfigurationChanged(c: Configuration) {
        super.onConfigurationChanged(c)
        emit("config", config())
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        emit("config", config()) // los colores del fondo de pantalla pudieron cambiar
    }

    override fun onPause() {
        // Con la lectura en voz alta activa la página debe seguir trabajando.
        if (!speech.active) web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        speech.close()
        worker.shutdown()
        web.destroy()
        super.onDestroy()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyBars()
    }

    /** Con la app en pantalla, el WebView se queda con los botones de los audífonos; aquí se atienden antes. */
    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        if (speech.active) {
            val cmd = when (e.keyCode) {
                KeyEvent.KEYCODE_HEADSETHOOK, KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE -> if (speech.playing) "pause" else "play"
                KeyEvent.KEYCODE_MEDIA_PLAY -> "play"
                KeyEvent.KEYCODE_MEDIA_PAUSE -> "pause"
                KeyEvent.KEYCODE_MEDIA_STOP -> "stop"
                KeyEvent.KEYCODE_MEDIA_NEXT -> "next"
                KeyEvent.KEYCODE_MEDIA_PREVIOUS -> "prev"
                else -> null
            }
            if (cmd != null) {
                if (e.action == KeyEvent.ACTION_DOWN && e.repeatCount == 0) speech.control(cmd)
                return true
            }
        }
        return super.dispatchKeyEvent(e)
    }

    // Antes de Android 13. Desde ahí llega por setBack().
    override fun onBackPressed() {
        if (!uiReady) { super.onBackPressed(); return }
        back()
    }

    private fun back() = web.evaluateJavascript("window.onBack ? onBack() : false") { r -> if (r != "true") finish() }

    private var chooser: ValueCallback<Array<Uri>>? = null
    private var backCallback: Any? = null
    private var backOn = false

    // Solo se registra cuando hay algo que cerrar; sin él, Android anima la salida de la app.
    // Por reflexión: el android.jar con el que se compila es anterior a estas clases.
    private fun setBack(on: Boolean) {
        if (Build.VERSION.SDK_INT < 33 || on == backOn) return
        reflect {
            val type = Class.forName("android.window.OnBackInvokedCallback")
            val owner = Class.forName("android.window.OnBackInvokedDispatcher")
            val dispatcher = javaClass.getMethod("getOnBackInvokedDispatcher").invoke(this)
            val callback = backCallback ?: Proxy.newProxyInstance(type.classLoader, arrayOf(type), InvocationHandler { p, method, args ->
                when (method.name) {
                    "onBackInvoked" -> { back(); null }
                    "hashCode" -> System.identityHashCode(p)
                    "equals" -> p === args[0]
                    "toString" -> "Atrás"
                    else -> null
                }
            }).also { backCallback = it }
            if (on) owner.getMethod("registerOnBackInvokedCallback", Integer.TYPE, type).invoke(dispatcher, 0, callback)
            else owner.getMethod("unregisterOnBackInvokedCallback", type).invoke(dispatcher, callback)
            backOn = on
        }
    }

    // ---------- interfaz <-> sistema ----------

    private fun emit(type: String, data: Any) {
        runOnUiThread {
            if (!uiReady) pending.add(Pair(type, data.toString()))
            else send(type, data.toString())
        }
    }

    private fun send(type: String, json: String) {
        // U+2028/2029 son válidos en JSON pero cortan líneas en JavaScript antiguo.
        val safe = json.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
        web.evaluateJavascript("onNative(${JSONObject.quote(type)},$safe)", null)
    }

    private fun isDark() =
        resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    private fun config(): JSONObject {
        val o = JSONObject().put("dark", isDark()).put("insets", insets)
            .put("fontScale", resources.configuration.fontScale.toDouble())
            .put("version", packageManager.getPackageInfo(packageName, 0).versionName)
        if (Build.VERSION.SDK_INT >= 31) {
            val p = JSONObject()
            for (n in listOf("accent1", "accent2", "accent3", "neutral1", "neutral2")) {
                val id = resources.getIdentifier("system_${n}_600", "color", "android")
                if (id != 0) p.put(n, String.format("#%06x", getColor(id) and 0xFFFFFF))
            }
            if (p.length() == 5) o.put("palette", p)
        }
        return o
    }

    private fun applyBars() {
        var f = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
            View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        if (!barsDark) f = f or 0x2000 or 0x10 // LIGHT_STATUS_BAR, LIGHT_NAVIGATION_BAR
        if (barsHidden) f = f or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        window.decorView.systemUiVisibility = f
    }

    inner class Bridge {
        @JavascriptInterface
        fun call(method: String, json: String): String = try {
            val a = JSONObject(json)
            val r: Any = when (method) {
                "ready" -> { runOnUiThread { uiReady = true; pending.forEach { send(it.first, it.second) }; pending.clear() }; config() }
                "pickFiles" -> { runOnUiThread { pickFiles() }; true }
                "pickFolder" -> { runOnUiThread { pickFolder() }; true }
                "back" -> { val on = a.getBoolean("on"); runOnUiThread { setBack(on) }; true }
                "openUrl" -> { runOnUiThread { openUrl(a.getString("url")) }; true }
                "tts" -> { runOnUiThread { speech.command(a) }; true }
                "copy" -> {
                    runOnUiThread {
                        (getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).primaryClip = ClipData.newPlainText("Hojea", a.getString("text"))
                    }
                    true
                }
                "share" -> {
                    val i = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, a.getString("text"))
                        .putExtra(Intent.EXTRA_SUBJECT, a.optString("subject"))
                    open(Intent.createChooser(i, null)); true
                }
                "shareImage" -> { // la imagen de "Compartir mi lectura"
                    ShareProvider.file(this@MainActivity).writeBytes(Core.base64(a.getString("data")))
                    val i = Intent(Intent.ACTION_SEND).setType("image/png").putExtra(Intent.EXTRA_STREAM, ShareProvider.URI)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    i.clipData = ClipData.newRawUri("Mi lectura", ShareProvider.URI) // permiso también para la vista previa
                    open(Intent.createChooser(i, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); true
                }
                "define" -> { // diccionarios y traductores instalados en el teléfono
                    val i = Intent("android.intent.action.PROCESS_TEXT").setType("text/plain")
                        .putExtra("android.intent.extra.PROCESS_TEXT", a.getString("text"))
                        .putExtra("android.intent.extra.PROCESS_TEXT_READONLY", true)
                    open(Intent.createChooser(i, "Buscar con")); true
                }
                "bars" -> {
                    runOnUiThread {
                        barsDark = a.getBoolean("dark"); barsHidden = a.getBoolean("hidden"); ownMenu = a.optBoolean("own")
                        if (a.getBoolean("awake")) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                        else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                        applyBars()
                    }
                    true
                }
                else -> core.call(method, a)
            }
            JSONObject().put("ok", r).toString()
        } catch (e: Throwable) {
            Log.e(TAG, "call $method", e)
            JSONObject().put("err", e.message ?: e.javaClass.simpleName).toString()
        }
    }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(v: WebView, req: WebResourceRequest): WebResourceResponse {
            val u = req.url
            try {
                if (u.scheme + "://" + u.host == ORIGIN) {
                    val r = core.resource(u.encodedPath ?: "/", u.encodedQuery)
                    if (r != null) {
                        val text = r.mime.startsWith("text/") 
                        return WebResourceResponse(r.mime, if (text) "utf-8" else null, 200, "OK", r.headers, r.stream)
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "recurso ${u.path}", e)
            }
            // Todo lo demás se bloquea: la app nunca sale a la red.
            return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
        }

        @Suppress("OverridingDeprecatedMember")
        override fun shouldOverrideUrlLoading(v: WebView, url: String): Boolean = !url.startsWith("$ORIGIN/")
    }

    private fun open(i: Intent) = runOnUiThread {
        try { startActivity(i) } catch (e: Exception) {
            emit("toast", JSONObject().put("text", "No hay ninguna app para hacer eso"))
        }
    }

    /**
     * Al seleccionar texto de un libro, Hojea muestra su propia barra (subrayar, nota, diccionario…);
     * el menú flotante del sistema se deja vacío para que no se encimen. En campos de texto queda normal.
     */
    private inner class ReaderWebView(c: Context) : WebView(c) {
        override fun startActionMode(cb: ActionMode.Callback, type: Int): ActionMode? =
            super.startActionMode(if (ownMenu) Quiet(cb) else cb, type)
    }

    private class Quiet(private val inner: ActionMode.Callback) : ActionMode.Callback2() {
        override fun onCreateActionMode(m: ActionMode, menu: Menu): Boolean {
            val r = inner.onCreateActionMode(m, menu)
            menu.clear()
            return r
        }
        override fun onPrepareActionMode(m: ActionMode, menu: Menu): Boolean {
            inner.onPrepareActionMode(m, menu)
            menu.clear()
            return true
        }
        override fun onActionItemClicked(m: ActionMode, i: MenuItem) = inner.onActionItemClicked(m, i)
        override fun onDestroyActionMode(m: ActionMode) = inner.onDestroyActionMode(m)
        override fun onGetContentRect(m: ActionMode, v: View, r: Rect) {
            if (inner is ActionMode.Callback2) inner.onGetContentRect(m, v, r) else super.onGetContentRect(m, v, r)
        }
    }

    private fun openUrl(url: String) {
        if (!url.startsWith("https://") && !url.startsWith("http://") && !url.startsWith("mailto:")) return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: Exception) {
            emit("toast", JSONObject().put("text", "No hay ninguna app para abrir el enlace"))
        }
    }

    // ---------- importar ----------

    private fun start(i: Intent, code: Int) {
        try { startActivityForResult(i, code) } catch (e: Exception) {
            emit("toast", JSONObject().put("text", "Este dispositivo no tiene selector de archivos"))
        }
    }

    private fun pickFiles() = start(Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
        .setType("*/*") // sin filtro: muchos teléfonos no reconocen el tipo de AZW3, FB2 o CBZ
        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true), REQ_FILES)

    private fun pickFolder() = start(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), REQ_FOLDER)

    override fun onActivityResult(req: Int, result: Int, data: Intent?) {
        if (req == REQ_IMAGE) { // también al cancelar: sin respuesta, el WebView no vuelve a abrir el selector
            chooser?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); chooser = null; return
        }
        if (result != RESULT_OK || data == null) return
        if (req == REQ_FILES) {
            val uris = ArrayList<Uri>()
            val clip = data.clipData
            if (clip != null) for (i in 0 until clip.itemCount) uris.add(clip.getItemAt(i).uri)
            else data.data?.let { uris.add(it) }
            importAll { uris.map { Pair(it, nameOf(it)) } }
        } else if (req == REQ_FOLDER) {
            val tree = data.data ?: return
            importAll { scan(tree) }
        }
    }

    private fun handleIntent(i: Intent?) {
        if (i == null) return
        val uris = ArrayList<Uri>()
        when (i.action) {
            Intent.ACTION_VIEW -> i.data?.let { uris.add(it) }
            Intent.ACTION_SEND -> (i.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))?.let { uris.add(it) }
            Intent.ACTION_SEND_MULTIPLE -> i.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)?.let { uris.addAll(it) }
        }
        val safe = uris.filter { it.scheme == "content" }
        if (safe.isNotEmpty()) importAll(safe.size == 1) { safe.map { Pair(it, nameOf(it)) } }
    }

    private fun importAll(open: Boolean = false, list: () -> List<Pair<Uri, String>>) {
        worker.execute {
            var added = 0; var dup = 0; var bad = 0
            var last: String? = null
            try {
                emit("import", JSONObject().put("i", 0).put("n", 0))
                val files = list()
                files.forEachIndexed { i, (uri, name) ->
                    emit("import", JSONObject().put("i", i + 1).put("n", files.size))
                    val r = try {
                        val s: InputStream = contentResolver.openInputStream(uri) ?: throw java.io.IOException("sin acceso")
                        s.use { core.importStream(name, it) }
                    } catch (e: Exception) {
                        Log.e(TAG, "importar", e)
                        JSONObject().put("err", "lectura")
                    }
                    when {
                        r.has("book") -> { added++; last = r.getJSONObject("book").getString("id"); emit("book", r.getJSONObject("book")) }
                        r.has("dup") -> { dup++; last = r.getString("dup") }
                        else -> bad++
                    }
                }
            } catch (e: Exception) {
                Log.e(TAG, "importar", e)
                bad++
            }
            val done = JSONObject().put("added", added).put("dup", dup).put("bad", bad)
            if (open && last != null) done.put("open", last)
            emit("importDone", done)
        }
    }

    private fun nameOf(uri: Uri): String {
        try {
            contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
                if (it.moveToFirst()) it.getString(0)?.let { n -> return n }
            }
        } catch (e: Exception) { }
        return uri.lastPathSegment?.substringAfterLast('/') ?: "Libro"
    }

    private fun scan(tree: Uri): List<Pair<Uri, String>> {
        val out = ArrayList<Pair<Uri, String>>()
        val todo = ArrayList<String>()
        todo.add(DocumentsContract.getTreeDocumentId(tree))
        while (todo.isNotEmpty()) {
            val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, todo.removeAt(todo.size - 1))
            val cols = arrayOf(DocumentsContract.Document.COLUMN_DOCUMENT_ID, DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE)
            try {
                contentResolver.query(children, cols, null, null, null)?.use { c ->
                    while (c.moveToNext()) {
                        val id = c.getString(0)
                        val name = c.getString(1) ?: continue
                        if (c.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR) todo.add(id)
                        else if (Core.isBook(name))
                            out.add(Pair(DocumentsContract.buildDocumentUriUsingTree(tree, id), name))
                    }
                }
            } catch (e: Exception) { Log.w(TAG, "carpeta sin acceso", e) }
        }
        return out
    }

    /** Android 14 rechaza zips con rutas raras; aquí nunca se extrae nada a disco, así que no hay riesgo. */
    private fun allowOddZipPaths() {
        if (Build.VERSION.SDK_INT >= 34) reflect { Class.forName("dalvik.system.ZipPathValidator").getMethod("clearCallback").invoke(null) }
    }

    private fun reflect(f: () -> Unit) { try { f() } catch (e: Throwable) { Log.w(TAG, "no disponible", e) } }

    companion object {
        private const val TAG = "Hojea"
        private const val ORIGIN = "https://appassets.androidplatform.net"
        private const val REQ_FILES = 1
        private const val REQ_FOLDER = 2
        private const val REQ_IMAGE = 3
        private const val FLAG_DRAWS_SYSTEM_BARS = WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS
    }
}
