package com.salarycalc.app.location

import android.content.Context
import android.util.AtomicFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileNotFoundException
import java.util.UUID

internal data class AttendanceNotificationEntry(
    val id: String,
    val title: String,
    val body: String,
    val postedAtEpochMillis: Long
)

internal object AttendanceNotificationHistoryCodec {
    const val MAX_ENTRIES = 50

    fun decode(raw: String): List<AttendanceNotificationEntry> {
        val entries = try {
            JSONArray(raw)
        } catch (_: Exception) {
            return emptyList()
        }
        return buildList {
            for (index in 0 until entries.length()) {
                if (size == MAX_ENTRIES) break
                val row = entries.optJSONObject(index) ?: continue
                val id = row.opt("id") as? String ?: continue
                val title = row.opt("title") as? String ?: continue
                val body = row.opt("body") as? String ?: continue
                val timestamp = (row.opt("postedAtEpochMillis") as? Number)?.toLong() ?: continue
                if (id.isBlank() || title.isBlank() || timestamp <= 0L) continue
                add(AttendanceNotificationEntry(id, title, body, timestamp))
            }
        }
    }

    fun prepend(
        newEntry: AttendanceNotificationEntry,
        savedEntries: List<AttendanceNotificationEntry>
    ): List<AttendanceNotificationEntry> = buildList {
        add(newEntry)
        addAll(savedEntries.take(MAX_ENTRIES - 1))
    }

    fun encode(entries: List<AttendanceNotificationEntry>): String = JSONArray().apply {
        entries.take(MAX_ENTRIES).forEach { entry ->
            put(
                JSONObject()
                    .put("id", entry.id)
                    .put("title", entry.title)
                    .put("body", entry.body)
                    .put("postedAtEpochMillis", entry.postedAtEpochMillis)
            )
        }
    }.toString()
}

/**
 * Records this app's workplace notification posts only. The file is app-private and is
 * deliberately in noBackupFilesDir; it is not in imported, exported or synced payroll data.
 * All reads and writes are serialized across the app's WebView and receiver threads.
 */
internal object AttendanceNotificationHistory {
    private fun file(context: Context) =
        AtomicFile(File(context.noBackupFilesDir, "attendance_notification_history.json"))

    private fun read(file: AtomicFile): List<AttendanceNotificationEntry> {
        val raw = try {
            file.readFully().toString(Charsets.UTF_8)
        } catch (_: FileNotFoundException) {
            return emptyList()
        }
        return AttendanceNotificationHistoryCodec.decode(raw)
    }

    private fun write(file: AtomicFile, json: String) {
        val output = file.startWrite()
        try {
            output.write(json.toByteArray(Charsets.UTF_8))
            file.finishWrite(output)
        } catch (error: Exception) {
            file.failWrite(output)
            throw error
        }
    }

    @Synchronized
    fun record(context: Context, title: String, body: String, postedAtEpochMillis: Long) {
        val target = file(context)
        val entry = AttendanceNotificationEntry(
            UUID.randomUUID().toString(),
            title,
            body,
            postedAtEpochMillis
        )
        val entries = AttendanceNotificationHistoryCodec.prepend(entry, read(target))
        write(target, AttendanceNotificationHistoryCodec.encode(entries))
    }

    @Synchronized
    fun readJson(context: Context): String =
        AttendanceNotificationHistoryCodec.encode(read(file(context)))

    @Synchronized
    fun clear(context: Context): Boolean {
        val target = file(context)
        return try {
            write(target, "[]")
            read(target).isEmpty()
        } catch (_: Exception) {
            false
        }
    }
}
