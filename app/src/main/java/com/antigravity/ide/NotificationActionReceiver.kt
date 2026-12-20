package com.antigravity.ide

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationManagerCompat
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL

class NotificationActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != ACTION_PERMISSION_REPLY) return
        val requestId = intent.getStringExtra(EXTRA_REQUEST_ID).orEmpty()
        val optionId = intent.getStringExtra(EXTRA_OPTION_ID).orEmpty()
        val notifId = intent.getIntExtra(EXTRA_NOTIF_ID, 0)

        if (notifId != 0) {
            NotificationManagerCompat.from(context).cancel(notifId)
        }
        if (requestId.isBlank() || optionId.isBlank()) return

        val prefs = context.getSharedPreferences("agy_ide_prefs", Context.MODE_PRIVATE)
        val port = prefs.getInt("bridge_port", 4490)
        val token = prefs.getString("bridge_token", "") ?: ""

        val pending = goAsync()
        Thread {
            var conn: HttpURLConnection? = null
            try {
                val url = URL("http://127.0.0.1:$port/api/permissions/reply")
                conn = (url.openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 4000
                    readTimeout = 4000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    if (token.isNotBlank()) {
                        setRequestProperty("Authorization", "Bearer $token")
                    }
                }
                val payload = JSONObject()
                    .put("requestId", requestId)
                    .put("optionId", optionId)
                    .toString()
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(payload)
                    writer.flush()
                }
                conn.responseCode
            } catch (_: Exception) {
            } finally {
                try {
                    conn?.disconnect()
                } catch (_: Exception) {}
                pending.finish()
            }
        }.start()
    }

    companion object {
        const val ACTION_PERMISSION_REPLY = "com.antigravity.ide.ACTION_PERMISSION_REPLY"
        const val EXTRA_REQUEST_ID = "requestId"
        const val EXTRA_OPTION_ID = "optionId"
        const val EXTRA_NOTIF_ID = "notifId"
    }
}
