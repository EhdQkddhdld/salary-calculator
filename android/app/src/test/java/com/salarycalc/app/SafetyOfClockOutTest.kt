package com.salarycalc.app

import android.content.SharedPreferences
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.domain.SalaryCalculator
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.reflect.Proxy
import java.time.LocalDateTime
import java.time.ZoneId

class SafetyOfClockOutTest {
    @Test
    fun savedBreakBreakdownAppliesToNewRecordsAndRoundTrips() {
        val repository = SalaryRepository(memoryPreferences())
        assertTrue(repository.importFullStateJson(
            """{"settings":{"defaultBreakMinutes":90,"morningBreakMinutes":15,"afternoonBreakMinutes":15}}"""
        ))
        val settings = repository.loadSettings()
        val snapshot = JSONObject(repository.exportFullStateJson()).getJSONObject("settings")
        assertEquals(15, snapshot.getInt("morningBreakMinutes"))
        assertEquals(15, snapshot.getInt("afternoonBreakMinutes"))
        assertEquals(90, snapshot.getInt("defaultBreakMinutes"))

        val start = 2_000L
        val end = start + 9 * 3_600_000L
        repository.clockIn(false, start, start)
        val record = checkNotNull(repository.clockOut(endMillis = end))
        assertEquals(90, record.breakMinutes)
        assertEquals(7.5, SalaryCalculator.calculateShift(start, end, false, record.breakMinutes, settings).totalWorkedHours, 0.001)
    }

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

    @Test
    fun departureBeforeRoundedInPersistsExactFlooredTimeAndPaysZero() {
        val repository = SalaryRepository(memoryPreferences())
        val day = LocalDateTime.of(2026, 1, 5, 0, 0)
        fun time(hour: Int, minute: Int) = day.withHour(hour).withMinute(minute)
            .atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()

        val active = repository.clockIn(false, nowMillis = time(8, 17))
        assertEquals(time(8, 30), active.recognizedStartEpochMillis)
        val early = SalaryCalculator.computeExitQuarterOptions(time(8, 19), 15).second
        assertEquals(time(8, 15), early)

        assertNull(repository.clockOut(endMillis = time(8, 15) - 25 * 3_600_000L))
        assertNull(repository.clockOut(endMillis = early + 500L))
        val saved = checkNotNull(repository.clockOut(endMillis = early, expectedStartMillis = active.rawStartEpochMillis))
        assertEquals(early, saved.endEpochMillis)
        assertNull(repository.loadActiveSession())
        assertEquals(saved, repository.loadRecords().single())
        val reloaded = SalaryRepository(memoryPreferences())
        assertTrue(reloaded.importFullStateJson(repository.exportFullStateJson()))
        assertEquals(saved, reloaded.loadRecords().single())
        assertEquals(0.0, SalaryCalculator.calculateShift(
            saved.recognizedStartEpochMillis, saved.endEpochMillis, false, 0, reloaded.loadSettings()
        ).totalWorkedHours, 0.0)
    }

    @Test
    fun widgetDefaultClockOutFloorsToConfiguredUnit() {
        val repository = SalaryRepository(memoryPreferences())
        assertTrue(repository.importFullStateJson("""{"settings":{"clockOutUnitMinutes":30}}"""))
        val before = System.currentTimeMillis()
        repository.clockIn(false, before - 3_600_000L, before - 3_600_000L)
        val saved = checkNotNull(repository.clockOut())
        val after = System.currentTimeMillis()
        val firstFloor = SalaryCalculator.computeExitQuarterOptions(before, 30).second
        val lastFloor = SalaryCalculator.computeExitQuarterOptions(after, 30).second

        assertTrue(saved.endEpochMillis in firstFloor..lastFloor)
        assertEquals(0L, saved.endEpochMillis % 60_000L)
    }

    @Test
    fun widgetSnapshotSeesLegacyRecordsAndClockOutAsOneCommittedState() {
        val repository = SalaryRepository(memoryPreferences())
        assertTrue(repository.importFullStateJson(
            """{"schemaVersion":1,"settings":{"hourlyWage":10000,"defaultBreakMinutes":90},
                "records":[{"id":"legacy","startEpochMillis":1000,"endEpochMillis":61000,"breakMinutes":60,"memo":"keep"}]}"""
        ))
        val start = 120_000L
        repository.clockIn(false, start, start)
        val active = repository.loadPayState()
        assertEquals(start, active.active?.recognizedStartEpochMillis)
        assertEquals("keep", active.records.single().memo)
        assertNull(active.records.single().scheduledBreakMinutes)
        val result = checkNotNull(repository.clockOut(endMillis = start + 900_000L))
        val saved = repository.loadPayState()
        assertNull(saved.active)
        assertEquals(2, saved.records.size)
        assertEquals(result.endEpochMillis, saved.records.first { it.id == result.id }.endEpochMillis)
        assertEquals(active.records.single(), saved.records.first { it.id == "legacy" })
    }

    @Test
    fun renderedActionsNeverToggleOrMutateANewerShift() {
        val repository = SalaryRepository(memoryPreferences())
        val first = checkNotNull(repository.clockInIfIdle(false, 120_000L, 120_000L))
        assertNull(repository.clockInIfIdle(false, 150_000L, 150_000L))
        assertEquals(first, repository.loadActiveSession())
        assertTrue(repository.clockOut(endMillis = 180_000L, expectedStartMillis = first.rawStartEpochMillis) != null)
        assertNull(repository.clockOut(endMillis = 185_000L, expectedStartMillis = first.rawStartEpochMillis))
        assertNull(repository.loadActiveSession())

        val second = checkNotNull(repository.clockInIfIdle(false, 240_000L, 240_000L))
        assertNull(repository.clockOut(endMillis = 300_000L, expectedStartMillis = first.rawStartEpochMillis))
        assertEquals(second, repository.loadActiveSession())
        assertEquals(1, repository.loadRecords().size)
    }

    @Test
    fun geofencePickerRequiresSameRecognizedStartAndRoundsInsideSave() {
        val repository = SalaryRepository(memoryPreferences())
        assertTrue(repository.importFullStateJson("""{"settings":{"clockOutUnitMinutes":15}}"""))
        val day = LocalDateTime.of(2026, 1, 5, 0, 0)
        fun time(hour: Int, minute: Int) = day.withHour(hour).withMinute(minute)
            .atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        val active = repository.clockIn(false, time(8, 17), time(8, 30))
        val selectedEnd = time(17, 44)

        assertNull(repository.clockOut(
            endMillis = selectedEnd, expectedStartMillis = active.rawStartEpochMillis,
            expectedRecognizedStartMillis = time(8, 45), roundExplicitEnd = true
        ))
        assertEquals(active, repository.loadActiveSession())
        val record = checkNotNull(repository.clockOut(
            endMillis = selectedEnd, expectedStartMillis = active.rawStartEpochMillis,
            expectedRecognizedStartMillis = active.recognizedStartEpochMillis, roundExplicitEnd = true
        ))
        assertEquals(time(17, 30), record.endEpochMillis)
    }

    private fun memoryPreferences(): SharedPreferences {
        val values = mutableMapOf<String, Any?>()
        return proxy(SharedPreferences::class.java) { method, arguments ->
            when (method) {
                "getAll" -> values.toMap()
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
