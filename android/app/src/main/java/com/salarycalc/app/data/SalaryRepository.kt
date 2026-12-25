package com.salarycalc.app.data

import android.content.Context
import android.content.SharedPreferences
import com.salarycalc.app.domain.SalaryCalculator
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate

class SalaryRepository internal constructor(private val prefs: SharedPreferences) {
    constructor(context: Context) : this(
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    )

    data class PayState(
        val settings: SalarySettings,
        val records: List<WorkRecord>,
        val adjustments: List<PeriodAdjustment>,
        val active: ActiveSession?
    )

    // SharedPreferences.getAll() copies the committed map in one read. Never combine
    // a pre-clock-out active shift with the post-clock-out record list.
    fun loadPayState(): PayState {
        val values = prefs.all
        val settings = runCatching { (values[KEY_SETTINGS] as? String)?.let { parseSettingsJson(JSONObject(it)) } }.getOrNull()
        val records = runCatching { (values[KEY_RECORDS] as? String)?.let { parseRecordsJson(JSONArray(it)) } }.getOrNull()
        val adjustments = runCatching { (values[KEY_ADJUSTMENTS] as? String)?.let { parseAdjustmentsJson(JSONArray(it)) } }.getOrNull()
        val recStart = (values[KEY_ACTIVE_REC_START] as? Long)?.takeIf { it > 0 }
        val active = recStart?.let {
            ActiveSession(values[KEY_ACTIVE_RAW_START] as? Long ?: it, it, values[KEY_ACTIVE_HOLIDAY] as? Boolean ?: false)
        }
        return PayState(settings ?: SalarySettings(), records.orEmpty(), adjustments.orEmpty(), active)
    }

    fun loadUpdatedAtMillis(): Long = prefs.getLong(KEY_UPDATED_AT, 0L)

    fun loadSettings(): SalarySettings {
        val raw = prefs.getString(KEY_SETTINGS, null) ?: return SalarySettings()
        return try {
            parseSettingsJson(JSONObject(raw))
        } catch (_: Exception) {
            SalarySettings()
        }
    }

    fun saveSettings(settings: SalarySettings, updatedAt: Long = System.currentTimeMillis()) = synchronized(stateLock) {
        prefs.edit()
            .putString(KEY_SETTINGS, serializeSettingsJson(settings).toString())
            .putLong(KEY_UPDATED_AT, updatedAt)
            .commit()
        Unit
    }

    fun loadRecords(): List<WorkRecord> {
        val raw = prefs.getString(KEY_RECORDS, null) ?: return emptyList()
        return try {
            parseRecordsJson(JSONArray(raw))
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun saveRecords(records: List<WorkRecord>, updatedAt: Long = System.currentTimeMillis()) = synchronized(stateLock) {
        prefs.edit()
            .putString(KEY_RECORDS, serializeRecordsJson(records).toString())
            .putLong(KEY_UPDATED_AT, updatedAt)
            .commit()
        Unit
    }

    fun addRecord(record: WorkRecord) {
        val current = loadRecords().toMutableList()
        current.add(record)
        saveRecords(current)
    }

    fun deleteRecord(id: String) {
        saveRecords(loadRecords().filterNot { it.id == id })
    }

    fun loadAdjustments(): List<PeriodAdjustment> {
        val raw = prefs.getString(KEY_ADJUSTMENTS, null) ?: return emptyList()
        return try {
            parseAdjustmentsJson(JSONArray(raw))
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun saveAdjustments(adjustments: List<PeriodAdjustment>, updatedAt: Long = System.currentTimeMillis()) {
        prefs.edit()
            .putString(KEY_ADJUSTMENTS, serializeAdjustmentsJson(adjustments).toString())
            .putLong(KEY_UPDATED_AT, updatedAt)
            .commit()
    }

    fun addAdjustment(adjustment: PeriodAdjustment) {
        val current = loadAdjustments().toMutableList()
        current.add(adjustment)
        saveAdjustments(current)
    }

    fun deleteAdjustment(id: String) {
        saveAdjustments(loadAdjustments().filterNot { it.id == id })
    }

    fun loadActiveSession(): ActiveSession? = synchronized(stateLock) {
        val recStart = prefs.getLong(KEY_ACTIVE_REC_START, -1L)
        if (recStart <= 0L) return@synchronized null
        val rawStart = prefs.getLong(KEY_ACTIVE_RAW_START, recStart)
        val isHoliday = prefs.getBoolean(KEY_ACTIVE_HOLIDAY, false)
        ActiveSession(rawStart, recStart, isHoliday)
    }

    private fun saveActiveSession(session: ActiveSession?): Boolean {
        val updatedAt = maxOf(System.currentTimeMillis(), loadUpdatedAtMillis() + 1L)
        val editor = prefs.edit().putLong(KEY_UPDATED_AT, updatedAt)
        if (session == null) {
            editor
                .remove(KEY_ACTIVE_RAW_START)
                .remove(KEY_ACTIVE_REC_START)
                .remove(KEY_ACTIVE_HOLIDAY)
        } else {
            editor
                .putLong(KEY_ACTIVE_RAW_START, session.rawStartEpochMillis)
                .putLong(KEY_ACTIVE_REC_START, session.recognizedStartEpochMillis)
                .putBoolean(KEY_ACTIVE_HOLIDAY, session.isHoliday)
        }
        return editor.commit()
    }

    fun cancelClockIn(expectedStartMillis: Long): Boolean = synchronized(stateLock) {
        if (loadActiveSession()?.rawStartEpochMillis != expectedStartMillis) return false
        saveActiveSession(null)
    }

    fun clockIn(
        isHoliday: Boolean = SalaryCalculator.isWeekend(LocalDate.now()),
        nowMillis: Long = System.currentTimeMillis(),
        overrideRecognizedMillis: Long? = null
    ): ActiveSession = synchronized(stateLock) {
        val settings = loadSettings()
        val recognized = overrideRecognizedMillis ?: SalaryCalculator.snapClockInMillis(nowMillis, isHoliday, settings)
        val session = ActiveSession(nowMillis, recognized, isHoliday)
        saveActiveSession(session)
        session
    }

    fun clockInIfIdle(
        isHoliday: Boolean = SalaryCalculator.isWeekend(LocalDate.now()),
        nowMillis: Long = System.currentTimeMillis(),
        overrideRecognizedMillis: Long? = null
    ): ActiveSession? = synchronized(stateLock) {
        if (loadActiveSession() != null) return null
        clockIn(isHoliday, nowMillis, overrideRecognizedMillis)
    }

    fun updateActiveRecognizedStart(recognizedMillis: Long) {
        if (loadActiveSession() != null) {
            prefs.edit()
                .putLong(KEY_ACTIVE_REC_START, recognizedMillis)
                .putLong(KEY_UPDATED_AT, maxOf(System.currentTimeMillis(), loadUpdatedAtMillis() + 1L))
                .commit()
        }
    }

    fun setActiveHoliday(isHoliday: Boolean) {
        if (loadActiveSession() != null) {
            prefs.edit()
                .putBoolean(KEY_ACTIVE_HOLIDAY, isHoliday)
                .putLong(KEY_UPDATED_AT, maxOf(System.currentTimeMillis(), loadUpdatedAtMillis() + 1L))
                .commit()
        }
    }

    fun undoClockOut(rawStartMillis: Long, endMillis: Long): Boolean = synchronized(stateLock) {
        if (loadActiveSession() != null) return false
        val records = loadRecords()
        val match = records.lastOrNull {
            it.rawStartEpochMillis == rawStartMillis && it.endEpochMillis == endMillis
        } ?: return false
        val kept = records.filterNot { it.id == match.id }
        val updatedAt = maxOf(System.currentTimeMillis(), loadUpdatedAtMillis() + 1L)
        prefs.edit()
            .putString(KEY_RECORDS, serializeRecordsJson(kept).toString())
            .putLong(KEY_ACTIVE_RAW_START, match.rawStartEpochMillis)
            .putLong(KEY_ACTIVE_REC_START, match.recognizedStartEpochMillis)
            .putBoolean(KEY_ACTIVE_HOLIDAY, match.isHoliday)
            .putLong(KEY_UPDATED_AT, updatedAt)
            .commit()
    }

    fun clockOut(
        endMillis: Long? = null,
        expectedStartMillis: Long? = null,
        expectedRecognizedStartMillis: Long? = null,
        roundExplicitEnd: Boolean = false
    ): WorkRecord? = synchronized(stateLock) {
        val active = loadActiveSession() ?: return null
        if (expectedStartMillis != null && active.rawStartEpochMillis != expectedStartMillis) return null
        if (expectedRecognizedStartMillis != null &&
            active.recognizedStartEpochMillis != expectedRecognizedStartMillis
        ) return null
        val savedAt = System.currentTimeMillis()
        val target = endMillis ?: savedAt
        if (target <= 0L || target > savedAt) return null
        val settings = loadSettings()
        val recognizedEnd = if (endMillis == null || roundExplicitEnd) {
            SalaryCalculator.computeExitQuarterOptions(target, settings.clockOutUnitMinutes).second
        } else target
        if (recognizedEnd <= 0L || recognizedEnd > savedAt) return null
        // A floored departure may precede a rounded-up arrival. Keep both times for the record
        // (pay is zero) while rejecting malformed or unrelated historic times.
        if (recognizedEnd <= active.recognizedStartEpochMillis &&
            (active.recognizedStartEpochMillis - recognizedEnd > 24 * 60 * 60_000L ||
                recognizedEnd % 60_000L != 0L)
        ) return null
        val record = WorkRecord(
            rawStartEpochMillis = active.rawStartEpochMillis,
            recognizedStartEpochMillis = active.recognizedStartEpochMillis,
            endEpochMillis = recognizedEnd,
            isHoliday = active.isHoliday,
            breakMinutes = settings.defaultBreakMinutes,
            scheduledBreakMinutes = settings.defaultBreakMinutes
        )
        val saved = prefs.edit()
            .putString(KEY_RECORDS, serializeRecordsJson(loadRecords() + record).toString())
            .remove(KEY_ACTIVE_RAW_START)
            .remove(KEY_ACTIVE_REC_START)
            .remove(KEY_ACTIVE_HOLIDAY)
            .putLong(KEY_UPDATED_AT, maxOf(savedAt, loadUpdatedAtMillis() + 1L))
            .commit()
        if (saved) record else null
    }

    /**
     * WebView PWA ↔ Android 위젯 양방향 동기화용 전체 상태 JSON 직렬화 (schemaVersion: 2 호환)
     */
    fun exportFullStateJson(): String = synchronized(stateLock) {
        val active = loadActiveSession()
        val root = JSONObject().apply {
            put("schemaVersion", 2)
            put("updatedAtMillis", loadUpdatedAtMillis())
            put("exportedAtMillis", System.currentTimeMillis())
            put("settings", serializeSettingsJson(loadSettings()))
            put("records", serializeRecordsJson(loadRecords()))
            put("adjustments", serializeAdjustmentsJson(loadAdjustments()))
            if (active != null) {
                put("activeSession", JSONObject().apply {
                    put("rawStartEpochMillis", active.rawStartEpochMillis)
                    put("recognizedStartEpochMillis", active.recognizedStartEpochMillis)
                    put("isHoliday", active.isHoliday)
                })
            } else {
                put("activeSession", JSONObject.NULL)
            }
        }
        root.toString()
    }

    /**
     * WebView PWA → Android SharedPreferences 전체 상태 반영
     */
    fun importFullStateJson(jsonText: String): Boolean = synchronized(stateLock) {
        try {
            val root = JSONObject(jsonText)
            val settingsObj = root.optJSONObject("settings") ?: return false
            val importedSettings = parseSettingsJson(settingsObj)
            val importedRecords = root.optJSONArray("records")?.let { parseRecordsJson(it) } ?: emptyList()
            val importedAdjustments = root.optJSONArray("adjustments")?.let { parseAdjustmentsJson(it) } ?: emptyList()
            val updatedAt = root.optLong("updatedAtMillis", System.currentTimeMillis())
            val currentUpdatedAt = loadUpdatedAtMillis()
            if (currentUpdatedAt > 0L && updatedAt < currentUpdatedAt) {
                return@synchronized false
            }

            val activeObj = root.optJSONObject("activeSession")
            val importedActive = if (activeObj != null) {
                val recStart = activeObj.optLong("recognizedStartEpochMillis", -1L)
                if (recStart > 0L) {
                    ActiveSession(
                        rawStartEpochMillis = activeObj.optLong("rawStartEpochMillis", recStart),
                        recognizedStartEpochMillis = recStart,
                        isHoliday = activeObj.optBoolean("isHoliday", false)
                    )
                } else null
            } else null

            val editor = prefs.edit()
                .putString(KEY_SETTINGS, serializeSettingsJson(importedSettings).toString())
                .putString(KEY_RECORDS, serializeRecordsJson(importedRecords).toString())
                .putString(KEY_ADJUSTMENTS, serializeAdjustmentsJson(importedAdjustments).toString())
                .putLong(KEY_UPDATED_AT, updatedAt)

            if (importedActive != null) {
                editor
                    .putLong(KEY_ACTIVE_RAW_START, importedActive.rawStartEpochMillis)
                    .putLong(KEY_ACTIVE_REC_START, importedActive.recognizedStartEpochMillis)
                    .putBoolean(KEY_ACTIVE_HOLIDAY, importedActive.isHoliday)
            } else {
                editor
                    .remove(KEY_ACTIVE_RAW_START)
                    .remove(KEY_ACTIVE_REC_START)
                    .remove(KEY_ACTIVE_HOLIDAY)
            }
            editor.commit()
        } catch (_: Exception) {
            false
        }
    }

    fun exportBackupJson(): String {
        val root = JSONObject().apply {
            put("schemaVersion", 2)
            put("exportedAtMillis", System.currentTimeMillis())
            put("settings", serializeSettingsJson(loadSettings()))
            put("records", serializeRecordsJson(loadRecords()))
            put("adjustments", serializeAdjustmentsJson(loadAdjustments()))
        }
        return root.toString(2)
    }

    fun importBackupJson(jsonText: String): Boolean = importFullStateJson(jsonText)

    private fun parseSettingsJson(obj: JSONObject): SalarySettings {
        val d = SalarySettings()
        val baseSalary = obj.optLong("baseSalary", d.baseSalary)
        val preservation = obj.optLong("preservationAllowance", d.preservationAllowance)
        val healthBase = obj.optLong("healthInsuranceBase", d.healthInsuranceBase)
        val pension = obj.optLong("nationalPension", d.nationalPension)
        val defaultBreakMinutes = obj.optInt("defaultBreakMinutes", d.defaultBreakMinutes).coerceAtLeast(0)
        val morningBreakMinutes = obj.optInt("morningBreakMinutes", 0).coerceIn(0, defaultBreakMinutes)
        val afternoonBreakMinutes = obj.optInt("afternoonBreakMinutes", 0)
            .coerceIn(0, defaultBreakMinutes - morningBreakMinutes)
        val defaultConfigured = (baseSalary + preservation) > 0L
        val defaultAutoIns = if (obj.has("useAutoInsurance")) {
            obj.optBoolean("useAutoInsurance", d.useAutoInsurance)
        } else {
            (healthBase == 0L && pension == 0L)
        }
        return SalarySettings(
            isConfigured = obj.optBoolean("isConfigured", defaultConfigured),
            annualSalary = obj.optLong("annualSalary", d.annualSalary).coerceAtLeast(0L),
            annualDivisor = obj.optInt("annualDivisor", d.annualDivisor).coerceIn(1, 24),
            periodStartDay = obj.optInt("periodStartDay", d.periodStartDay).coerceIn(1, 28),
            baseSalary = baseSalary.coerceAtLeast(0L),
            preservationAllowance = preservation.coerceAtLeast(0L),
            hourlyWage = obj.optDouble("hourlyWage", d.hourlyWage).takeIf { it.isFinite() }?.coerceAtLeast(0.0) ?: d.hourlyWage,
            nonTaxableMonthly = obj.optLong("nonTaxableMonthly", d.nonTaxableMonthly).coerceAtLeast(0L),
            regularStartHour = obj.optInt("regularStartHour", d.regularStartHour).coerceIn(0, 23),
            regularStartMinute = obj.optInt("regularStartMinute", d.regularStartMinute).coerceIn(0, 59),
            earlyDeadlineHour = obj.optInt("earlyDeadlineHour", d.earlyDeadlineHour).coerceIn(0, 23),
            earlyDeadlineMinute = obj.optInt("earlyDeadlineMinute", d.earlyDeadlineMinute).coerceIn(0, 59),
            regularHoursPerDay = obj.optDouble("regularHoursPerDay", d.regularHoursPerDay).takeIf { it.isFinite() }?.coerceIn(1.0, 24.0) ?: d.regularHoursPerDay,
            defaultBreakMinutes = defaultBreakMinutes,
            morningBreakMinutes = morningBreakMinutes,
            afternoonBreakMinutes = afternoonBreakMinutes,
            useBreakWindow = obj.optBoolean("useBreakWindow", d.useBreakWindow),
            lunchStartHour = obj.optInt("lunchStartHour", d.lunchStartHour).coerceIn(0, 23),
            lunchStartMinute = obj.optInt("lunchStartMinute", d.lunchStartMinute).coerceIn(0, 59),
            lunchEndHour = obj.optInt("lunchEndHour", d.lunchEndHour).coerceIn(0, 23),
            lunchEndMinute = obj.optInt("lunchEndMinute", d.lunchEndMinute).coerceIn(0, 59),
            accentColor = obj.optString("accentColor", d.accentColor).trim().lowercase().takeIf {
                it.matches(Regex("^#[0-9a-f]{6}$"))
            } ?: d.accentColor,
            secondaryTextColor = obj.optString("secondaryTextColor", d.secondaryTextColor).trim().lowercase().takeIf {
                it.matches(Regex("^#[0-9a-f]{6}$"))
            } ?: d.secondaryTextColor,
            workingDaysPerMonthForDailyView = obj.optInt("workingDaysPerMonthForDailyView", d.workingDaysPerMonthForDailyView),
            enableClockInSnap = obj.optBoolean("enableClockInSnap", d.enableClockInSnap),
            clockInUnitMinutes = obj.optInt("clockInUnitMinutes", d.clockInUnitMinutes).coerceIn(5, 60),
            clockOutUnitMinutes = obj.optInt("clockOutUnitMinutes", d.clockOutUnitMinutes).coerceIn(5, 60),
            clockOutRangeMinutes = obj.optInt("clockOutRangeMinutes", d.clockOutRangeMinutes).coerceIn(15, 180),
            promptOnManualClockOut = obj.optBoolean("promptOnManualClockOut", d.promptOnManualClockOut),
            overtimeMultiplier = obj.optDouble("overtimeMultiplier", d.overtimeMultiplier),
            holidayMultiplier = obj.optDouble("holidayMultiplier", d.holidayMultiplier),
            holidayOvertimeMultiplier = obj.optDouble("holidayOvertimeMultiplier", d.holidayOvertimeMultiplier),
            nightAddMultiplier = obj.optDouble("nightAddMultiplier", d.nightAddMultiplier),
            nightStartHour = obj.optInt("nightStartHour", d.nightStartHour).coerceIn(0, 23),
            nightEndHour = obj.optInt("nightEndHour", d.nightEndHour).coerceIn(0, 23),
            useSimplifiedTaxTable = obj.optBoolean("useSimplifiedTaxTable", d.useSimplifiedTaxTable),
            dependentsCount = obj.optInt("dependentsCount", d.dependentsCount).coerceIn(1, 11),
            children8to20Count = obj.optInt("children8to20Count", d.children8to20Count).coerceAtLeast(0),
            taxWithholdingPercent = obj.optInt("taxWithholdingPercent", d.taxWithholdingPercent).coerceIn(80, 120),
            taxCalibrationFactor = obj.optDouble("taxCalibrationFactor", d.taxCalibrationFactor).coerceIn(0.5, 1.5),
            useAutoInsurance = defaultAutoIns,
            healthInsuranceBase = healthBase,
            healthInsuranceLongTerm = obj.optLong("healthInsuranceLongTerm", d.healthInsuranceLongTerm),
            nationalPension = pension,
            unionFee = obj.optLong("unionFee", d.unionFee),
            employmentInsuranceRate = obj.optDouble("employmentInsuranceRate", d.employmentInsuranceRate),
            incomeTaxRate = obj.optDouble("incomeTaxRate", d.incomeTaxRate)
        )
    }

    private fun serializeSettingsJson(settings: SalarySettings): JSONObject = JSONObject().apply {
        put("isConfigured", settings.isConfigured)
        put("annualSalary", settings.annualSalary)
        put("annualDivisor", settings.annualDivisor)
        put("periodStartDay", settings.periodStartDay)
        put("baseSalary", settings.baseSalary)
        put("preservationAllowance", settings.preservationAllowance)
        put("hourlyWage", settings.hourlyWage.takeIf { it.isFinite() } ?: 0.0)
        put("nonTaxableMonthly", settings.nonTaxableMonthly)
        put("regularStartHour", settings.regularStartHour)
        put("regularStartMinute", settings.regularStartMinute)
        put("earlyDeadlineHour", settings.earlyDeadlineHour)
        put("earlyDeadlineMinute", settings.earlyDeadlineMinute)
        put("regularHoursPerDay", settings.regularHoursPerDay.takeIf { it.isFinite() } ?: 8.0)
        put("defaultBreakMinutes", settings.defaultBreakMinutes)
        put("morningBreakMinutes", settings.morningBreakMinutes)
        put("afternoonBreakMinutes", settings.afternoonBreakMinutes)
        put("useBreakWindow", settings.useBreakWindow)
        put("lunchStartHour", settings.lunchStartHour)
        put("lunchStartMinute", settings.lunchStartMinute)
        put("lunchEndHour", settings.lunchEndHour)
        put("lunchEndMinute", settings.lunchEndMinute)
        put("accentColor", settings.accentColor)
        put("secondaryTextColor", settings.secondaryTextColor)
        put("workingDaysPerMonthForDailyView", settings.workingDaysPerMonthForDailyView)
        put("enableClockInSnap", settings.enableClockInSnap)
        put("clockInUnitMinutes", settings.clockInUnitMinutes)
        put("clockOutUnitMinutes", settings.clockOutUnitMinutes)
        put("clockOutRangeMinutes", settings.clockOutRangeMinutes)
        put("promptOnManualClockOut", settings.promptOnManualClockOut)
        put("overtimeMultiplier", settings.overtimeMultiplier.takeIf { it.isFinite() } ?: 1.5)
        put("holidayMultiplier", settings.holidayMultiplier.takeIf { it.isFinite() } ?: 1.5)
        put("holidayOvertimeMultiplier", settings.holidayOvertimeMultiplier.takeIf { it.isFinite() } ?: 2.0)
        put("nightAddMultiplier", settings.nightAddMultiplier.takeIf { it.isFinite() } ?: 0.5)
        put("nightStartHour", settings.nightStartHour)
        put("nightEndHour", settings.nightEndHour)
        put("useSimplifiedTaxTable", settings.useSimplifiedTaxTable)
        put("dependentsCount", settings.dependentsCount)
        put("children8to20Count", settings.children8to20Count)
        put("taxWithholdingPercent", settings.taxWithholdingPercent)
        put("taxCalibrationFactor", settings.taxCalibrationFactor.takeIf { it.isFinite() } ?: 1.0)
        put("useAutoInsurance", settings.useAutoInsurance)
        put("healthInsuranceBase", settings.healthInsuranceBase)
        put("healthInsuranceLongTerm", settings.healthInsuranceLongTerm)
        put("nationalPension", settings.nationalPension)
        put("unionFee", settings.unionFee)
        put("employmentInsuranceRate", settings.employmentInsuranceRate.takeIf { it.isFinite() } ?: 0.009)
        put("incomeTaxRate", settings.incomeTaxRate.takeIf { it.isFinite() } ?: 0.0)
    }

    private fun parseRecordsJson(arr: JSONArray): List<WorkRecord> {
        val list = mutableListOf<WorkRecord>()
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            val recStart = obj.optLong("recognizedStartEpochMillis", obj.optLong("startEpochMillis"))
            val rawStart = obj.optLong("rawStartEpochMillis", recStart)
            list.add(
                WorkRecord(
                    id = obj.optString("id"),
                    rawStartEpochMillis = rawStart,
                    recognizedStartEpochMillis = recStart,
                    endEpochMillis = obj.optLong("endEpochMillis"),
                    isHoliday = obj.optBoolean("isHoliday", false),
                    breakMinutes = obj.optInt("breakMinutes", 60),
                    memo = obj.optString("memo", ""),
                    scheduledBreakMinutes = if (obj.isNull("scheduledBreakMinutes")) null
                        else obj.optInt("scheduledBreakMinutes", obj.optInt("breakMinutes", 60)).coerceAtLeast(0),
                    leaveType = obj.optString("leaveType", "").takeIf {
                        it == "annual" || it == "half_am" || it == "half_pm"
                    }
                )
            )
        }
        return list.sortedByDescending { it.recognizedStartEpochMillis }
    }

    private fun serializeRecordsJson(records: List<WorkRecord>): JSONArray {
        val arr = JSONArray()
        records.sortedByDescending { it.recognizedStartEpochMillis }.forEach { r ->
            arr.put(JSONObject().apply {
                put("id", r.id)
                put("rawStartEpochMillis", r.rawStartEpochMillis)
                put("recognizedStartEpochMillis", r.recognizedStartEpochMillis)
                put("endEpochMillis", r.endEpochMillis)
                put("isHoliday", r.isHoliday)
                put("breakMinutes", r.breakMinutes)
                r.scheduledBreakMinutes?.let { put("scheduledBreakMinutes", it) }
                r.leaveType?.takeIf { it.isNotBlank() }?.let { put("leaveType", it) }
                put("memo", r.memo)
            })
        }
        return arr
    }

    private fun parseAdjustmentsJson(arr: JSONArray): List<PeriodAdjustment> {
        val list = mutableListOf<PeriodAdjustment>()
        for (i in 0 until arr.length()) {
            val obj = arr.getJSONObject(i)
            list.add(
                PeriodAdjustment(
                    id = obj.optString("id"),
                    periodKey = obj.optString("periodKey"),
                    label = obj.optString("label", "기타 항목"),
                    amount = obj.optLong("amount", 0L),
                    isTaxable = obj.optBoolean("isTaxable", true)
                )
            )
        }
        return list
    }

    private fun serializeAdjustmentsJson(adjustments: List<PeriodAdjustment>): JSONArray {
        val arr = JSONArray()
        adjustments.forEach { a ->
            arr.put(JSONObject().apply {
                put("id", a.id)
                put("periodKey", a.periodKey)
                put("label", a.label)
                put("amount", a.amount)
                put("isTaxable", a.isTaxable)
            })
        }
        return arr
    }

    companion object {
        private val stateLock = Any()
        private const val PREFS_NAME = "salary_calculator_prefs"
        private const val KEY_SETTINGS = "settings_json"
        private const val KEY_RECORDS = "records_json"
        private const val KEY_ADJUSTMENTS = "adjustments_json"
        private const val KEY_ACTIVE_RAW_START = "active_raw_start_millis"
        private const val KEY_ACTIVE_REC_START = "active_rec_start_millis"
        private const val KEY_ACTIVE_HOLIDAY = "active_holiday"
        private const val KEY_UPDATED_AT = "updated_at_millis"
    }
}
