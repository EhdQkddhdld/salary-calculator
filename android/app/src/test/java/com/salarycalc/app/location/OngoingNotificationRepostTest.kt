package com.salarycalc.app.location

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 모두 지우기 뒤 상시알림 다시 띄우기 판단 (t23u). */
class OngoingNotificationRepostTest {

    @Test
    fun workingAndEnabled_reposts() {
        assertTrue(
            OngoingWorkNotificationHelper.shouldRepostAfterDismiss(
                hasActiveShift = true, hasLive = true, enabledAndPermitted = true
            )
        )
    }

    @Test
    fun afterClockOutOrCancel_doesNotRepost() {
        assertFalse(
            OngoingWorkNotificationHelper.shouldRepostAfterDismiss(
                hasActiveShift = false, hasLive = false, enabledAndPermitted = true
            )
        )
        assertFalse(
            OngoingWorkNotificationHelper.shouldRepostAfterDismiss(
                hasActiveShift = false, hasLive = true, enabledAndPermitted = true
            )
        )
    }

    @Test
    fun switchOffOrNoPermission_doesNotRepost() {
        assertFalse(
            OngoingWorkNotificationHelper.shouldRepostAfterDismiss(
                hasActiveShift = true, hasLive = true, enabledAndPermitted = false
            )
        )
    }

    @Test
    fun matchesSyncPostCondition_forAllCombinations() {
        // sync: active == null || live == null || !enabled → 취소, 아니면 표시. 판단이 같아야 한다.
        for (a in listOf(false, true)) for (l in listOf(false, true)) for (e in listOf(false, true)) {
            val syncWouldPost = !(a == false || l == false || !e)
            assertEquals(
                "active=$a live=$l enabled=$e",
                syncWouldPost,
                OngoingWorkNotificationHelper.shouldRepostAfterDismiss(a, l, e)
            )
        }
    }
}
