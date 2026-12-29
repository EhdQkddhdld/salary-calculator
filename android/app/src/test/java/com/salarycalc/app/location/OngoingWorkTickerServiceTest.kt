package com.salarycalc.app.location

import com.salarycalc.app.widget.WidgetDataHelper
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

    @Test
    fun nextTickerDelay_clampsToRecognizedStartBoundaryWhenPending() {
        val start = 1_700_000_000_000L
        // 출근 20초 전 → 60초 전체가 아닌 20.5초 뒤에 깨어나야 한다
        assertEquals(
            20_500L,
            WidgetDataHelper.computeNextTickerDelayMillis(
                nowMillis = start - 20_000L,
                recognizedStartEpochMillis = start,
                intervalMs = 60_000L
            )
        )
        // 출근 5분 전 → 기본 60초 주기 유지
        assertEquals(
            60_000L,
            WidgetDataHelper.computeNextTickerDelayMillis(
                nowMillis = start - 300_000L,
                recognizedStartEpochMillis = start,
                intervalMs = 60_000L
            )
        )
        // 이미 근무 시작 이후 → 기본 60초 주기 유지
        assertEquals(
            60_000L,
            WidgetDataHelper.computeNextTickerDelayMillis(
                nowMillis = start + 10_000L,
                recognizedStartEpochMillis = start,
                intervalMs = 60_000L
            )
        )
    }
}
