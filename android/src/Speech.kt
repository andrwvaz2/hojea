package io.github.andrwvaz2.hojea

import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.media.MediaMetadata
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Lectura en voz alta con el motor de voz del teléfono. La interfaz decide qué frase sigue;
 * aquí solo se habla, se avisa del avance y se atienden audífonos, llamadas y notificación.
 * Nunca se eligen voces que necesiten internet.
 */
class Speech(private val ctx: Context, private val emit: (JSONObject) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val audio = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var tts: TextToSpeech? = null
    private var ready = false
    private val waiting = ArrayList<JSONObject>()
    private var wake: PowerManager.WakeLock? = null
    private var noisy: BroadcastReceiver? = null
    private var silence: AudioTrack? = null
    var session: MediaSession? = null; private set
    var active = false; private set
    var playing = false; private set
    var title = ""; private set
    var author = ""; private set

    private val focus = AudioManager.OnAudioFocusChangeListener { f ->
        if (f == AudioManager.AUDIOFOCUS_LOSS || f == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) control("pause")
    }

    fun control(cmd: String) = emit(JSONObject().put("cmd", cmd))

    fun command(a: JSONObject) {
        try {
            when (a.getString("cmd")) {
                "settings" -> ctx.startActivity(Intent("com.android.settings.TTS_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                "end" -> end()
                "pause" -> pause()
                else -> if (ready) run(a) else { waiting.add(a); boot() }
            }
        } catch (e: Exception) {
            Log.e(TAG, "voz", e)
            emit(JSONObject().put("err", "voz"))
        }
    }

    private fun boot() {
        if (tts != null) return
        tts = TextToSpeech(ctx) { status ->
            main.post {
                if (status == TextToSpeech.SUCCESS) {
                    ready = true
                    tts!!.setOnUtteranceProgressListener(listener)
                    val w = ArrayList(waiting); waiting.clear()
                    w.forEach { command(it) }
                } else {
                    waiting.clear(); tts?.shutdown(); tts = null
                    emit(JSONObject().put("err", "motor"))
                }
            }
        }
    }

    private val listener = object : UtteranceProgressListener() {
        override fun onStart(id: String) = emit(JSONObject().put("start", id))
        override fun onDone(id: String) = emit(JSONObject().put("done", id))
        @Suppress("OverridingDeprecatedMember")
        override fun onError(id: String) = emit(JSONObject().put("fail", id))
        /** API 26; no existe en el SDK 23 con el que se compila, pero Android la llama por firma. */
        @Suppress("unused")
        fun onRangeStart(id: String, start: Int, end: Int, frame: Int) = emit(JSONObject().put("range", id).put("at", start))
    }

    private fun voicesFor(lang: String): List<Voice> {
        val l = Locale.forLanguageTag(lang)
        val all = try { tts!!.voices ?: emptySet<Voice>() } catch (e: Exception) { emptySet<Voice>() }
        val rank = listOf(l.country, "MX", "US", "419", "ES")
        return all.filter {
            // "xx-YY-language" es un alias que el motor de Google puede resolver a una voz en línea.
            it.locale.language == l.language && !it.isNetworkConnectionRequired &&
                !Regex("-(language|network|server)$", RegexOption.IGNORE_CASE).containsMatchIn(it.name) &&
                it.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) != true
        }.sortedWith(compareBy<Voice>({ rank.indexOf(it.locale.country).let { i -> if (i < 0) 9 else i } }, { -it.quality }, { it.name }))
    }

    private fun run(a: JSONObject) {
        val t = tts!!
        val lang = a.optString("lang", "es-MX")
        when (a.getString("cmd")) {
            "voices" -> {
                val list = JSONArray()
                voicesFor(lang).take(12).forEach { list.put(JSONObject().put("name", it.name).put("place", it.locale.getDisplayCountry(Locale("es", "MX")))) }
                emit(JSONObject().put("voices", list).put("lang", lang))
            }
            "speak" -> {
                val flush = a.optBoolean("flush")
                if (flush) {
                    val vs = voicesFor(lang)
                    val v = vs.firstOrNull { it.name == a.optString("voice") } ?: vs.firstOrNull()
                    if (v == null) {
                        // Si solo hay voces de servidor no se lee: enviarían el texto del libro a internet.
                        // Únicamente un motor que no lista sus voces se elige por idioma, y se revisa cuál tomó.
                        val lists = try { !tts!!.voices.isNullOrEmpty() } catch (e: Exception) { false }
                        if (lists || t.setLanguage(Locale.forLanguageTag(lang)) < TextToSpeech.LANG_AVAILABLE ||
                            t.voice?.isNetworkConnectionRequired == true) {
                            emit(JSONObject().put("err", "idioma")); return
                        }
                    } else t.voice = v
                    t.setSpeechRate(a.optDouble("rate", 1.0).toFloat())
                    title = a.optString("title"); author = a.optString("author")
                    start()
                }
                @Suppress("DEPRECATION")
                val offline = Bundle().apply {
                    putString(TextToSpeech.Engine.KEY_FEATURE_NETWORK_SYNTHESIS, "false")
                    putString(TextToSpeech.Engine.KEY_FEATURE_EMBEDDED_SYNTHESIS, "true")
                }
                val items = a.getJSONArray("items")
                for (i in 0 until items.length()) {
                    val it = items.getJSONObject(i)
                    val mode = if (flush && i == 0) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
                    val text = it.getString("text").take(TextToSpeech.getMaxSpeechInputLength() - 1)
                    if (t.speak(text, mode, offline, it.getString("id")) != TextToSpeech.SUCCESS) emit(JSONObject().put("fail", it.getString("id")))
                }
            }
        }
    }

    private fun start() {
        @Suppress("DEPRECATION")
        audio.requestAudioFocus(focus, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN)
        playing = true
        if (!active) {
            active = true
            current = this
            session = MediaSession(ctx, TAG).apply {
                setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS or MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS)
                setCallback(object : MediaSession.Callback() {
                    override fun onPlay() = control("play")
                    override fun onPause() = control("pause")
                    override fun onSkipToNext() = control("next")
                    override fun onSkipToPrevious() = control("prev")
                    override fun onStop() = control("stop")
                })
                isActive = true
            }
            noisy = object : BroadcastReceiver() { // se desconectaron los audífonos
                override fun onReceive(c: Context, i: Intent) { control("pause") }
            }.also { ctx.registerReceiver(it, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)) }
        }
        hum(true)
        if (wake == null) wake = (ctx.getSystemService(Context.POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hojea:voz")
        // Tope de seguridad; se renueva cada vez que se reanuda la lectura.
        if (!wake!!.isHeld) wake!!.acquire(6 * 3600 * 1000L)
        publish()
    }

    /**
     * Android manda los botones de los audífonos a la última app que emitió sonido, y la voz suena desde
     * el proceso del motor, no desde Hojea. Esta pista muda hace que los botones lleguen aquí.
     */
    private fun hum(on: Boolean) {
        try {
            if (!on) { silence?.release(); silence = null; return }
            if (silence != null) return
            val rate = 8000
            silence = AudioTrack.Builder()
                .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
                .setAudioFormat(AudioFormat.Builder().setSampleRate(rate).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build())
                .setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(rate * 2).build().apply {
                    write(ByteArray(rate * 2), 0, rate * 2)
                    setLoopPoints(0, rate, -1)
                    play()
                }
        } catch (e: Exception) { Log.w(TAG, "pista muda", e) }
    }

    private fun publish() {
        val s = session ?: return
        s.setPlaybackState(PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_STOP)
            .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f).build())
        s.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title).putString(MediaMetadata.METADATA_KEY_ARTIST, author).build())
        // Si el sistema no permite el servicio, la voz sigue funcionando con la app abierta.
        try { ctx.startService(Intent(ctx, SpeechService::class.java)) } catch (e: Exception) { Log.w(TAG, "sin servicio", e) }
    }

    private fun pause() {
        waiting.clear()
        tts?.stop()
        playing = false
        hum(false)
        wake?.let { if (it.isHeld) it.release() }
        if (active) publish()
    }

    fun end() {
        waiting.clear()
        tts?.stop()
        playing = false
        hum(false)
        wake?.let { if (it.isHeld) it.release() }
        if (!active) return
        active = false
        @Suppress("DEPRECATION") audio.abandonAudioFocus(focus)
        noisy?.let { try { ctx.unregisterReceiver(it) } catch (e: Exception) { } }
        noisy = null
        ctx.stopService(Intent(ctx, SpeechService::class.java))
        session?.release(); session = null
        current = null
    }

    fun close() { end(); tts?.shutdown(); tts = null; ready = false }

    companion object {
        const val TAG = "Hojea"
        var current: Speech? = null
    }
}

/** Mantiene viva la lectura con la pantalla apagada y muestra los controles. */
class SpeechService : Service() {
    override fun onBind(i: Intent?): IBinder? = null

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        val s = Speech.current
        if (s == null) { stopSelf(); return START_NOT_STICKY }
        i?.action?.let { s.control(it); return START_NOT_STICKY }
        try { startForeground(1, notification(s)) } catch (e: Exception) { Log.w(Speech.TAG, "sin primer plano", e) }
        return START_NOT_STICKY
    }

    private fun notification(s: Speech): Notification {
        val b = Notification.Builder(this)
        try { // canal de notificación: API 26, por reflexión porque se compila con el SDK 23
            val c = Class.forName("android.app.NotificationChannel")
            val ch = c.getConstructor(String::class.java, CharSequence::class.java, Integer.TYPE).newInstance("voz", "Lectura en voz alta", 2)
            val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            nm.javaClass.getMethod("createNotificationChannel", c).invoke(nm, ch)
            b.javaClass.getMethod("setChannelId", String::class.java).invoke(b, "voz")
        } catch (e: Exception) { Log.w(Speech.TAG, "canal", e) }
        val icon = { n: String -> resources.getIdentifier(n, "drawable", packageName) }
        val act = { cmd: String, n: Int -> PendingIntent.getService(this, n, Intent(this, SpeechService::class.java).setAction(cmd), FLAGS) }
        val home = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        @Suppress("DEPRECATION")
        b.setSmallIcon(icon("ic_book")).setContentTitle(s.title).setContentText(s.author)
            .setContentIntent(PendingIntent.getActivity(this, 0, home, FLAGS)).setOngoing(s.playing).setShowWhen(false)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(icon("ic_prev"), "Anterior", act("prev", 1))
            .addAction(icon(if (s.playing) "ic_pause" else "ic_play"), if (s.playing) "Pausar" else "Seguir", act(if (s.playing) "pause" else "play", 2))
            .addAction(icon("ic_next"), "Siguiente", act("next", 3))
            .addAction(icon("ic_stop"), "Detener", act("stop", 4))
        val style = Notification.MediaStyle().setShowActionsInCompactView(0, 1, 2)
        s.session?.let { style.setMediaSession(it.sessionToken) }
        return b.setStyle(style).build()
    }

    override fun onTaskRemoved(i: Intent?) { Speech.current?.end(); stopSelf() }

    companion object { private const val FLAGS = PendingIntent.FLAG_UPDATE_CURRENT or 0x04000000 /* FLAG_IMMUTABLE */ }
}
