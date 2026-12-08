package com.salarycalc.app.location

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class BootGeofenceReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED ||
            intent.action == Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            com.salarycalc.app.widget.SlimBarWidgetProvider.refreshAllWidgets(context)
            val pending = goAsync()
            try {
                WorkplaceGeofenceManager.restoreGeofence(context, force = true) {
                    pending.finish()
                }
            } catch (_: Exception) {
                pending.finish()
            }
        }
    }
}
