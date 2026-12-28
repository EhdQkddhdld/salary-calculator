package com.salarycalc.app.location

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 근무 중 상시알림 실시간 갱신 서비스(OngoingWorkTickerService) 실행 조건 검증. */
class OngoingWorkTickerServiceTest {

    @Test
    fun runsOnlyWhenWorkingLiveEnabledAndNotSuppressed() {
        assertTrue(
            OngoingWorkTickerService.shouldRunService(
                hasActiveShift = true,
                hasLive = true,
                enabledAndPermitted = true,
                suppressedByExitPrompt = false
            )
        )
    }

    @Test
    fun stopsWhenSuppressedByExitPrompt() {
        assertFalse(
            OngoingWorkTickerService.shouldRunService(
                hasActiveShift = true,
                hasLive = true,
                enabledAndPermitted = true,
                suppressedByExitPrompt = true
            )
        )
    }

    @Test
    fun matchesExpectedTruthTable_forAllCombinations() {
        for (a in listOf(false, true)) {
            for (l in listOf(false, true)) {
                for (e in listOf(false, true)) {
                    for (s in listOf(false, true)) {
                        val expected = a && l && e && !s
                        assertEquals(
                            "active=$a live=$l enabled=$e suppressed=$s",
                            expected,
                            OngoingWorkTickerService.shouldRunService(a, l, e, s)
                        )
                    }
                }
            }
        }
    }
}
