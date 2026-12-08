package com.salarycalc.app

import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.domain.SalaryCalculator
import org.junit.Assert.assertEquals
import org.junit.Test

class LiveWorkedTimerTest {
    @Test
    fun skipsBothBreaksAndResumesAtTheBoundaries() {
        val start = 1_800_000_000_000L
        val settings = SalarySettings(defaultBreakMinutes = 90)
        val cases = listOf(
            Triple(239, 59, "03:59:59" to false),
            Triple(240, 0, "04:00:00" to true),
            Triple(255, 0, "04:00:00" to true),
            Triple(270, 1, "04:00:01" to false),
            Triple(480, 0, "07:30:00" to true),
            Triple(510, 0, "07:30:00" to true),
            Triple(540, 1, "07:30:01" to false)
        )
        for ((minutes, seconds, expected) in cases) {
            val elapsed = minutes * 60_000L + seconds * 1_000L
            assertEquals(expected.first, SalaryCalculator.calculateLiveEarnings(start, start + elapsed, false, settings).timerText)
            assertEquals(expected.second, SalaryCalculator.isLiveTimerPaused(elapsed, settings.defaultBreakMinutes))
        }
    }
}
