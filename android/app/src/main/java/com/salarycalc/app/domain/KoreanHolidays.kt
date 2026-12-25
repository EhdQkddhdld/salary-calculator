package com.salarycalc.app.domain

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.MonthDay

/**
 * 대한민국 법정 공휴일·대체공휴일 판별 유틸 (2026~2028년 전체 확정/관보·천문연 기준).
 * 2026~2028년 외 연도는 고정 양력 공휴일 기준으로 fallback 판별한다.
 */
object KoreanHolidays {

    private val HOLIDAYS_2026: Map<LocalDate, String> = mapOf(
        LocalDate.of(2026, 1, 1) to "신정",
        LocalDate.of(2026, 2, 16) to "설날 연휴",
        LocalDate.of(2026, 2, 17) to "설날",
        LocalDate.of(2026, 2, 18) to "설날 연휴",
        LocalDate.of(2026, 3, 1) to "삼일절",
        LocalDate.of(2026, 3, 2) to "대체공휴일(삼일절)",
        LocalDate.of(2026, 5, 1) to "노동절",
        LocalDate.of(2026, 5, 5) to "어린이날",
        LocalDate.of(2026, 5, 24) to "부처님오신날",
        LocalDate.of(2026, 5, 25) to "대체공휴일(부처님오신날)",
        LocalDate.of(2026, 6, 3) to "제9회 전국동시지방선거",
        LocalDate.of(2026, 6, 6) to "현충일",
        LocalDate.of(2026, 7, 17) to "제헌절",
        LocalDate.of(2026, 8, 15) to "광복절",
        LocalDate.of(2026, 8, 17) to "대체공휴일(광복절)",
        LocalDate.of(2026, 9, 24) to "추석 연휴",
        LocalDate.of(2026, 9, 25) to "추석",
        LocalDate.of(2026, 9, 26) to "추석 연휴",
        LocalDate.of(2026, 10, 3) to "개천절",
        LocalDate.of(2026, 10, 5) to "대체공휴일(개천절)",
        LocalDate.of(2026, 10, 9) to "한글날",
        LocalDate.of(2026, 12, 25) to "성탄절",
    )

    private val HOLIDAYS_2027: Map<LocalDate, String> = mapOf(
        LocalDate.of(2027, 1, 1) to "신정",
        LocalDate.of(2027, 2, 6) to "설날 연휴",
        LocalDate.of(2027, 2, 7) to "설날",
        LocalDate.of(2027, 2, 8) to "설날 연휴",
        LocalDate.of(2027, 2, 9) to "대체공휴일(설날)",
        LocalDate.of(2027, 3, 1) to "삼일절",
        LocalDate.of(2027, 5, 1) to "노동절",
        LocalDate.of(2027, 5, 3) to "대체공휴일(노동절)",
        LocalDate.of(2027, 5, 5) to "어린이날",
        LocalDate.of(2027, 5, 13) to "부처님오신날",
        LocalDate.of(2027, 6, 6) to "현충일",
        LocalDate.of(2027, 7, 17) to "제헌절",
        LocalDate.of(2027, 7, 19) to "대체공휴일(제헌절)",
        LocalDate.of(2027, 8, 15) to "광복절",
        LocalDate.of(2027, 8, 16) to "대체공휴일(광복절)",
        LocalDate.of(2027, 9, 14) to "추석 연휴",
        LocalDate.of(2027, 9, 15) to "추석",
        LocalDate.of(2027, 9, 16) to "추석 연휴",
        LocalDate.of(2027, 10, 3) to "개천절",
        LocalDate.of(2027, 10, 4) to "대체공휴일(개천절)",
        LocalDate.of(2027, 10, 9) to "한글날",
        LocalDate.of(2027, 10, 11) to "대체공휴일(한글날)",
        LocalDate.of(2027, 12, 25) to "성탄절",
        LocalDate.of(2027, 12, 27) to "대체공휴일(성탄절)",
    )

    private val HOLIDAYS_2028: Map<LocalDate, String> = mapOf(
        LocalDate.of(2028, 1, 1) to "신정",
        LocalDate.of(2028, 1, 26) to "설날 연휴",
        LocalDate.of(2028, 1, 27) to "설날",
        LocalDate.of(2028, 1, 28) to "설날 연휴",
        LocalDate.of(2028, 3, 1) to "삼일절",
        LocalDate.of(2028, 4, 12) to "제23대 국회의원선거",
        LocalDate.of(2028, 5, 1) to "노동절",
        LocalDate.of(2028, 5, 2) to "부처님오신날",
        LocalDate.of(2028, 5, 5) to "어린이날",
        LocalDate.of(2028, 6, 6) to "현충일",
        LocalDate.of(2028, 7, 17) to "제헌절",
        LocalDate.of(2028, 8, 15) to "광복절",
        LocalDate.of(2028, 10, 2) to "추석 연휴",
        LocalDate.of(2028, 10, 3) to "개천절·추석",
        LocalDate.of(2028, 10, 4) to "추석 연휴",
        LocalDate.of(2028, 10, 5) to "대체공휴일(추석)",
        LocalDate.of(2028, 10, 9) to "한글날",
        LocalDate.of(2028, 12, 25) to "성탄절",
    )

    private val HOLIDAYS_2026_TO_2028: Map<LocalDate, String> =
        HOLIDAYS_2026 + HOLIDAYS_2027 + HOLIDAYS_2028

    private val FIXED_SOLAR_HOLIDAYS: Map<MonthDay, String> = mapOf(
        MonthDay.of(1, 1) to "신정",
        MonthDay.of(3, 1) to "삼일절",
        MonthDay.of(5, 1) to "노동절",
        MonthDay.of(5, 5) to "어린이날",
        MonthDay.of(6, 6) to "현충일",
        MonthDay.of(7, 17) to "제헌절",
        MonthDay.of(8, 15) to "광복절",
        MonthDay.of(10, 3) to "개천절",
        MonthDay.of(10, 9) to "한글날",
        MonthDay.of(12, 25) to "성탄절",
    )

    fun holidayName(date: LocalDate): String? =
        if (date.year in 2026..2028) {
            HOLIDAYS_2026_TO_2028[date]
        } else {
            FIXED_SOLAR_HOLIDAYS[MonthDay.from(date)]
        }

    fun isPublicHoliday(date: LocalDate): Boolean = holidayName(date) != null

    fun isWeekend(date: LocalDate): Boolean =
        date.dayOfWeek == DayOfWeek.SATURDAY || date.dayOfWeek == DayOfWeek.SUNDAY

    fun isWeekendOrHoliday(date: LocalDate): Boolean =
        isWeekend(date) || isPublicHoliday(date)
}
