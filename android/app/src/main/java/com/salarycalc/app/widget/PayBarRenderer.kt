package com.salarycalc.app.widget

import android.graphics.Color
import android.os.SystemClock
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.salarycalc.app.R
import java.time.Instant
import java.time.ZoneId
import java.util.Locale
import kotlin.math.roundToInt

/**
 * 홈 위젯(4×1 · 2×2 · 4×2)과 상시알림(4×1)이 함께 쓰는 금액 · 보조 줄 그리기 (design v2.5, spec 8 · 8A).
 * 색은 레이아웃 XML의 위젯 색 리소스(values · values-night · values-v31 · values-night-v31)가 정한다.
 * 계산은 하지 않는다: 값은 모두 [WidgetDisplaySnapshot]에서 온다.
 */
internal object PayBarRenderer {

    /** 금액 글자 크기(sp). 큰 크기에서 자릿수가 늘면 한 단계씩 줄이고, 4×1 · 2×2는 22sp 밑으로 내리지 않는다. */
    fun amountTextSizeSp(amountText: String, large: Boolean, notification: Boolean = false, slimBar: Boolean = false): Float {
        val len = amountText.length // "101,798" = 7, "1,234,567" = 9
        return when {
            large -> when {
                len <= 7 -> 36f
                len <= 9 -> 32f
                else -> 26f
            }
            notification -> when {
                len <= 7 -> 26f
                len <= 9 -> 23f
                else -> 20f
            }
            slimBar -> when {
                len <= 6 -> 44f
                len <= 7 -> 38f
                len <= 9 -> 30f
                else -> 24f
            }
            else -> when {
                len <= 6 -> 38f
                len <= 7 -> 34f
                len <= 9 -> 27f
                else -> 22f
            }
        }
    }

    fun todayWon(snap: WidgetDisplaySnapshot): Long =
        if (snap.showAfterTax) snap.todayNetWon else snap.todayGrossWon

    fun accruedWon(snap: WidgetDisplaySnapshot): Long =
        if (snap.showAfterTax) snap.accruedNetPay else snap.accruedGrossPay

    /** 금액 숫자와 "원"을 따로 넣는다 ("원"은 XML에서 0.55배 · 보조색). */
    fun bindAmount(views: RemoteViews, snap: WidgetDisplaySnapshot, large: Boolean, notification: Boolean = false, amountSizeOverride: Float? = null) {
        val modeLabel = if (snap.showAfterTax) "세후" else "세전"
        val number = WidgetDataHelper.formatWon(todayWon(snap))
        val size = amountSizeOverride ?: amountTextSizeSp(number, large, notification)
        views.setTextViewText(R.id.slim_amount, number)
        views.setTextViewTextSize(R.id.slim_amount, TypedValue.COMPLEX_UNIT_SP, size)
        views.setTextViewTextSize(
            R.id.slim_amount_unit, TypedValue.COMPLEX_UNIT_SP, (size * 0.55f).roundToInt().toFloat()
        )
        views.setTextColor(R.id.slim_amount_unit, secondaryTextColorInt(snap))
        views.setContentDescription(R.id.slim_amount, "오늘 $modeLabel 급여 ${number}원")
    }

    /**
     * 보조 줄: "근무 중 · 02:40:02" / "출근 대기 · 08:30" / "퇴근 · 8시간 15분" / "출근 전".
     * "근무 중"은 포인트색 TextView, 그 밖의 상태는 보조색 TextView를 보인다.
     */
    fun bindStatus(views: RemoteViews, snap: WidgetDisplaySnapshot) {
        val active = snap.active
        val live = snap.live
        val working = active != null
        val started = working && live?.isPendingStart == false

        val onLabel = when {
            !working -> null
            !started -> "출근 대기"
            live?.isOnBreak == true -> "점심·휴게 중"
            active?.isHoliday == true -> "휴일 근무 중"
            else -> "근무 중"
        }
        val workedMinutes = (snap.todayWorkedHours * 60.0).roundToInt()
        val offLabel = when {
            working -> null
            workedMinutes > 0 || snap.hasTodayCompletedRecord -> "퇴근"
            else -> "출근 전"
        }
        if (onLabel != null) {
            views.setTextColor(R.id.slim_status_on, tierColor(snap))
            views.setTextViewText(R.id.slim_status_on, onLabel)
            views.setViewVisibility(R.id.slim_status_on, View.VISIBLE)
            views.setViewVisibility(R.id.slim_status_off, View.GONE)
        } else {
            views.setTextColor(R.id.slim_status_off, secondaryTextColorInt(snap))
            views.setTextViewText(R.id.slim_status_off, offLabel)
            views.setViewVisibility(R.id.slim_status_on, View.GONE)
            views.setViewVisibility(R.id.slim_status_off, View.VISIBLE)
        }

        val ticking = started && !snap.liveTimerPaused
        val elapsedBase = if (ticking) {
            SystemClock.elapsedRealtime() - snap.liveWorkedMillis.coerceAtLeast(0L)
        } else {
            SystemClock.elapsedRealtime()
        }
        views.setChronometer(R.id.slim_chronometer, elapsedBase, null, ticking)

        val idleText: String? = when {
            ticking -> null
            started -> live?.timerText
            working && active != null -> Instant.ofEpochMilli(active.recognizedStartEpochMillis)
                .atZone(ZoneId.systemDefault())
                .format(WidgetDataHelper.timeFormat)
            workedMinutes > 0 -> formatWorked(workedMinutes)
            else -> null
        }
        val showTimerArea = started || idleText != null
        views.setViewVisibility(R.id.slim_status_sep, if (showTimerArea) View.VISIBLE else View.GONE)
        views.setViewVisibility(R.id.slim_timer_area, if (showTimerArea) View.VISIBLE else View.GONE)
        views.setViewVisibility(R.id.slim_chronometer, if (ticking) View.VISIBLE else View.GONE)
        views.setViewVisibility(R.id.slim_timer_idle, if (!ticking && idleText != null) View.VISIBLE else View.GONE)
        if (idleText != null) {
            views.setTextColor(R.id.slim_timer_idle, secondaryTextColorInt(snap))
            views.setTextViewText(R.id.slim_timer_idle, idleText)
            views.setContentDescription(
                R.id.slim_timer_idle,
                when {
                    started -> "실근무 $idleText"
                    working -> "$idleText 출근 대기"
                    else -> "오늘 $idleText 근무"
                }
            )
        }
    }

    /** "8시간 15분" / "45분" / "8시간". */
    fun formatWorked(totalMinutes: Int): String {
        val h = totalMinutes / 60
        val m = totalMinutes % 60
        return when {
            h > 0 && m > 0 -> "${h}시간 ${m}분"
            h > 0 -> "${h}시간"
            else -> "${m}분"
        }
    }

    /** 사용자 지정 포인트 색상(기본 에메랄드 #34d399). */
    fun accentColorInt(snap: WidgetDisplaySnapshot): Int =
        try {
            Color.parseColor(snap.accentColor)
        } catch (_: Exception) {
            Color.parseColor("#34d399")
        }

    /** 사용자 지정 보조 글자 색상(기본 회색 #a3a9b5). */
    fun secondaryTextColorInt(snap: WidgetDisplaySnapshot): Int =
        try {
            Color.parseColor(snap.secondaryTextColor)
        } catch (_: Exception) {
            Color.parseColor("#a3a9b5")
        }

    /** 6단계 수당 구간별 강조색 (기본 · 평일연장 · 야간 · 주말 · 주말야간 · 주말야간연장 · 휴게). */
    fun tierColor(snap: WidgetDisplaySnapshot): Int {
        val live = snap.live
        val active = snap.active
        val started = active != null && live?.isPendingStart == false
        val accent = accentColorInt(snap)
        if (!started || live == null) return accent
        if (live.isOnBreak) return Color.parseColor("#94a3b8")
        val mult = live.currentMultiplier
        val isNight = live.isNightNow
        val isHoliday = active?.isHoliday == true
        return when {
            isHoliday && isNight && mult >= 2.5 -> Color.parseColor("#f472b6")
            isHoliday && isNight -> Color.parseColor("#c084fc")
            isHoliday -> Color.parseColor("#38bdf8")
            isNight -> Color.parseColor("#818cf8")
            mult >= 1.5 -> Color.parseColor("#fbbf24")
            else -> accent
        }
    }

    /** 초당 금액: 세후 보기면 세후 비율, 세전 보기면 세전 비율 (4×1 1줄 티커에서는 +%.2f/초 압축 표기). */
    fun perSecRateText(snap: WidgetDisplaySnapshot, compactUnit: Boolean = false): String {
        val rate = if (snap.showAfterTax) snap.perSecNetRate else (snap.live?.perSecRate ?: 0.0)
        val pattern = if (compactUnit) "+%.2f/초" else "+%.2f원/초"
        return String.format(Locale.KOREA, pattern, rate)
    }
}
