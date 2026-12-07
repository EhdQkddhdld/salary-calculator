package com.salarycalc.app.location

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ClockOutPromptEventTest {
    private val event = ClockOutPromptEvent(10_000, 20_000)

    @Test fun freshExitForCurrentShiftCanOpenOnceButExplicitSelectionStillWorks() {
        assertTrue(event.shouldAutoShow(10_000, 30_000, true, 20_000, event.token, null))
        assertFalse(event.shouldAutoShow(10_000, 30_000, true, 20_000, event.token, event.token))
        assertTrue(event.isCurrent(10_000, 30_000, true, 20_000, event.token))
    }

    @Test fun reentryDisabledAndNewerExitRejectBothPickerAndDirectSelection() {
        val nextExit = ClockOutPromptEvent(10_000, 25_000)
        assertFalse(event.isCurrent(null, 30_000, true, 20_000, event.token))
        assertFalse(event.isCurrent(15_000, 30_000, true, 20_000, event.token))
        assertFalse(event.isCurrent(10_000, 30_000, false, 20_000, event.token))
        assertFalse(event.isCurrent(10_000, 30_000, true, null, event.token))
        assertFalse(event.isCurrent(10_000, 30_000, true, 25_000, nextExit.token))
        assertTrue(nextExit.shouldAutoShow(10_000, 30_000, true, 25_000, nextExit.token, event.token))
    }

    @Test fun legacyClearedAndConsumedPromptsAreNotRearmedByOpeningAppOrEnablingLocation() {
        assertFalse(event.isCurrent(10_000, 30_000, true, 20_000, null))
        assertFalse(event.shouldAutoShow(10_000, 30_000, true, 20_000, null, null))
    }

    @Test fun missingOrImpossibleNotificationTimestampsAreNotAccepted() {
        assertFalse(ClockOutPromptEvent(-1, -1).matches(null, 30_000))
        assertFalse(ClockOutPromptEvent(10_000, 9_000).matches(10_000, 30_000))
        assertFalse(event.matches(10_000, 19_000))
    }
}
