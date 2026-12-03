package com.salarycalc.app

import android.content.SharedPreferences
import com.salarycalc.app.data.SalaryRepository
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.Proxy

class SafetyOfClockOutTest {
    @Test
    fun backdatedClockOutKeepsTheChosenTimeAndUsesTheSaveTimeForSync() {
        val repository = SalaryRepository(memoryPreferences())
        repository.clockIn(false, 1_000L, 2_000L)
        val startedSavingAt = System.currentTimeMillis()

        val completed = repository.clockOut(endMillis = 62_000L, expectedStartMillis = 1_000L)

        assertEquals(62_000L, completed?.endEpochMillis)
        assertNull(repository.loadActiveSession())
        val snapshot = JSONObject(repository.exportFullStateJson())
        assertEquals(62_000L, snapshot.getJSONArray("records").getJSONObject(0).getLong("endEpochMillis"))
        assertTrue(snapshot.getLong("updatedAtMillis") >= startedSavingAt)
    }

    @Test
    fun staleNotificationAndInvalidEndTimeCannotChangeAnActiveShift() {
        val repository = SalaryRepository(memoryPreferences())
        val current = repository.clockIn(false, 1_000L, 2_000L)

        assertFalse(repository.cancelClockIn(expectedStartMillis = 500L))
        assertNull(repository.clockOut(endMillis = 62_000L, expectedStartMillis = 500L))
        assertNull(repository.clockOut(endMillis = 1_500L))
        assertNull(repository.clockOut(endMillis = System.currentTimeMillis() + 60_000L))
        assertEquals(current, repository.loadActiveSession())
        assertTrue(repository.loadRecords().isEmpty())
        assertTrue(repository.cancelClockIn(expectedStartMillis = 1_000L))
        assertNull(repository.loadActiveSession())
    }

    private fun memoryPreferences(): SharedPreferences {
        val values = mutableMapOf<String, Any?>()
        return proxy(SharedPreferences::class.java) { method, arguments ->
            when (method) {
                "getString", "getLong", "getBoolean" -> values[arguments[0]] ?: arguments[1]
                "edit" -> {
                    val edits = mutableMapOf<String, Any?>()
                    proxy(SharedPreferences.Editor::class.java) { editorMethod, editorArguments ->
                        when (editorMethod) {
                            "putString", "putLong", "putBoolean" -> {
                                edits[editorArguments[0] as String] = editorArguments[1]
                                null
                            }
                            "remove" -> {
                                edits[editorArguments[0] as String] = null
                                null
                            }
                            "commit" -> {
                                edits.forEach { (key, value) ->
                                    if (value == null) values.remove(key) else values[key] = value
                                }
                                true
                            }
                            else -> error(editorMethod)
                        }
                    }
                }
                else -> error(method)
            }
        }
    }

    private fun <T : Any> proxy(type: Class<T>, handle: (String, Array<out Any?>) -> Any?): T {
        val instance = Proxy.newProxyInstance(type.classLoader, arrayOf(type)) { receiver, method, args ->
            val result = handle(method.name, args ?: emptyArray())
            if (method.returnType == type) receiver else result
        }
        return checkNotNull(type.cast(instance))
    }
}
