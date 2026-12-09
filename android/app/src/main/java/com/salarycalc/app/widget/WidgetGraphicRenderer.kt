package com.salarycalc.app.widget

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import kotlin.math.ceil
import kotlin.math.max

/**
 * 홈 위젯 전용 고해상도 Canvas 그래픽 렌더러 (v2.7.0).
 * RemoteViews 기본 TextView/ProgressBar 한계를 넘어 메탈릭 그라데이션 금액,
 * 네온 캡슐 뱃지(+원/초), 모서리 안 잘리는 글로우 게이지 바, 4×2 원형 아크 링을 직접 그린다.
 */
internal object WidgetGraphicRenderer {

    private fun density(context: Context): Float =
        context.resources.displayMetrics.density.coerceIn(1.5f, 3.5f)

    private fun withAlpha(color: Int, alpha: Int): Int =
        Color.argb(alpha.coerceIn(0, 255), Color.red(color), Color.green(color), Color.blue(color))

    private fun brighten(color: Int, factor: Float = 0.28f): Int {
        val r = (Color.red(color) + (255 - Color.red(color)) * factor).toInt().coerceIn(0, 255)
        val g = (Color.green(color) + (255 - Color.green(color)) * factor).toInt().coerceIn(0, 255)
        val b = (Color.blue(color) + (255 - Color.blue(color)) * factor).toInt().coerceIn(0, 255)
        return Color.rgb(r, g, b)
    }

    private fun heavyTypeface(): Typeface =
        try {
            Typeface.create("sans-serif-black", Typeface.BOLD)
        } catch (_: Exception) {
            Typeface.DEFAULT_BOLD
        }

    /**
     * 초대형 메탈릭 그라데이션 금액 + 원 단위 비트맵.
     * - 상단 #FFFFFF → 하단 #D8E0EA 수직 그라데이션 + 은은한 포인트 글로우.
     */
    fun renderHeroAmount(
        context: Context,
        numberText: String,
        unitText: String,
        accentColor: Int,
        unitColor: Int,
        textSizeDp: Float
    ): Bitmap {
        val d = density(context)
        val numSizePx = textSizeDp * d
        val unitSizePx = numSizePx * 0.48f
        val gapPx = 2.5f * d
        val padH = 4f * d
        val padV = 4f * d

        val numPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            typeface = heavyTypeface()
            textSize = numSizePx
            letterSpacing = -0.025f
            fontFeatureSettings = "'tnum'"
        }
        val unitPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            textSize = unitSizePx
            color = unitColor
        }

        val numW = numPaint.measureText(numberText)
        val unitW = unitPaint.measureText(unitText)
        val fm = numPaint.fontMetrics
        val ascent = -fm.ascent
        val descent = fm.descent * 0.65f

        val w = max(1, ceil((numW + gapPx + unitW + padH * 2).toDouble()).toInt())
        val h = max(1, ceil((ascent + descent + padV * 2).toDouble()).toInt())
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)

        val baseline = padV + ascent

        // 은은한 네온 글로우 레이어
        val glowPaint = Paint(numPaint).apply {
            color = withAlpha(accentColor, 65)
            setShadowLayer(5f * d, 0f, 0f, withAlpha(accentColor, 90))
        }
        canvas.drawText(numberText, padH, baseline, glowPaint)

        // 메탈릭 화이트 그라데이션 본문
        numPaint.shader = LinearGradient(
            0f, padV, 0f, baseline + descent,
            Color.parseColor("#FFFFFF"),
            Color.parseColor("#D4DCE6"),
            Shader.TileMode.CLAMP
        )
        canvas.drawText(numberText, padH, baseline, numPaint)
        canvas.drawText(unitText, padH + numW + gapPx, baseline, unitPaint)
        return bmp
    }

    /**
     * 반투명 네온 캡슐 뱃지 (+3.77원/초 또는 세후/세전).
     */
    fun renderRatePill(
        context: Context,
        text: String,
        accentColor: Int,
        textSizeDp: Float = 12f
    ): Bitmap {
        val d = density(context)
        val padH = 7f * d
        val padV = 3.5f * d
        val strokeW = 1f * d

        val textPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            textSize = textSizeDp * d
            color = brighten(accentColor, 0.12f)
            fontFeatureSettings = "'tnum'"
        }
        val tw = textPaint.measureText(text)
        val fm = textPaint.fontMetrics
        val th = fm.descent - fm.ascent

        val w = max(1, ceil((tw + padH * 2 + strokeW * 2).toDouble()).toInt())
        val h = max(1, ceil((th + padV * 2 + strokeW * 2).toDouble()).toInt())
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)

        val rect = RectF(strokeW, strokeW, w - strokeW, h - strokeW)
        val radius = h / 2f

        val bgPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = withAlpha(accentColor, 38)
        }
        val borderPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = strokeW
            color = withAlpha(accentColor, 115)
        }
        canvas.drawRoundRect(rect, radius, radius, bgPaint)
        canvas.drawRoundRect(rect, radius, radius, borderPaint)

        val baseline = (h - th) / 2f - fm.ascent
        canvas.drawText(text, (w - tw) / 2f, baseline, textPaint)
        return bmp
    }

    /**
     * 둥근 필 글로우 그라데이션 게이지 바 (실수령 비율 vs 공제 비율).
     */
    fun renderGlowBar(
        context: Context,
        netPct: Int,
        accentColor: Int,
        deductionColor: Int = Color.parseColor("#F87171"),
        widthDp: Float = 300f,
        heightDp: Float = 5f
    ): Bitmap {
        val d = density(context)
        val w = max(2, (widthDp * d).toInt())
        val h = max(2, (heightDp * d).toInt())
        val bmp = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)
        val r = h / 2f

        // 배경(공제 구간)
        val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.FILL
            color = withAlpha(deductionColor, 220)
        }
        canvas.drawRoundRect(RectF(0f, 0f, w.toFloat(), h.toFloat()), r, r, trackPaint)

        // 전경(실수령 구간, 밝은 그라데이션)
        val pct = netPct.coerceIn(0, 100) / 100f
        val fillW = (w * pct).coerceAtLeast(if (pct > 0f) h.toFloat() else 0f)
        if (fillW > 0f) {
            val fillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.FILL
                shader = LinearGradient(
                    0f, 0f, fillW, 0f,
                    accentColor,
                    brighten(accentColor, 0.35f),
                    Shader.TileMode.CLAMP
                )
            }
            canvas.drawRoundRect(RectF(0f, 0f, fillW, h.toFloat()), r, r, fillPaint)
        }
        return bmp
    }

    /**
     * 4×2 와이드 대시보드용 원형 아크 링 게이지 (실수령 % 시각화).
     */
    fun renderArcGauge(
        context: Context,
        pct: Int,
        subLabel: String,
        accentColor: Int,
        secondaryColor: Int,
        sizeDp: Float = 66f
    ): Bitmap {
        val d = density(context)
        val size = max(16, (sizeDp * d).toInt())
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bmp)

        val stroke = 5.5f * d
        val inset = stroke / 2f + 2f * d
        val oval = RectF(inset, inset, size - inset, size - inset)

        val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke
            color = Color.parseColor("#232833")
        }
        canvas.drawArc(oval, 0f, 360f, false, trackPaint)

        val sweep = (pct.coerceIn(0, 100) / 100f) * 360f
        if (sweep > 0f) {
            val arcPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = stroke
                strokeCap = Paint.Cap.ROUND
                shader = LinearGradient(
                    0f, 0f, size.toFloat(), size.toFloat(),
                    brighten(accentColor, 0.3f),
                    accentColor,
                    Shader.TileMode.CLAMP
                )
            }
            canvas.drawArc(oval, -90f, sweep, false, arcPaint)
        }

        val valPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            typeface = heavyTypeface()
            textSize = 15.5f * d
            color = Color.WHITE
            textAlign = Paint.Align.CENTER
            fontFeatureSettings = "'tnum'"
        }
        val subPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
            typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
            textSize = 9.5f * d
            color = secondaryColor
            textAlign = Paint.Align.CENTER
        }

        val cx = size / 2f
        val cy = size / 2f
        canvas.drawText("${pct.coerceIn(0, 100)}%", cx, cy + 2f * d, valPaint)
        canvas.drawText(subLabel, cx, cy + 13.5f * d, subPaint)
        return bmp
    }
}
