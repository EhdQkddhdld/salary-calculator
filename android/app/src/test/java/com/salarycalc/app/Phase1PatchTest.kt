package com.salarycalc.app

import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.domain.KoreanHolidays
import com.salarycalc.app.location.GeofenceGuard
import com.salarycalc.app.location.OngoingWorkNotificationHelper
import com.salarycalc.app.widget.WidgetDataHelper
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId

class Phase1PatchTest {

    @Test
    fun koreanHolidays_covers2026To2028IncludingSubstitutesAndChristmas() {
        // 2026
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 1, 1)))
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 2, 17))) // 설날
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 3, 2))) // 삼일절 대체
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 5, 1))) // 노동절
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 5, 25))) // 부처님오신날 대체
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 6, 3))) // 지방선거
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 7, 17))) // 제헌절
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 8, 17))) // 광복절 대체
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 9, 25))) // 추석
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 10, 5))) // 개천절 대체
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2026, 12, 25))) // 성탄절
        assertEquals("성탄절", KoreanHolidays.holidayName(LocalDate.of(2026, 12, 25)))

        // 2027
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2027, 2, 9))) // 설날 대체
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2027, 5, 3))) // 노동절 대체
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2027, 7, 19))) // 제헌절 대체
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2027, 12, 27))) // 성탄절 대체

        // 2028
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2028, 4, 12))) // 23대 총선
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2028, 5, 2))) // 부처님오신날
        assertTrue(KoreanHolidays.isPublicHoliday(LocalDate.of(2028, 10, 5))) // 추석 대체

        // Normal weekday
        val normalWeekday = LocalDate.of(2026, 12, 24)
        assertFalse(KoreanHolidays.isPublicHoliday(normalWeekday))
        assertFalse(KoreanHolidays.isWeekendOrHoliday(normalWeekday))
    }

    @Test
    fun geofenceGuard_filtersInaccurateGpsLocations() {
        assertTrue(GeofenceGuard.isAccuracyAcceptable(hasAccuracy = false, accuracyMeters = 0f, radiusMeters = 200))
        assertTrue(GeofenceGuard.isAccuracyAcceptable(hasAccuracy = true, accuracyMeters = 35f, radiusMeters = 200))
        assertTrue(GeofenceGuard.isAccuracyAcceptable(hasAccuracy = true, accuracyMeters = 150f, radiusMeters = 200))
        assertFalse(GeofenceGuard.isAccuracyAcceptable(hasAccuracy = true, accuracyMeters = 180f, radiusMeters = 200))
        assertFalse(GeofenceGuard.isAccuracyAcceptable(hasAccuracy = true, accuracyMeters = 0f, radiusMeters = 200))
        assertFalse(GeofenceGuard.isAccuracyAcceptable(hasAccuracy = true, accuracyMeters = Float.NaN, radiusMeters = 200))
        // Scales up for larger radius
        assertTrue(GeofenceGuard.isAccuracyAcceptable(hasAccuracy = true, accuracyMeters = 250f, radiusMeters = 400))
        assertFalse(GeofenceGuard.isAccuracyAcceptable(hasAccuracy = true, accuracyMeters = 320f, radiusMeters = 400))
    }

    @Test
    fun geofenceGuard_suppressesSameDayAndHolidaysWhenEnabled() {
        val christmas = LocalDate.of(2026, 12, 25)
        val weekday = LocalDate.of(2026, 12, 24)

        assertTrue(GeofenceGuard.shouldSkipAutoClockIn(christmas, skipWeekendAndHoliday = true, suppressedDate = null))
        assertFalse(GeofenceGuard.shouldSkipAutoClockIn(christmas, skipWeekendAndHoliday = false, suppressedDate = null))
        assertTrue(GeofenceGuard.shouldSkipAutoClockIn(weekday, skipWeekendAndHoliday = true, suppressedDate = "2026-12-24"))
        assertFalse(GeofenceGuard.shouldSkipAutoClockIn(weekday, skipWeekendAndHoliday = true, suppressedDate = "2026-12-23"))
        assertFalse(GeofenceGuard.shouldSkipAutoClockIn(weekday, skipWeekendAndHoliday = true, suppressedDate = null))
    }

    @Test
    fun geofenceGuard_lunchWindowUsesConfiguredTimesWithBuffer() {
        val zone = ZoneId.of("Asia/Seoul")
        val settings = SalarySettings(
            lunchStartHour = 11,
            lunchStartMinute = 30,
            lunchEndHour = 12,
            lunchEndMinute = 30
        )
        fun at(h: Int, m: Int): Long =
            LocalDateTime.of(2026, 12, 24, h, m).atZone(zone).toInstant().toEpochMilli()

        assertFalse(GeofenceGuard.isLunchWindow(at(10, 59), settings, bufferMinutes = 30, zoneId = zone))
        assertTrue(GeofenceGuard.isLunchWindow(at(11, 0), settings, bufferMinutes = 30, zoneId = zone))
        assertTrue(GeofenceGuard.isLunchWindow(at(12, 0), settings, bufferMinutes = 30, zoneId = zone))
        assertTrue(GeofenceGuard.isLunchWindow(at(13, 0), settings, bufferMinutes = 30, zoneId = zone))
        assertFalse(GeofenceGuard.isLunchWindow(at(13, 1), settings, bufferMinutes = 30, zoneId = zone))
    }

    @Test
    fun widgetTimer_doesNotFreezeOnLegacy4hRuleWhenBreakWindowEnabled() {
        val fourHoursTenMin = (4 * 60 + 10) * 60_000L
        // Legacy mode still pauses during the 4h statutory break bucket
        assertTrue(
            WidgetDataHelper.isLiveTimerPausedForWidget(
                useBreakWindow = false,
                isOnBreak = false,
                elapsedMillis = fourHoursTenMin,
                defaultBreakMinutes = 60
            )
        )
        // Break-window mode ignores legacy 4h/8h freeze when outside configured break window
        assertFalse(
            WidgetDataHelper.isLiveTimerPausedForWidget(
                useBreakWindow = true,
                isOnBreak = false,
                elapsedMillis = fourHoursTenMin,
                defaultBreakMinutes = 60
            )
        )
        // Break-window mode pauses when actually inside configured lunch window
        assertTrue(
            WidgetDataHelper.isLiveTimerPausedForWidget(
                useBreakWindow = true,
                isOnBreak = true,
                elapsedMillis = fourHoursTenMin,
                defaultBreakMinutes = 60
            )
        )
    }

    @Test
    fun tickerAlarm_onlySuppressedWhenExitPromptMatchesActiveSession() {
        assertFalse(WidgetDataHelper.shouldSuppressTickerForPrompt(null, 1000L))
        assertTrue(WidgetDataHelper.shouldSuppressTickerForPrompt(1000L, 1000L))
        assertFalse(WidgetDataHelper.shouldSuppressTickerForPrompt(1000L, 2000L))
        assertTrue(WidgetDataHelper.shouldSuppressTickerForPrompt(1000L, null))
    }

    @Test
    fun ongoingNotification_showsBreakLabelOnWeekdays() {
        assertTrue(OngoingWorkNotificationHelper.shouldHideStatusLabel(startedForLine = true, isHoliday = false, isOnBreak = false))
        assertFalse(OngoingWorkNotificationHelper.shouldHideStatusLabel(startedForLine = true, isHoliday = false, isOnBreak = true))
        assertFalse(OngoingWorkNotificationHelper.shouldHideStatusLabel(startedForLine = true, isHoliday = true, isOnBreak = false))
        assertFalse(OngoingWorkNotificationHelper.shouldHideStatusLabel(startedForLine = false, isHoliday = false, isOnBreak = false))
    }
}
