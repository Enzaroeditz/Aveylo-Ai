package com.moshi.app.voice;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.content.ContextCompat;

import com.moshi.app.MainActivity;
import com.moshi.app.accessibility.MoshiAccessibilityService;

/**
 * Runs ONLY during an explicitly user-started Live voice session so Android keeps
 * microphone/audio active across app switches, with an ongoing Stop notification.
 * Renders a MOSHI-styled expandable Notch Island overlay centered beneath the
 * display cutout (OriginOS 6 Atomic Island friendly).
 */
public final class LiveVoiceService extends Service {
    public static final String STOP = "com.moshi.app.STOP_LIVE";
    public static final String START_AGENT = "com.moshi.app.START_AGENT";
    private static final String CHANNEL_ID = "moshi_live_voice";
    private static final int NOTIFICATION_ID = 42;

    public interface AgentOverlayCallback {
        void onAgentApprove();
        void onAgentCancel();
        void onAgentStop();
    }

    public static volatile boolean running = false;
    public static volatile boolean overlayVisible = false;
    private static volatile boolean appInForeground = false;

    private static volatile LiveVoiceService activeInstance;
    private static volatile AgentOverlayCallback agentCallback;
    private static volatile String currentStateLabel = "Connecting";
    private static volatile String currentCaption = "Preparing voice session…";
    private static volatile boolean agentActive = false;
    private static volatile boolean agentConfirmVisible = false;
    private static volatile String agentConfirmTitle = "";
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());
    private static final Typeface UI_FONT = Typeface.create("sans-serif-medium", Typeface.NORMAL);
    private static final Typeface UI_FONT_REGULAR = Typeface.create("sans-serif", Typeface.NORMAL);

    public static void setAppInForeground(boolean foreground) {
        appInForeground = foreground;
        final LiveVoiceService svc = activeInstance;
        if (svc == null) return;
        MAIN_HANDLER.post(svc::syncOverlayVisibility);
    }

    private WindowManager windows;
    private LinearLayout rootIsland;
    private LinearLayout expandedPanel;
    private LinearLayout agentConfirmRow;
    private TextView agentConfirmText;
    private TextView stopPillBtn;
    private View stateDot;
    private TextView pillLabelView;
    private TextView captionView;
    private View tapCursorView;
    private boolean expanded = false;
    private final Runnable hideTapRunnable = this::removeTapCursor;

    public static void setAgentOverlayCallback(AgentOverlayCallback callback) {
        agentCallback = callback;
    }

    /**
     * Thread-safe hook allowing MoshiVoiceSessionOrchestrator to update the
     * floating Notch Island pill state and caption live while switching apps.
     */
    public static void updateStatus(String stateLabel, String caption) {
        if (stateLabel != null && !stateLabel.trim().isEmpty()) {
            currentStateLabel = stateLabel.trim();
        }
        if (caption != null && !caption.trim().isEmpty()) {
            currentCaption = caption.trim();
        }
        final LiveVoiceService svc = activeInstance;
        if (svc == null) {
            return;
        }
        MAIN_HANDLER.post(svc::refreshOverlayUi);
    }

    /**
     * Updates the floating Notch Island ticker during an autonomous screen-agent run.
     */
    public static void updateAgentStatus(String stateLabel, String caption, boolean isRunning) {
        agentActive = isRunning;
        if (stateLabel != null && !stateLabel.trim().isEmpty()) {
            currentStateLabel = stateLabel.trim();
        }
        if (caption != null && !caption.trim().isEmpty()) {
            currentCaption = caption.trim();
        }
        final LiveVoiceService svc = activeInstance;
        if (svc == null) {
            return;
        }
        MAIN_HANDLER.post(() -> {
            if (isRunning && !svc.expanded) {
                svc.expanded = true;
                if (svc.expandedPanel != null) svc.expandedPanel.setVisibility(View.VISIBLE);
            }
            svc.refreshOverlayUi();
        });
    }

    public static void showAgentConfirmation(String label, String promptText) {
        agentConfirmVisible = true;
        agentConfirmTitle = promptText != null ? promptText : ("Tap \"" + label + "\"?");
        final LiveVoiceService svc = activeInstance;
        if (svc == null) {
            return;
        }
        MAIN_HANDLER.post(() -> {
            svc.expanded = true;
            if (svc.expandedPanel != null) svc.expandedPanel.setVisibility(View.VISIBLE);
            svc.refreshOverlayUi();
        });
    }

    public static void hideAgentConfirmation() {
        agentConfirmVisible = false;
        agentConfirmTitle = "";
        final LiveVoiceService svc = activeInstance;
        if (svc == null) {
            return;
        }
        MAIN_HANDLER.post(svc::refreshOverlayUi);
    }

    /**
     * Pulses a glowing MOSHI aqua-teal target ring at normalized screen coordinates (0..1)
     * right where MOSHI taps on another app (click-through, non-focusable).
     */
    public static void showTapIndicator(float xPercent, float yPercent, String label) {
        final LiveVoiceService svc = activeInstance;
        if (svc == null) {
            return;
        }
        MAIN_HANDLER.post(() -> svc.renderTapCursor(xPercent, yPercent));
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (STOP.equals(action)) {
            endSession();
            return START_NOT_STICKY;
        }
        boolean isAgentMode = START_AGENT.equals(action);

        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) {
            manager.createNotificationChannel(
                new NotificationChannel(
                    CHANNEL_ID,
                    "Aveylo Live Voice",
                    NotificationManager.IMPORTANCE_LOW
                )
            );
        }

        PendingIntent openApp = PendingIntent.getActivity(
            this,
            0,
            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent stopCall = PendingIntent.getService(
            this,
            1,
            new Intent(this, LiveVoiceService.class).setAction(STOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle(isAgentMode ? "Aveylo Agent · running" : "Aveylo Live · microphone active")
            .setContentText(isAgentMode ? "Tap Stop anytime to halt screen actions." : "Voice session active. Tap Stop to end.")
            .setContentIntent(openApp)
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_CALL)
            .addAction(new Notification.Action.Builder(null, "Stop", stopCall).build());

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        }
        Notification notification = builder.build();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                boolean hasMic = ContextCompat.checkSelfPermission(
                    this,
                    Manifest.permission.RECORD_AUDIO
                ) == PackageManager.PERMISSION_GRANTED;
                int fgsType = (!isAgentMode && hasMic)
                    ? (ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                        | ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
                    : ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                startForeground(NOTIFICATION_ID, notification, fgsType);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (SecurityException | IllegalStateException e) {
            // Android 14-16 / OriginOS 6 may block FGS start if permission revoked or backgrounded
            endSession();
            return START_NOT_STICKY;
        }

        running = true;
        activeInstance = this;
        if (isAgentMode) {
            agentActive = true;
            if (currentStateLabel.equals("Listening") || currentStateLabel.equals("Connecting")) {
                currentStateLabel = "CHECKING SCREEN";
            }
        } else {
            currentStateLabel = "Connecting";
            currentCaption = "Connecting to Gemini Live voice…";
        }

        if (Settings.canDrawOverlays(this) && rootIsland == null) {
            mountNotchOverlay();
        } else if (rootIsland != null) {
            refreshOverlayUi();
        }
        syncOverlayVisibility();

        return START_NOT_STICKY;
    }

    private void mountNotchOverlay() {
        try {
            windows = getSystemService(WindowManager.class);
            rootIsland = new LinearLayout(this);
            rootIsland.setOrientation(LinearLayout.VERTICAL);
            rootIsland.setGravity(Gravity.CENTER_HORIZONTAL);

            // Compact top pill matching the MOSHI Notch Island design
            LinearLayout pill = new LinearLayout(this);
            pill.setOrientation(LinearLayout.HORIZONTAL);
            pill.setGravity(Gravity.CENTER_VERTICAL);
            pill.setPadding(dp(12), dp(7), dp(8), dp(7));
            pill.setBackground(roundedBox(0xF205080D, 0x732DD4BF, dp(1), dp(999)));
            pill.setElevation(dp(8));

            stateDot = new View(this);
            LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(8), dp(8));
            dotLp.setMarginEnd(dp(8));
            stateDot.setBackground(roundedBox(0xFF22D3EE, 0x00000000, 0, dp(999)));
            pill.addView(stateDot, dotLp);

            pillLabelView = new TextView(this);
            pillLabelView.setText("AVEYLO · " + currentStateLabel);
            pillLabelView.setTextColor(0xFFE6F4F5);
            pillLabelView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            pillLabelView.setTypeface(UI_FONT);
            pillLabelView.setSingleLine(true);
            pillLabelView.setEllipsize(TextUtils.TruncateAt.END);
            pillLabelView.setPadding(0, 0, dp(10), 0);
            pillLabelView.setOnClickListener(v -> toggleExpanded());
            pill.addView(pillLabelView);

            stopPillBtn = createChipButton("Stop", 0x33EF4444, 0xFFFCA5A5, 0x66EF4444);
            stopPillBtn.setOnClickListener(v -> {
                if (agentActive && agentCallback != null) {
                    agentCallback.onAgentStop();
                } else {
                    endSession();
                }
            });
            pill.addView(stopPillBtn);

            pill.setOnClickListener(v -> toggleExpanded());
            rootIsland.addView(pill, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ));

            // Expandable glassmorphic quick-control panel below the pill
            expandedPanel = new LinearLayout(this);
            expandedPanel.setOrientation(LinearLayout.VERTICAL);
            expandedPanel.setPadding(dp(12), dp(10), dp(12), dp(12));
            expandedPanel.setBackground(roundedBox(0xF5070D14, 0x592DD4BF, dp(1), dp(20)));
            expandedPanel.setElevation(dp(10));
            expandedPanel.setVisibility(View.GONE);

            captionView = new TextView(this);
            captionView.setText(currentCaption);
            captionView.setTextColor(0xFFCBD5E1);
            captionView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            captionView.setTypeface(UI_FONT_REGULAR);
            captionView.setMaxLines(2);
            captionView.setEllipsize(TextUtils.TruncateAt.END);
            captionView.setPadding(dp(2), 0, dp(2), dp(8));
            expandedPanel.addView(captionView);

            // Inline confirmation strip for sensitive autonomous taps (Send/Pay/Delete/etc.)
            agentConfirmRow = new LinearLayout(this);
            agentConfirmRow.setOrientation(LinearLayout.VERTICAL);
            agentConfirmRow.setPadding(dp(8), dp(8), dp(8), dp(8));
            agentConfirmRow.setBackground(roundedBox(0x26F59E0B, 0x66F59E0B, dp(1), dp(14)));
            agentConfirmRow.setVisibility(View.GONE);

            agentConfirmText = new TextView(this);
            agentConfirmText.setTextColor(0xFFFDE68A);
            agentConfirmText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            agentConfirmText.setTypeface(UI_FONT);
            agentConfirmText.setPadding(0, 0, 0, dp(6));
            agentConfirmRow.addView(agentConfirmText);

            LinearLayout confirmButtons = new LinearLayout(this);
            confirmButtons.setOrientation(LinearLayout.HORIZONTAL);
            TextView approveBtn = createChipButton("Approve", 0x332DD4BF, 0xFFCCFBF1, 0x802DD4BF);
            approveBtn.setOnClickListener(v -> {
                if (agentCallback != null) agentCallback.onAgentApprove();
            });
            addRowButton(confirmButtons, approveBtn, dp(6));
            TextView cancelBtn = createChipButton("Cancel", 0x26FFFFFF, 0xFFE2E8F0, 0x44FFFFFF);
            cancelBtn.setOnClickListener(v -> {
                if (agentCallback != null) agentCallback.onAgentCancel();
            });
            addRowButton(confirmButtons, cancelBtn, 0);
            agentConfirmRow.addView(confirmButtons);

            LinearLayout.LayoutParams confirmLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            confirmLp.bottomMargin = dp(8);
            expandedPanel.addView(agentConfirmRow, confirmLp);

            LinearLayout actionsRow = new LinearLayout(this);
            actionsRow.setOrientation(LinearLayout.HORIZONTAL);
            actionsRow.setGravity(Gravity.CENTER);

            TextView openBtn = createChipButton("Open", 0x262DD4BF, 0xFF99F6E4, 0x662DD4BF);
            openBtn.setOnClickListener(v -> {
                toggleExpanded();
                startActivity(
                    new Intent(this, MainActivity.class)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP)
                );
            });
            addRowButton(actionsRow, openBtn, dp(6));

            TextView homeBtn = createChipButton("Home", 0x1FFFFFFF, 0xFFE2E8F0, 0x33FFFFFF);
            homeBtn.setOnClickListener(v -> runQuickGlobalAction("GO_HOME"));
            addRowButton(actionsRow, homeBtn, dp(6));

            TextView backBtn = createChipButton("Back", 0x1FFFFFFF, 0xFFE2E8F0, 0x33FFFFFF);
            backBtn.setOnClickListener(v -> runQuickGlobalAction("GO_BACK"));
            addRowButton(actionsRow, backBtn, dp(6));

            TextView shotBtn = createChipButton("Shot", 0x1FFFFFFF, 0xFFE2E8F0, 0x33FFFFFF);
            shotBtn.setOnClickListener(v -> runQuickGlobalAction("TAKE_SCREENSHOT"));
            addRowButton(actionsRow, shotBtn, 0);

            expandedPanel.addView(actionsRow);

            LinearLayout.LayoutParams panelLp = new LinearLayout.LayoutParams(
                dp(286),
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            panelLp.topMargin = dp(6);
            rootIsland.addView(expandedPanel, panelLp);

            WindowManager.LayoutParams layout = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
                PixelFormat.TRANSLUCENT
            );
            layout.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
            layout.y = statusBarClearancePx();
            if (windows != null) {
                windows.addView(rootIsland, layout);
                overlayVisible = true;
            }
            refreshOverlayUi();
        } catch (RuntimeException ignored) {
            rootIsland = null;
            expandedPanel = null;
            overlayVisible = false;
        }
    }

    private void renderTapCursor(float xPercent, float yPercent) {
        if (windows == null || !Settings.canDrawOverlays(this)) {
            return;
        }
        removeTapCursor();
        try {
            int sizePx = dp(52);
            int dmWidth = getResources().getDisplayMetrics().widthPixels;
            int dmHeight = getResources().getDisplayMetrics().heightPixels;
            int xPx = Math.round(Math.max(0.02f, Math.min(0.98f, xPercent)) * dmWidth) - (sizePx / 2);
            int yPx = Math.round(Math.max(0.02f, Math.min(0.98f, yPercent)) * dmHeight) - (sizePx / 2);

            View ring = new View(this);
            ring.setBackground(roundedBox(0x332DD4BF, 0xE622D3EE, dp(2), dp(999)));
            ring.setScaleX(0.45f);
            ring.setScaleY(0.45f);
            ring.setAlpha(0.95f);

            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                sizePx,
                sizePx,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                    | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
                    | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT
            );
            lp.gravity = Gravity.TOP | Gravity.START;
            lp.x = xPx;
            lp.y = yPx;

            windows.addView(ring, lp);
            tapCursorView = ring;
            ring.animate()
                .scaleX(1.35f)
                .scaleY(1.35f)
                .alpha(0f)
                .setDuration(680L)
                .start();
            MAIN_HANDLER.removeCallbacks(hideTapRunnable);
            MAIN_HANDLER.postDelayed(hideTapRunnable, 720L);
        } catch (RuntimeException ignored) {
            tapCursorView = null;
        }
    }

    private void removeTapCursor() {
        MAIN_HANDLER.removeCallbacks(hideTapRunnable);
        if (tapCursorView != null && windows != null) {
            try {
                windows.removeView(tapCursorView);
            } catch (RuntimeException ignored) {
            }
        }
        tapCursorView = null;
    }

    private void runQuickGlobalAction(String action) {
        if (!MoshiAccessibilityService.isEnabled(this)) {
            updateStatus("Setup", "Enable Aveylo Device Control in Accessibility Settings.");
            Intent settingsIntent = new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                startActivity(settingsIntent);
            } catch (RuntimeException ignored) {
            }
            return;
        }
        boolean ok = MoshiAccessibilityService.performAction(action);
        if (ok) {
            updateStatus("Done", "Ran " + action.replace('_', ' ').toLowerCase() + ".");
        } else {
            updateStatus("Retry", "Could not run " + action.replace('_', ' ').toLowerCase() + ".");
        }
    }

    private void toggleExpanded() {
        expanded = !expanded;
        if (expandedPanel != null) {
            expandedPanel.setVisibility(expanded ? View.VISIBLE : View.GONE);
        }
    }

    private void syncOverlayVisibility() {
        if (rootIsland == null) return;
        // Never overlap MainActivity UI when Aveylo is open in the foreground.
        boolean shouldShow = !appInForeground || agentConfirmVisible;
        rootIsland.setVisibility(shouldShow ? View.VISIBLE : View.GONE);
        overlayVisible = shouldShow;
    }

    private void refreshOverlayUi() {
        syncOverlayVisibility();
        if (pillLabelView != null) {
            pillLabelView.setText("AVEYLO · " + currentStateLabel);
        }
        if (captionView != null) {
            captionView.setText(currentCaption);
        }
        if (agentConfirmRow != null) {
            agentConfirmRow.setVisibility(agentConfirmVisible ? View.VISIBLE : View.GONE);
        }
        if (agentConfirmText != null && agentConfirmVisible) {
            agentConfirmText.setText(agentConfirmTitle);
        }
        if (stopPillBtn != null) {
            stopPillBtn.setText(agentActive ? "Halt" : "Stop");
        }
        if (stateDot != null) {
            int color = 0xFF2DD4BF;
            String lower = currentStateLabel.toLowerCase();
            if (agentConfirmVisible || lower.contains("confirm")) {
                color = 0xFFF59E0B;
            } else if (lower.contains("listen") || lower.contains("check")) {
                color = 0xFF22D3EE;
            } else if (lower.contains("think") || lower.contains("tap") || lower.contains("typ") || lower.contains("open")) {
                color = 0xFF38BDF8;
            } else if (lower.contains("speak") || lower.contains("done")) {
                color = 0xFF5EEAD4;
            } else if (lower.contains("error") || lower.contains("offline")) {
                color = 0xFFF59E0B;
            }
            stateDot.setBackground(roundedBox(color, 0x00000000, 0, dp(999)));
        }
    }

    private TextView createChipButton(String label, int bgColor, int textColor, int borderColor) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(textColor);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        btn.setTypeface(UI_FONT);
        btn.setSingleLine(true);
        btn.setGravity(Gravity.CENTER);
        btn.setPadding(dp(11), dp(6), dp(11), dp(6));
        btn.setBackground(roundedBox(bgColor, borderColor, dp(1), dp(999)));
        return btn;
    }

    private void addRowButton(LinearLayout row, TextView button, int endMarginPx) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
            0,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            1f
        );
        lp.setMarginEnd(endMarginPx);
        row.addView(button, lp);
    }

    private GradientDrawable roundedBox(int fillColor, int strokeColor, int strokeWidthPx, int radiusPx) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fillColor);
        d.setCornerRadius(radiusPx);
        if (strokeWidthPx > 0) {
            d.setStroke(strokeWidthPx, strokeColor);
        }
        return d;
    }

    private void endSession() {
        running = false;
        agentActive = false;
        agentConfirmVisible = false;
        if (agentCallback != null) {
            agentCallback.onAgentStop();
        }
        removeTapCursor();
        sendBroadcast(new Intent(STOP).setPackage(getPackageName()));
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        endSession();
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        );
    }

    private int statusBarClearancePx() {
        int resId = getResources().getIdentifier("status_bar_height", "dimen", "android");
        int barHeight = resId > 0 ? getResources().getDimensionPixelSize(resId) : dp(36);
        // Clears OriginOS 6 Atomic Island / top-center camera punch-hole cutout
        return barHeight + dp(10);
    }

    @Override
    public void onDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        removeTapCursor();
        if (rootIsland != null && windows != null) {
            try {
                windows.removeView(rootIsland);
            } catch (RuntimeException ignored) {
            }
        }
        rootIsland = null;
        expandedPanel = null;
        agentConfirmRow = null;
        agentConfirmText = null;
        stopPillBtn = null;
        stateDot = null;
        pillLabelView = null;
        captionView = null;
        overlayVisible = false;
        agentActive = false;
        agentConfirmVisible = false;
        running = false;
        super.onDestroy();
    }
}
