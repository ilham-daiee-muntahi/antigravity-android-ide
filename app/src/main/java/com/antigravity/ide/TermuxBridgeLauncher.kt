package com.antigravity.ide

import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat

class TermuxBridgeLauncher(private val context: Context) {

    companion object {
        const val TERMUX_PACKAGE = "com.termux"
        const val TERMUX_SERVICE = "com.termux.app.RunCommandService"
        const val ACTION_RUN_COMMAND = "com.termux.RUN_COMMAND"
        const val PERMISSION_RUN_COMMAND = "com.termux.permission.RUN_COMMAND"

        const val EXTRA_COMMAND_PATH = "com.termux.RUN_COMMAND_PATH"
        const val EXTRA_ARGUMENTS = "com.termux.RUN_COMMAND_ARGUMENTS"
        const val EXTRA_WORKDIR = "com.termux.RUN_COMMAND_WORKDIR"
        const val EXTRA_BACKGROUND = "com.termux.RUN_COMMAND_BACKGROUND"
        const val EXTRA_SESSION_ACTION = "com.termux.RUN_COMMAND_SESSION_ACTION"
        const val EXTRA_PENDING_INTENT = "com.termux.RUN_COMMAND_PENDING_INTENT"

        const val TERMUX_HOME = "/data/data/com.termux/files/home"
        const val TERMUX_BASH = "/data/data/com.termux/files/usr/bin/bash"
        const val BRIDGE_LAUNCHER = "/data/data/com.termux/files/home/.local/bin/agy-ide-bridge"
        const val BRIDGE_INSTALL_SCRIPT = "/storage/emulated/0/Code/projects/antigravity-android-ide/bridge/install.sh"
    }

    fun isTermuxInstalled(): Boolean {
        return try {
            context.packageManager.getPackageInfo(TERMUX_PACKAGE, 0)
            true
        } catch (_: PackageManager.NameNotFoundException) {
            false
        }
    }

    fun hasRunCommandPermission(): Boolean {
        return ContextCompat.checkSelfPermission(context, PERMISSION_RUN_COMMAND) == PackageManager.PERMISSION_GRANTED
    }

    fun openTermux() {
        val launch = context.packageManager.getLaunchIntentForPackage(TERMUX_PACKAGE)
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(launch)
        }
    }

    fun startBridge(port: Int, token: String): String {
        if (!isTermuxInstalled()) return "NO_TERMUX"
        if (!hasRunCommandPermission()) return "NO_PERMISSION"

        val args = if (token.isNotBlank()) {
            arrayOf("--port", port.toString(), "--token", token)
        } else {
            arrayOf("--port", port.toString())
        }
        return sendRunCommand(
            executable = BRIDGE_LAUNCHER,
            args = args,
            background = true,
            sessionAction = "0",
        )
    }

    fun wakeTermuxAndStart(port: Int, token: String): String {
        if (!isTermuxInstalled()) return "NO_TERMUX"
        if (!hasRunCommandPermission()) return "NO_PERMISSION"

        val cmd = if (token.isNotBlank()) {
            "$BRIDGE_LAUNCHER --port $port --token '$token'"
        } else {
            "$BRIDGE_LAUNCHER --port $port"
        }
        return sendRunCommand(
            executable = TERMUX_BASH,
            args = arrayOf("-lc", cmd),
            background = false,
            sessionAction = "0",
        )
    }

    fun installBridge(port: Int, token: String): String {
        if (!isTermuxInstalled()) return "NO_TERMUX"
        if (!hasRunCommandPermission()) return "NO_PERMISSION"

        val tokenArg = if (token.isNotBlank()) " --token '$token'" else ""
        val cmd = "bash $BRIDGE_INSTALL_SCRIPT && $BRIDGE_LAUNCHER --port $port$tokenArg --restart"
        return sendRunCommand(
            executable = TERMUX_BASH,
            args = arrayOf("-lc", cmd),
            background = false,
            sessionAction = "0",
        )
    }

    private fun sendRunCommand(
        executable: String,
        args: Array<String>,
        background: Boolean,
        sessionAction: String,
    ): String {
        val intent = Intent(ACTION_RUN_COMMAND).apply {
            component = ComponentName(TERMUX_PACKAGE, TERMUX_SERVICE)
            putExtra(EXTRA_COMMAND_PATH, executable)
            putExtra(EXTRA_ARGUMENTS, args)
            putExtra(EXTRA_WORKDIR, TERMUX_HOME)
            putExtra(EXTRA_BACKGROUND, background)
            putExtra(EXTRA_SESSION_ACTION, sessionAction)
        }

        val callbackIntent = Intent(context, MainActivity::class.java).apply {
            action = "com.antigravity.ide.TERMUX_RESULT"
            addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }
        val piFlags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_MUTABLE
        } else {
            PendingIntent.FLAG_ONE_SHOT
        }
        intent.putExtra(EXTRA_PENDING_INTENT, PendingIntent.getActivity(context, 42, callbackIntent, piFlags))

        return try {
            context.startService(intent)
            "OK"
        } catch (_: IllegalStateException) {
            "TERMUX_BACKGROUND_BLOCKED"
        } catch (_: SecurityException) {
            "NO_PERMISSION"
        } catch (e: Exception) {
            "ERROR:${e.message ?: "unknown"}"
        }
    }
}
