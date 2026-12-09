package com.salarycalc.app.widget

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.os.Build
import android.os.Bundle
import android.text.TextPaint
import android.util.SizeF
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import android.widget.Toast
import com.salarycalc.app.R
import com.salarycalc.app.data.SalaryRepository
import com.salarycalc.app.location.LocationConfigStore
import com.salarycalc.app.location.LocationNotificationHelper

/** 홈 위젯: 4×1 · 2×2 · 4×2 (크기 조절 가능, design v2.5 spec 8). 근무 상태와 무관하게 숫자 슬롯을 유지한다. */
class SlimBarWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        val snap = WidgetDataHelper.computeSnapshot(context)
        for (id in appWidgetIds) {
            updateWidget(context, appWidgetManager, id, snap)
        }
        WidgetDataHelper.syncTickerAlarm(context, snap.active != null)
    }

    override fun onAppWidgetOptionsChanged(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetId: Int,
        newOptions: Bundle
    ) {
        updateWidget(context, appWidgetManager, appWidgetId, WidgetDataHelper.computeSnapshot(context))
    }

    override fun onDisabled(context: Context) {
        super.onDisabled(context)
        val hasActive = SalaryRepository(context).loadActiveSession() != null
        WidgetDataHelper.syncTickerAlarm(context, hasActive)
    }

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)
        when (intent.action) {
            ACTION_CLOCK_IN, ACTION_CLOCK_OUT -> {
                val repo = SalaryRepository(context)
                val changed = if (intent.action == ACTION_CLOCK_IN) {
                    repo.clockInIfIdle() != null
                } else {
                    val expectedStart = intent.getLongExtra(EXTRA_SESSION_START_MILLIS, -1L)
                    val record = if (expectedStart > 0) repo.clockOut(expectedStartMillis = expectedStart) else null
                    if (record != null) {
                        LocationNotificationHelper.activeClockOutPrompt(context)?.let { event ->
                            if (event.sessionStartMillis == expectedStart) {
                                LocationConfigStore(context).consumeClockOutPrompt(event)
                                LocationNotificationHelper.cancelActiveClockOutPrompt(context, event)
                            }
                        }
                        LocationNotificationHelper.clockOutBeforeStartWarning(
                            context, record.recognizedStartEpochMillis, record.endEpochMillis
                        )?.let { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() }
                    }
                    record != null
                }
                refreshAllWidgets(context)
                if (changed) {
                    val notifyIntent = Intent(ACTION_STATE_CHANGED).apply {
                        setPackage(context.packageName)
                    }
                    context.sendBroadcast(notifyIntent)
                }
            }
            // Old widgets/notifications do not carry a rendered action or session. A legacy
            // click can refresh the controls after upgrading, but may not change attendance.
            ACTION_TOGGLE_WORK -> refreshAllWidgets(context)
            ACTION_REFRESH_WIDGET,
            Intent.ACTION_DATE_CHANGED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED -> {
                refreshAllWidgets(context)
            }
        }
    }

    companion object {
        private const val ACTION_TOGGLE_WORK = "com.salarycalc.app.ACTION_TOGGLE_WORK"
        internal const val ACTION_CLOCK_IN = "com.salarycalc.app.ACTION_WIDGET_CLOCK_IN"
        internal const val ACTION_CLOCK_OUT = "com.salarycalc.app.ACTION_WIDGET_CLOCK_OUT"
        internal const val EXTRA_SESSION_START_MILLIS = "rendered_session_start_millis"
        const val ACTION_REFRESH_WIDGET = "com.salarycalc.app.ACTION_REFRESH_WIDGET"
        const val ACTION_STATE_CHANGED = "com.salarycalc.app.ACTION_STATE_CHANGED"

        fun refreshAllWidgets(context: Context) {
            val snap = WidgetDataHelper.computeSnapshot(context)
            refreshAll(context, snap)
            com.salarycalc.app.location.OngoingWorkNotificationHelper.sync(context, snap)
            WidgetDataHelper.syncTickerAlarm(context, snap.active != null)
        }

        fun refreshAll(context: Context, snap: WidgetDisplaySnapshot) {
            val mgr = AppWidgetManager.getInstance(context)
            val ids = mgr.getAppWidgetIds(ComponentName(context, SlimBarWidgetProvider::class.java))
            for (id in ids) {
                updateWidget(context, mgr, id, snap)
            }
        }

        /** 2칸 폭 · 2칸 높이 기준(dp). spec 8-1: 폭 <250 또는 높이 <110 → 4×1. */
        private const val WIDE_MIN_WIDTH_DP = 250f
        private const val TALL_MIN_HEIGHT_DP = 110f

        private fun updateWidget(
            context: Context,
            appWidgetManager: AppWidgetManager,
            appWidgetId: Int,
            snap: WidgetDisplaySnapshot
        ) {
            val views = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                // 런처가 실제 크기에 맞는 가장 큰 항목을 고른다 (폭·높이 모두 그 이하인 것 중 최대).
                RemoteViews(
                    buildMap {
                        put(SizeF(140f, 52f), buildViews(context, snap, R.layout.widget_slim_bar_compact))
                        put(SizeF(140f, TALL_MIN_HEIGHT_DP), buildViews(context, snap, R.layout.widget_slim_bar_compact))
                        put(SizeF(WIDE_MIN_WIDTH_DP, TALL_MIN_HEIGHT_DP), buildViews(context, snap, R.layout.widget_slim_bar_wide))
                        for (width in listOf(WIDE_MIN_WIDTH_DP, 320f, 380f)) {
                            for (height in listOf(52f, 60f)) {
                                val size = SizeF(width, height)
                                put(size, buildViews(context, snap, R.layout.widget_slim_bar, size))
                            }
                        }
                    }
                )
            } else {
                val options = appWidgetManager.getAppWidgetOptions(appWidgetId)
                val width = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH)
                val height = options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT)
                buildViews(context, snap, layoutFor(width.toFloat(), height.toFloat()), SizeF(width.toFloat(), height.toFloat()))
            }
            appWidgetManager.updateAppWidget(appWidgetId, views)
        }

        /** spec 8-1 레이아웃 선택 기준 (API 30 이하). */
        internal fun layoutFor(widthDp: Float, heightDp: Float): Int = when {
            heightDp < TALL_MIN_HEIGHT_DP -> R.layout.widget_slim_bar
            widthDp >= WIDE_MIN_WIDTH_DP -> R.layout.widget_slim_bar_wide
            widthDp >= 110f -> R.layout.widget_slim_bar_compact
            else -> R.layout.widget_slim_bar
        }

        /** Keep the amount/rate centered, with equal space for the two side stacks. */
        private fun slimAmountSize(context: Context, snap: WidgetDisplaySnapshot, size: SizeF, started: Boolean): Float {
            val metrics = context.resources.displayMetrics
            val paint = TextPaint().apply { typeface = Typeface.DEFAULT_BOLD }
            fun dp(n: Float) = n * metrics.density
            fun width(text: String, sp: Float): Float {
                paint.textSize = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, metrics)
                return paint.measureText(text)
            }
            val today = WidgetDataHelper.formatWon(PayBarRenderer.todayWon(snap))
            val accrued = "${WidgetDataHelper.formatWon(PayBarRenderer.accruedWon(snap))}원"
            val side = maxOf(dp(61f), width(accrued, 13f), width("● 휴일 근무", 13f))
            val center = dp(size.width - 16f) - side * 2f
            val tag = if (started) PayBarRenderer.perSecRateText(snap, compactUnit = false) else "세후"
            val tagWidth = width(tag, 13f) + dp(if (started) 31f else 15f)
            val height = dp(size.height - if (snap.showAfterTax && snap.todayGrossWon > 0L) 7f else 2f)
            val preferred = PayBarRenderer.amountTextSizeSp(today, large = false, slimBar = true).toInt()
            for (sp in preferred downTo 16) {
                val numberWidth = width(today, sp.toFloat())
                val lineHeight = paint.fontMetrics.run { descent - ascent }
                if (lineHeight <= height && numberWidth + width("원", kotlin.math.round(sp * 0.55f)) + tagWidth <= center) {
                    return sp.toFloat()
                }
            }
            return 16f
        }

        private fun buildViews(
            context: Context,
            snap: WidgetDisplaySnapshot,
            layout: Int,
            slimSize: SizeF? = null
        ): RemoteViews {
            val views = RemoteViews(context.packageName, layout)
            val openApp = WidgetDataHelper.openAppPendingIntent(context, 2230)
            views.setOnClickPendingIntent(R.id.widget_slim_root, openApp)
            views.setOnClickPendingIntent(R.id.slim_body_area, openApp)

            val working = snap.active != null
            val started = working && snap.live?.isPendingStart == false
            val isWide = layout == R.layout.widget_slim_bar_wide
            val isCompact = layout == R.layout.widget_slim_bar_compact

            // 2x2·4x2에는 출근/퇴근 버튼 유지, 4x1은 순수 티커형(아이콘·퇴근버튼 제거, 전체 탭=앱 열기)
            if (isWide || isCompact) {
                val attendance = WidgetDataHelper.attendanceActionPendingIntent(
                    context, 2232, snap.active?.rawStartEpochMillis
                )
                views.setOnClickPendingIntent(R.id.slim_action_button, attendance)
                views.setOnClickPendingIntent(R.id.slim_clock_in_button, attendance)
                views.setViewVisibility(R.id.slim_action_button, if (working) View.VISIBLE else View.GONE)
                views.setViewVisibility(R.id.slim_clock_in_button, if (working) View.GONE else View.VISIBLE)
            }

            val fittedAmountSize = slimSize?.takeIf { !isWide && !isCompact }?.let {
                slimAmountSize(context, snap, it, started)
            }
            PayBarRenderer.bindAmount(views, snap, large = isWide, amountSizeOverride = fittedAmountSize)
            PayBarRenderer.bindStatus(views, snap)

            val accentColor = PayBarRenderer.accentColorInt(snap)
            val tierColor = PayBarRenderer.tierColor(snap)
            val secondaryColor = PayBarRenderer.secondaryTextColorInt(snap)
            val showGauge = snap.showAfterTax && snap.todayGrossWon > 0L

            if (!isCompact) {
                if (started) {
                    views.setTextColor(R.id.slim_chronometer, tierColor)
                    views.setTextColor(R.id.slim_timer_idle, tierColor)
                    val shortStatus = when {
                        snap.live?.isOnBreak == true -> "● 휴게 중"
                        snap.active?.isHoliday == true -> "● 휴일 근무"
                        else -> "● 근무 중"
                    }
                    views.setTextColor(R.id.slim_status_on, tierColor)
                    views.setTextViewText(R.id.slim_status_on, shortStatus)
                    views.setViewVisibility(R.id.slim_status_on, View.VISIBLE)
                    views.setViewVisibility(R.id.slim_status_off, View.GONE)
                }
                if (!isWide) {
                    views.setViewVisibility(R.id.slim_status_sep, View.GONE)
                }

                // v2.7.0 고해상도 Canvas 메탈릭 초대형 금액 + 네온 캡슐 뱃지 + 글로우 게이지
                val numberText = WidgetDataHelper.formatWon(PayBarRenderer.todayWon(snap))
                val modeTag = if (snap.showAfterTax) "세후" else "세전"
                val heroDp = if (isWide) {
                    PayBarRenderer.amountTextSizeSp(numberText, large = true).coerceIn(26f, 38f)
                } else {
                    (fittedAmountSize ?: PayBarRenderer.amountTextSizeSp(numberText, large = false, slimBar = true))
                        .coerceIn(16f, 36f)
                }
                val heroBmp = WidgetGraphicRenderer.renderHeroAmount(
                    context = context,
                    numberText = numberText,
                    unitText = "원",
                    accentColor = tierColor,
                    unitColor = secondaryColor,
                    textSizeDp = heroDp
                )
                views.setImageViewBitmap(R.id.slim_amount_img, heroBmp)
                views.setContentDescription(R.id.slim_amount_img, "오늘 $modeTag 급여 ${numberText}원")

                if (started) {
                    val rateText = PayBarRenderer.perSecRateText(snap, compactUnit = false)
                    val pillBmp = WidgetGraphicRenderer.renderRatePill(
                        context = context,
                        text = rateText,
                        accentColor = tierColor,
                        textSizeDp = if (isWide) 12.5f else 11.5f
                    )
                    views.setImageViewBitmap(R.id.slim_rate_img, pillBmp)
                    views.setContentDescription(R.id.slim_rate_img, rateText)
                    views.setViewVisibility(R.id.slim_rate_img, View.VISIBLE)
                } else {
                    views.setViewVisibility(R.id.slim_rate_img, View.GONE)
                }

                if (showGauge) {
                    val barBmp = WidgetGraphicRenderer.renderGlowBar(
                        context = context,
                        netPct = snap.netPct,
                        accentColor = accentColor,
                        widthDp = if (isWide) 220f else 300f,
                        heightDp = if (isWide) 5f else 4f
                    )
                    views.setImageViewBitmap(R.id.slim_tax_bar_img, barBmp)
                    views.setViewVisibility(R.id.slim_tax_bar_img, View.VISIBLE)
                } else {
                    views.setViewVisibility(R.id.slim_tax_bar_img, View.GONE)
                }
                views.setViewVisibility(R.id.slim_tax_bar, View.GONE)

                if (isWide) {
                    views.setTextColor(R.id.slim_mode_tag, secondaryColor)
                    views.setTextViewText(R.id.slim_mode_tag, modeTag)
                    views.setViewVisibility(R.id.slim_mode_tag, View.VISIBLE)

                    val ringPct = if (snap.showAfterTax) snap.netPct else 100
                    val showRing = snap.todayGrossWon > 0L || snap.accruedGrossPay > 0L
                    if (showRing) {
                        val ringBmp = WidgetGraphicRenderer.renderArcGauge(
                            context = context,
                            pct = ringPct,
                            subLabel = if (snap.showAfterTax) "실수령" else "세전",
                            accentColor = accentColor,
                            secondaryColor = secondaryColor,
                            sizeDp = 64f
                        )
                        views.setImageViewBitmap(R.id.slim_ring_img, ringBmp)
                        views.setContentDescription(
                            R.id.slim_ring_img,
                            "${if (snap.showAfterTax) "실수령" else "세전"} ${ringPct}%"
                        )
                        views.setViewVisibility(R.id.slim_ring_img, View.VISIBLE)
                    } else {
                        views.setViewVisibility(R.id.slim_ring_img, View.GONE)
                    }
                } else {
                    views.setTextColor(R.id.slim_mode_tag, secondaryColor)
                    views.setTextViewText(R.id.slim_mode_tag, modeTag)
                    views.setViewVisibility(R.id.slim_mode_tag, if (started) View.GONE else View.VISIBLE)
                }
            } else {
                views.setProgressBar(R.id.slim_tax_bar, 100, snap.netPct, false)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    views.setColorStateList(
                        R.id.slim_tax_bar,
                        "setProgressTintList",
                        ColorStateList.valueOf(accentColor)
                    )
                }
                views.setViewVisibility(R.id.slim_tax_bar, if (showGauge) View.VISIBLE else View.GONE)
            }

            val accruedFormatted = "${WidgetDataHelper.formatWon(PayBarRenderer.accruedWon(snap))}원"
            val subText = when {
                isWide -> "이번 정산 누적 $accruedFormatted"
                isCompact -> "누적 $accruedFormatted"
                else -> "누적\n$accruedFormatted"
            }
            views.setTextColor(R.id.slim_sub, secondaryColor)
            views.setTextViewText(R.id.slim_sub, subText)
            views.setContentDescription(R.id.slim_sub, "이번 정산 누적 $accruedFormatted")
            return views
        }
    }
}
