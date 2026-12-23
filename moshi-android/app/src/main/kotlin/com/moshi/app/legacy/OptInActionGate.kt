package com.moshi.app.legacy

import android.content.Context

/**
 * PHASE D INTEGRATION SLOTS — Opt-in Accessibility & Call Monitor Services
 *
 * Neither AccessibilityHelperService nor CallMonitorService is registered or enabled
 * in Phase C. In Phase D, any integration MUST remain strictly opt-in, permission-gated,
 * confirmation-protected, and never perform hidden background monitoring.
 */
interface AccessibilityHelperSlot {
    fun isServiceEnabled(context: Context): Boolean
    fun performApprovedNavigationAction(action: String): Boolean
}

interface CallMonitorSlot {
    fun isMonitoringPermitted(context: Context): Boolean
    fun startUserAuthorizedMonitor(context: Context): Boolean
    fun stopMonitor(context: Context)
}
