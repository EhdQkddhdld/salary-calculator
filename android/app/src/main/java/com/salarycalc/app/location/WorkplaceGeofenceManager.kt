package com.salarycalc.app.location

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.location.Location
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.google.android.gms.location.CurrentLocationRequest
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import com.google.android.gms.tasks.Task
import com.google.android.gms.tasks.Tasks

object WorkplaceGeofenceManager {

    private const val GEOFENCE_REQUEST_ID = "salary_calc_workplace_geofence"
    private const val DWELL_LOITERING_DELAY_MS = 2 * 60_000
    private val mainHandler = Handler(Looper.getMainLooper())
    private var pendingSync: Task<Unit> = Tasks.forResult(Unit)

    @SuppressLint("MissingPermission")
    fun checkWorkplaceDistance(context: Context, onResult: (String) -> Unit) {
        val store = LocationConfigStore(context)
        if (!store.load().hasWorkplace) {
            onResult("먼저 회사 위치를 등록해 주세요.")
            return
        }
        if (!store.hasFineLocationPermission()) {
            onResult("현재 위치를 확인하려면 정밀 위치 권한이 필요해요.")
            return
        }

        val request = CurrentLocationRequest.Builder()
            .setPriority(Priority.PRIORITY_HIGH_ACCURACY)
            .setMaxUpdateAgeMillis(0L)
            .setDurationMillis(15_000L)
            .build()
        val unavailable = "현재 위치를 가져오지 못했어요. 위치 서비스를 켜고 다시 시도해 주세요."
        try {
            LocationServices.getFusedLocationProviderClient(context)
                .getCurrentLocation(request, CancellationTokenSource().token)
                .addOnSuccessListener { current ->
                    val workplace = store.load()
                    if (current == null || !workplace.hasWorkplace) {
                        onResult(if (current == null) unavailable else "먼저 회사 위치를 등록해 주세요.")
                        return@addOnSuccessListener
                    }
                    val center = Location("workplace").apply {
                        latitude = workplace.latitude
                        longitude = workplace.longitude
                    }
                    val distance = current.distanceTo(center)
                    val accuracy = current.accuracy
                    val position = when {
                        !current.hasAccuracy() -> "위치 정확도를 확인할 수 없어요."
                        kotlin.math.abs(distance - workplace.radiusMeters) <= accuracy ->
                            "감지 반경 경계에 가까워요."
                        distance <= workplace.radiusMeters -> "감지 반경 안으로 추정돼요."
                        else -> "감지 반경 밖으로 추정돼요."
                    }
                    val accuracyText = if (current.hasAccuracy()) {
                        " · 위치 오차 약 ${kotlin.math.ceil(accuracy).toInt()}m"
                    } else {
                        ""
                    }
                    onResult("등록 위치까지 약 ${kotlin.math.round(distance).toInt()}m$accuracyText · $position")
                }
                .addOnFailureListener { onResult(unavailable) }
        } catch (_: SecurityException) {
            onResult("현재 위치를 확인하려면 정밀 위치 권한이 필요해요.")
        }
    }

    private fun geofencePendingIntent(context: Context, create: Boolean): PendingIntent? {
        val intent = Intent(context, GeofenceBroadcastReceiver::class.java).apply {
            action = GeofenceBroadcastReceiver.ACTION_GEOFENCE_EVENT
        }
        var flags = if (create) PendingIntent.FLAG_UPDATE_CURRENT else PendingIntent.FLAG_NO_CREATE
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            flags = flags or PendingIntent.FLAG_MUTABLE
        }
        return PendingIntent.getBroadcast(context, 2200, intent, flags)
    }

    fun syncGeofence(
        context: Context,
        initialEnter: Boolean = true,
        onDone: ((Boolean, String) -> Unit)? = null
    ) {
        enqueueSync(context, initialEnter = initialEnter, onlyIfNeeded = false, onDone = onDone)
    }

    fun restoreGeofence(
        context: Context,
        force: Boolean = false,
        onDone: (() -> Unit)? = null
    ) {
        enqueueSync(context, initialEnter = false, onlyIfNeeded = !force) { _, _ ->
            onDone?.invoke()
        }
    }

    private fun enqueueSync(
        context: Context,
        initialEnter: Boolean,
        onlyIfNeeded: Boolean,
        onDone: ((Boolean, String) -> Unit)?
    ) {
        val appContext = context.applicationContext
        mainHandler.post {
            pendingSync = pendingSync.continueWithTask {
                performSync(appContext, initialEnter, onlyIfNeeded, onDone)
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun performSync(
        context: Context,
        initialEnter: Boolean,
        onlyIfNeeded: Boolean,
        onDone: ((Boolean, String) -> Unit)?
    ): Task<Unit> {
        val store = LocationConfigStore(context)
        val config = store.load()
        val existingIntent = geofencePendingIntent(context, create = false)

        if (onlyIfNeeded && (!config.enabled || !config.hasWorkplace)) {
            onDone?.invoke(true, "위치 연동이 비활성화되었습니다.")
            return Tasks.forResult(Unit)
        }
        if (onlyIfNeeded && existingIntent != null && store.hasRegisteredCurrentVersion()) {
            onDone?.invoke(true, "회사 위치 감지(반경 ${config.radiusMeters}m)가 활성화되었습니다.")
            return Tasks.forResult(Unit)
        }

        fun report(success: Boolean, message: String, registered: Boolean = success) {
            store.recordGeofenceRegistration(registered, message)
            onDone?.invoke(success, message)
        }

        store.invalidateGeofenceRegistration()
        val client = LocationServices.getGeofencingClient(context)
        if (!config.enabled || !config.hasWorkplace) {
            val disabled = "위치 연동이 비활성화되었습니다."
            if (existingIntent == null) {
                report(true, disabled, registered = false)
                return Tasks.forResult(Unit)
            }
            return client.removeGeofences(existingIntent).continueWith { task ->
                if (task.isSuccessful) {
                    existingIntent.cancel()
                    report(true, disabled, registered = false)
                } else {
                    report(false, "위치 감지 해제에 실패했어요.")
                }
            }
        }

        if (!store.hasFineLocationPermission() || !store.hasBackgroundLocationPermission()) {
            report(false, "위치(항상 허용) 권한이 필요합니다.")
            return Tasks.forResult(Unit)
        }

        if (!config.latitude.isFinite() || config.latitude !in -90.0..90.0 ||
            !config.longitude.isFinite() || config.longitude !in -180.0..180.0
        ) {
            report(false, "저장된 회사 위치 좌표가 올바르지 않습니다.", registered = false)
            return Tasks.forResult(Unit)
        }

        val pendingIntent = checkNotNull(geofencePendingIntent(context, create = true))
        return try {
            val geofence = Geofence.Builder()
                .setRequestId(GEOFENCE_REQUEST_ID)
                .setCircularRegion(
                    config.latitude,
                    config.longitude,
                    config.radiusMeters.coerceIn(50, 1000).toFloat()
                )
                .setExpirationDuration(Geofence.NEVER_EXPIRE)
                .setTransitionTypes(
                    Geofence.GEOFENCE_TRANSITION_ENTER or
                        Geofence.GEOFENCE_TRANSITION_DWELL or
                        Geofence.GEOFENCE_TRANSITION_EXIT
                )
                .setLoiteringDelay(DWELL_LOITERING_DELAY_MS)
                .build()

            val request = GeofencingRequest.Builder()
                .setInitialTrigger(if (initialEnter) GeofencingRequest.INITIAL_TRIGGER_ENTER else 0)
                .addGeofence(geofence)
                .build()

            // Google Play services replaces the existing fence with the same request ID.
            client.addGeofences(request, pendingIntent).continueWith { task ->
                if (task.isSuccessful) {
                    report(true, "회사 위치 감지(반경 ${config.radiusMeters}m)가 활성화되었습니다.")
                } else {
                    report(false, "위치 감지 등록 실패: ${task.exception?.localizedMessage ?: "권한/GPS 확인"}")
                }
            }
        } catch (_: SecurityException) {
            report(false, "위치(항상 허용) 권한이 필요합니다.")
            Tasks.forResult(Unit)
        }
    }

    @SuppressLint("MissingPermission")
    fun captureCurrentLocation(
        context: Context,
        onResult: (Boolean, Double, Double, String) -> Unit
    ) {
        val store = LocationConfigStore(context)
        if (!store.hasFineLocationPermission()) {
            onResult(false, 0.0, 0.0, "먼저 위치 권한을 허용해 주세요.")
            return
        }

        val fused = LocationServices.getFusedLocationProviderClient(context)
        val cts = CancellationTokenSource()
        fused.getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cts.token)
            .addOnSuccessListener { loc ->
                if (loc != null) {
                    onResult(true, loc.latitude, loc.longitude, "현재 위치가 회사로 등록되었습니다.")
                } else {
                    fused.lastLocation
                        .addOnSuccessListener { last ->
                            if (last != null) {
                                onResult(true, last.latitude, last.longitude, "최근 위치가 회사로 등록되었습니다.")
                            } else {
                                onResult(false, 0.0, 0.0, "GPS 위치를 가져오지 못했습니다. 위치 서비스를 켜고 다시 시도해 주세요.")
                            }
                        }
                        .addOnFailureListener {
                            onResult(false, 0.0, 0.0, "위치를 가져오지 못했습니다.")
                        }
                }
            }
            .addOnFailureListener {
                onResult(false, 0.0, 0.0, "GPS 조회에 실패했습니다. 위치 설정을 확인해 주세요.")
            }
    }
}
