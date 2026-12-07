package com.salarycalc.app.location

/** Identifies the original geofence prompt and binds it to exactly one active shift. */
internal data class ClockOutPromptEvent(val sessionStartMillis: Long, val exitMillis: Long) {
    val token: String get() = "$sessionStartMillis:$exitMillis"

    fun matches(activeStartMillis: Long?, nowMillis: Long): Boolean =
        sessionStartMillis > 0 && activeStartMillis == sessionStartMillis &&
            exitMillis in sessionStartMillis..nowMillis

    fun isCurrent(
        activeStartMillis: Long?,
        nowMillis: Long,
        enabled: Boolean,
        latestExitMillis: Long?,
        pendingToken: String?
    ): Boolean = enabled && matches(activeStartMillis, nowMillis) &&
        latestExitMillis == exitMillis && pendingToken == token

    fun shouldAutoShow(
        activeStartMillis: Long?,
        nowMillis: Long,
        enabled: Boolean,
        latestExitMillis: Long?,
        pendingToken: String?,
        shownToken: String?
    ): Boolean = isCurrent(activeStartMillis, nowMillis, enabled, latestExitMillis, pendingToken) &&
        shownToken != token
}
