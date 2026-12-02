package com.salarycalc.app

import com.salarycalc.app.data.PayslipCalibrationInput
import com.salarycalc.app.data.SalarySettings
import com.salarycalc.app.domain.SalaryCalculator
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId

/**
 * shared/parity-vectors.json 공통 테스트 벡터 검증:
 * 웹앱(TypeScript)과 안드로이드 위젯(Kotlin) 엔진의 계산 결과가 1원 오차도 없이 일치함을 보장
 */
class ParityVectorTest {

    private val zone = ZoneId.systemDefault()

    private fun loadVectorsJson(): JSONObject {
        val candidates = listOf(
            File("../../shared/parity-vectors.json"),
            File("../shared/parity-vectors.json"),
            File("shared/parity-vectors.json")
        )
        val file = candidates.firstOrNull { it.exists() }
            ?: error("Could not locate shared/parity-vectors.json from ${File(".").absolutePath}")
        return JSONObject(file.readText(Charsets.UTF_8))
    }

    @Test
    fun testSharedParityVectorsMatchTypeScriptEngine() {
        val root = loadVectorsJson()

        // 1. 2026 국세청 간이세액표 벡터 검증
        val taxArr = root.getJSONArray("ntsTaxVectors")
        assertTrue(taxArr.length() > 0)
        for (i in 0 until taxArr.length()) {
            val v = taxArr.getJSONObject(i)
            val actual = SalaryCalculator.calculateNtsSimplifiedIncomeTax(
                monthlyTaxableWon = v.getLong("monthlyTaxableWon"),
                dependentsCount = v.getInt("dependents"),
                children8to20Count = v.getInt("children"),
                withholdingPercent = v.getInt("withholdingPct"),
                calibrationFactor = v.getDouble("calibration")
            )
            assertEquals("NTS tax vector #$i mismatch", v.getLong("expectedTax"), actual)
        }

        // 2. 조출 자동 스냅 벡터 검증
        val snapArr = root.getJSONArray("snapVectors")
        val settings = SalarySettings(isConfigured = true, enableClockInSnap = true)
        for (i in 0 until snapArr.length()) {
            val s = snapArr.getJSONObject(i)
            val rawMs = LocalDateTime.of(
                LocalDate.of(2026, 12, 2),
                LocalTime.of(s.getInt("rawHour"), s.getInt("rawMinute"))
            ).atZone(zone).toInstant().toEpochMilli()
            val snapped = SalaryCalculator.snapClockInMillis(rawMs, false, settings)
            val actualTime = Instant.ofEpochMilli(snapped).atZone(zone).toLocalTime()
            assertEquals(
                "Snap vector #$i mismatch",
                LocalTime.of(s.getInt("expectedHour"), s.getInt("expectedMinute")),
                actualTime
            )
        }

        // 3. 5블록 교차 산출 마법사 벡터 검증
        val wv = root.getJSONObject("wizardVector")
        val gross = wv.getLong("grossPay")
        val tax = SalaryCalculator.calculateNtsSimplifiedIncomeTax(
            gross,
            wv.getInt("dependentsCount"),
            wv.getInt("children8to20Count"),
            100
        )
        val local = SalaryCalculator.floorToTen(tax * 0.1)
        val emp = SalaryCalculator.floorToTen(gross * 0.009)
        val totalDed = tax + local +
            wv.getLong("healthInsuranceBase") +
            wv.getLong("healthInsuranceLongTerm") +
            wv.getLong("nationalPension") +
            emp +
            wv.getLong("unionFee")

        val res = SalaryCalculator.calibrateFromContractAndPayslip(
            PayslipCalibrationInput(
                annualSalary = wv.getLong("annualSalary"),
                annualDivisor = wv.getInt("annualDivisor"),
                grossPay = gross,
                totalDeduction = totalDed,
                baseSalary = wv.getLong("baseSalary"),
                preservationAllowance = wv.getLong("preservationAllowance"),
                overtimePay = wv.getLong("overtimePay"),
                overtimeHours = wv.getDouble("overtimeHours"),
                nightHours = wv.getDouble("nightHours"),
                holidayHours = wv.getDouble("holidayHours"),
                holidayOvertimeHours = wv.getDouble("holidayOvertimeHours"),
                incomeTax = tax,
                localIncomeTax = local,
                dependentsCount = wv.getInt("dependentsCount"),
                children8to20Count = wv.getInt("children8to20Count"),
                healthInsuranceBase = wv.getLong("healthInsuranceBase"),
                healthInsuranceLongTerm = wv.getLong("healthInsuranceLongTerm"),
                nationalPension = wv.getLong("nationalPension"),
                employmentInsurance = emp,
                unionFee = wv.getLong("unionFee")
            )
        )

        assertEquals(wv.getLong("expectedContractMonthlyBase"), res.contractMonthlyBase)
        assertEquals(wv.getDouble("expectedWeightedExtraHours"), res.weightedExtraHours, 0.001)
        assertEquals(wv.getDouble("expectedDerivedHourlyWage"), res.derivedHourlyWage, 0.01)
        assertEquals(wv.getInt("expectedMatchedWithholdingPercent"), res.matchedWithholdingPercent)
        assertEquals(0L, res.simulatedNetPayDiff)
    }
}
