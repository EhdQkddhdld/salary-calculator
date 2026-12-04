package com.salarycalc.app.location

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AttendanceNotificationHistoryCodecTest {
    private fun entry(number: Int) = AttendanceNotificationEntry(
        "entry-$number",
        if (number == 60) "[테스트] 퇴근 했나요?" else "자동 출근 완료",
        if (number == 60) "18:00 or 18:15?" else "출근완료~",
        1700000000000L + number
    )

    @Test
    fun preservesOnlyNewestFiftyPostsAndExactNotifications() {
        val entries = (1..60).fold(emptyList<AttendanceNotificationEntry>()) { existing, n ->
            AttendanceNotificationHistoryCodec.prepend(entry(n), existing)
        }
        val decoded = AttendanceNotificationHistoryCodec.decode(
            AttendanceNotificationHistoryCodec.encode(entries)
        )
        assertEquals(50, decoded.size)
        assertEquals((60 downTo 11).map(::entry), decoded)
    }

    @Test
    fun preservesOrderEvenIfPostsShareTheSameTimestamp() {
        val before = entry(1)
        val after = entry(2).copy(postedAtEpochMillis = before.postedAtEpochMillis)
        val encoded = AttendanceNotificationHistoryCodec.encode(
            AttendanceNotificationHistoryCodec.prepend(after, listOf(before))
        )
        assertEquals(listOf(after, before), AttendanceNotificationHistoryCodec.decode(encoded))
    }

    @Test
    fun malformedFilesReadEmptyAndBadRowsDoNotDropValidRows() {
        assertTrue(AttendanceNotificationHistoryCodec.decode("{broken").isEmpty())
        val valid = AttendanceNotificationHistoryCodec.encode(listOf(entry(3))).removePrefix("[")
        val mixed = """[null,{},{"id":"bad","title":"title","body":"body","postedAtEpochMillis":-1},$valid"""
        assertEquals(listOf(entry(3)), AttendanceNotificationHistoryCodec.decode(mixed))
    }
}
