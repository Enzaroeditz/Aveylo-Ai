package com.moshi.app.actions;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.telephony.PhoneNumberUtils;
import android.telephony.TelephonyManager;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Reused & hardened from NEW MYRAA RC5 (com.myraa.mobile.MobileActions).
 * Enforces an explicit action allowlist, input validation, runtime permissions,
 * and mandatory confirmation gating for sensitive operations (messages, calls,
 * deletions, purchases). Never runs shell commands or arbitrary URLs.
 */
public final class MobileActions {
    public static final int CONTACTS_REQUEST = 88;
    public static final Set<String> SUPPORTED_ACTIONS = Collections.unmodifiableSet(
        new HashSet<>(Arrays.asList(
            "open_app",
            "search_youtube",
            "search_web",
            "whatsapp_message",
            "call_phone_dial",
            "sms_draft"
        ))
    );
    public static final Set<String> SENSITIVE_ACTIONS = Collections.unmodifiableSet(
        new HashSet<>(Arrays.asList(
            "whatsapp_message",
            "call_phone_dial",
            "sms_draft",
            "delete_memory",
            "purchase_intent"
        ))
    );

    public interface Result {
        void complete(String id, JSONObject result);
    }

    public interface Launcher {
        boolean installed(String pkg);
        Intent app(String label);
        boolean open(Intent intent);
    }

    public interface Contacts {
        boolean needsPermission();
        List<Recipient> find(String name);
    }

    public interface ConfirmationGate {
        void requestConfirmation(String id, String title, String summary, Runnable onApproved, Runnable onCancelled);
    }

    public static final class Recipient {
        public final String name;
        public final String phone;

        public Recipient(String name, String phone) {
            this.name = name;
            this.phone = phone;
        }
    }

    private final Activity activity;
    private final Result result;
    private final Launcher launcher;
    private final Contacts contacts;
    private final ConfirmationGate confirmationGate;

    private Runnable pendingPermissionRetry;
    private String pendingPermissionId;
    private AlertDialog chooser;
    private String chooserId;
    private final Map<String, JSONObject> completed = new LinkedHashMap<>();

    public MobileActions(Activity activity, Result result) {
        this(
            activity,
            result,
            new Launcher() {
                @Override
                public boolean installed(String pkg) {
                    try {
                        activity.getPackageManager().getPackageInfo(pkg, 0);
                        return true;
                    } catch (Exception e) {
                        return false;
                    }
                }

                @Override
                public Intent app(String label) {
                    PackageManager pm = activity.getPackageManager();
                    Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
                    String wanted = normalize(label);
                    Intent partialMatch = null;
                    for (ResolveInfo info : pm.queryIntentActivities(main, 0)) {
                        if (!info.activityInfo.exported) continue;
                        String candidate = normalize(info.loadLabel(pm).toString());
                        if (candidate.equals(wanted)) {
                            return new Intent(Intent.ACTION_MAIN)
                                .addCategory(Intent.CATEGORY_LAUNCHER)
                                .setClassName(info.activityInfo.packageName, info.activityInfo.name);
                        }
                        if (partialMatch == null && wanted.length() >= 3 && candidate.contains(wanted)) {
                            partialMatch = new Intent(Intent.ACTION_MAIN)
                                .addCategory(Intent.CATEGORY_LAUNCHER)
                                .setClassName(info.activityInfo.packageName, info.activityInfo.name);
                        }
                    }
                    return partialMatch;
                }

                @Override
                public boolean open(Intent intent) {
                    try {
                        activity.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                        return true;
                    } catch (ActivityNotFoundException | SecurityException e) {
                        return false;
                    }
                }
            },
            new Contacts() {
                @Override
                public boolean needsPermission() {
                    return true;
                }

                @Override
                public List<Recipient> find(String name) {
                    List<Recipient> found = new ArrayList<>();
                    Set<String> seen = new HashSet<>();
                    String escaped = name
                        .replace("\\", "\\\\")
                        .replace("%", "\\%")
                        .replace("_", "\\_");
                    try (Cursor c = activity.getContentResolver().query(
                        Phone.CONTENT_URI,
                        new String[]{Phone.DISPLAY_NAME, Phone.NUMBER, Phone.NORMALIZED_NUMBER},
                        Phone.DISPLAY_NAME + " LIKE ? ESCAPE '\\'",
                        new String[]{"%" + escaped + "%"},
                        Phone.DISPLAY_NAME + " ASC"
                    )) {
                        if (c != null) {
                            while (c.moveToNext() && found.size() < 20) {
                                String raw = c.getString(2);
                                if (raw == null || raw.isEmpty()) raw = c.getString(1);
                                String phone = international(raw, activity);
                                if (phone != null && seen.add(phone)) {
                                    found.add(new Recipient(c.getString(0), phone));
                                }
                            }
                        }
                    }
                    List<Recipient> exact = new ArrayList<>();
                    for (Recipient r : found) {
                        if (normalize(r.name).equals(normalize(name))) exact.add(r);
                    }
                    return exact.isEmpty() ? found : exact;
                }
            },
            (id, title, summary, onApproved, onCancelled) -> {
                if (activity.isFinishing() || activity.isDestroyed()) {
                    onCancelled.run();
                    return;
                }
                new AlertDialog.Builder(activity)
                    .setTitle(title)
                    .setMessage(summary)
                    .setPositiveButton("Confirm", (d, w) -> onApproved.run())
                    .setNegativeButton("Cancel", (d, w) -> onCancelled.run())
                    .setOnCancelListener(d -> onCancelled.run())
                    .show();
            }
        );
    }

    public MobileActions(
        Activity activity,
        Result result,
        Launcher launcher,
        Contacts contacts,
        ConfirmationGate confirmationGate
    ) {
        this.activity = activity;
        this.result = result;
        this.launcher = launcher;
        this.contacts = contacts;
        this.confirmationGate = confirmationGate;
    }

    public static String normalize(String input) {
        return input == null ? "" : input.trim().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
    }

    public static boolean requiresConfirmation(String action) {
        return action != null && SENSITIVE_ACTIONS.contains(action);
    }

    public static boolean isActionSupported(String action) {
        return action != null && SUPPORTED_ACTIONS.contains(action);
    }

    public static String normalizeInternationalDigits(String raw, String defaultRegion) {
        if (raw == null) return null;
        String clean = raw.replaceAll("[ ()-]", "");
        if (clean.startsWith("00")) clean = "+" + clean.substring(2);
        if (clean.matches("\\+[1-9][0-9]{7,14}")) return clean.substring(1);
        String region = (defaultRegion == null || defaultRegion.length() != 2)
            ? "IN"
            : defaultRegion.toUpperCase(Locale.ROOT);
        String e164 = PhoneNumberUtils.formatNumberToE164(raw, region);
        return e164 == null ? null : e164.substring(1);
    }

    private static String international(String raw, Activity activity) {
        String country = "";
        try {
            TelephonyManager tm = activity.getSystemService(TelephonyManager.class);
            if (tm != null) country = tm.getNetworkCountryIso();
        } catch (Exception ignored) {
        }
        if (country == null || country.length() != 2) {
            String language = activity.getSharedPreferences("moshi.prefs.v1", 0)
                .getString("language", "hi-IN");
            country = language.endsWith("IN") ? "IN" : "US";
        }
        return normalizeInternationalDigits(raw, country);
    }

    public static Intent searchIntent(String target, String query) {
        if (query == null || query.trim().isEmpty() || query.length() > 1000) {
            throw new IllegalArgumentException("Say what you want to search for.");
        }
        Uri uri = "youtube".equals(target)
            ? Uri.parse("https://www.youtube.com/results")
                .buildUpon()
                .appendQueryParameter("search_query", query.trim())
                .build()
            : Uri.parse("https://www.google.com/search")
                .buildUpon()
                .appendQueryParameter("q", query.trim())
                .build();
        return new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE);
    }

    public static Intent whatsappDraftIntent(String phone, String message, String pkg) {
        if (phone == null || !phone.matches("[1-9][0-9]{7,14}")
            || message == null || message.trim().isEmpty() || message.length() > 4000) {
            throw new IllegalArgumentException("A valid recipient and message are required.");
        }
        return new Intent(
            Intent.ACTION_VIEW,
            Uri.parse("https://wa.me/" + phone)
                .buildUpon()
                .appendQueryParameter("text", message)
                .build()
        ).setPackage(pkg);
    }

    public static Intent dialIntent(String phoneDigits) {
        if (phoneDigits == null || !phoneDigits.matches("[1-9][0-9]{6,14}")) {
            throw new IllegalArgumentException("Valid phone number required.");
        }
        return new Intent(Intent.ACTION_DIAL, Uri.parse("tel:+" + phoneDigits));
    }

    public static Intent smsDraftIntent(String phoneDigits, String body) {
        if (phoneDigits == null || !phoneDigits.matches("[1-9][0-9]{6,14}")) {
            throw new IllegalArgumentException("Valid phone number required.");
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse("smsto:+" + phoneDigits));
        if (body != null && !body.trim().isEmpty()) {
            intent.putExtra("sms_body", body.trim().substring(0, Math.min(body.trim().length(), 1000)));
        }
        return intent;
    }

    private JSONObject statusJson(String status, String message) {
        JSONObject value = new JSONObject();
        try {
            value.put("status", status).put("message", message);
        } catch (JSONException ignored) {
        }
        return value;
    }

    private void finish(String id, String status, String message) {
        JSONObject value = statusJson(status, message);
        completed.put(id, value);
        while (completed.size() > 64) {
            completed.remove(completed.keySet().iterator().next());
        }
        result.complete(id, value);
    }

    public void execute(String id, String name, String raw) {
        if (id == null || !id.matches("[A-Za-z0-9-]{1,80}")) return;
        if (completed.containsKey(id)) {
            result.complete(id, completed.get(id));
            return;
        }
        if (!"mobile_action".equals(name)) {
            finish(id, "unsupported", "That mobile tool is not registered.");
            return;
        }

        try {
            JSONObject args = new JSONObject(raw == null ? "{}" : raw);
            String action = args.optString("action");
            if (!isActionSupported(action)) {
                finish(id, "unsupported", "Action '" + action + "' is not supported.");
                return;
            }

            if ("open_app".equals(action)) {
                openApp(id, args.optString("app"));
                return;
            }
            if ("search_youtube".equals(action) || "search_web".equals(action)) {
                boolean youtube = "search_youtube".equals(action);
                Intent intent = searchIntent(youtube ? "youtube" : "web", args.optString("query"));
                String pkg = youtube ? "com.google.android.youtube" : "com.android.chrome";
                if (launcher.installed(pkg)) intent.setPackage(pkg);
                else if (youtube && launcher.installed("com.android.chrome")) intent.setPackage("com.android.chrome");
                boolean opened = launcher.open(intent);
                if (!opened && intent.getPackage() != null) {
                    opened = launcher.open(new Intent(intent).setPackage(null));
                }
                finish(
                    id,
                    opened ? "opened" : "unavailable",
                    opened ? (youtube ? "YouTube" : "Browser") + " search opened." : "No app can open this search."
                );
                return;
            }
            if ("whatsapp_message".equals(action)) {
                handleWhatsAppDraft(id, args.optString("recipient"), args.optString("message"));
                return;
            }
            if ("call_phone_dial".equals(action)) {
                handleDialWithConfirmation(id, args.optString("recipient"));
                return;
            }
            if ("sms_draft".equals(action)) {
                handleSmsDraftWithConfirmation(id, args.optString("recipient"), args.optString("message"));
            }
        } catch (IllegalArgumentException | JSONException err) {
            finish(id, "invalid", err.getMessage() == null ? "Invalid action parameters." : err.getMessage());
        }
    }

    private void openApp(String id, String input) {
        String app = normalize(input);
        if (app.isEmpty() || app.length() > 80) {
            finish(id, "invalid", "Specify which app to open.");
            return;
        }
        Intent intent = null;
        if (Arrays.asList("whatsapp", "wp", "wa").contains(app)) {
            String pkg = whatsappPackage();
            if (pkg == null) {
                finish(id, "not_installed", "WhatsApp is not installed on this device.");
                return;
            }
            intent = activity.getPackageManager().getLaunchIntentForPackage(pkg);
            if (intent == null) {
                intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://wa.me/")).setPackage(pkg);
            }
        } else if (Arrays.asList("youtube", "you tube").contains(app)) {
            intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.youtube.com"))
                .setPackage(
                    launcher.installed("com.google.android.youtube")
                        ? "com.google.android.youtube"
                        : launcher.installed("com.android.chrome") ? "com.android.chrome" : null
                );
        } else if (Arrays.asList("chrome", "google chrome", "browser").contains(app)) {
            intent = new Intent(Intent.ACTION_VIEW, Uri.parse("https://www.google.com"))
                .setPackage(launcher.installed("com.android.chrome") ? "com.android.chrome" : null);
        } else if (Arrays.asList("gmail", "mail", "email").contains(app) && launcher.installed("com.google.android.gm")) {
            intent = activity.getPackageManager().getLaunchIntentForPackage("com.google.android.gm");
        } else if (Arrays.asList("instagram", "insta").contains(app) && launcher.installed("com.instagram.android")) {
            intent = activity.getPackageManager().getLaunchIntentForPackage("com.instagram.android");
        } else if ("spotify".equals(app) && launcher.installed("com.spotify.music")) {
            intent = activity.getPackageManager().getLaunchIntentForPackage("com.spotify.music");
        } else if (Arrays.asList("maps", "google maps").contains(app) && launcher.installed("com.google.android.apps.maps")) {
            intent = activity.getPackageManager().getLaunchIntentForPackage("com.google.android.apps.maps");
        } else if ("settings".equals(app)) {
            intent = new Intent(android.provider.Settings.ACTION_SETTINGS);
        } else if ("camera".equals(app)) {
            intent = new Intent(android.provider.MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA);
        } else if (Arrays.asList("phone", "dialer", "keypad").contains(app)) {
            intent = new Intent(Intent.ACTION_DIAL);
        } else if (Arrays.asList("messages", "sms", "messaging").contains(app)) {
            intent = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_MESSAGING);
        } else if ("calculator".equals(app)) {
            intent = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_CALCULATOR);
        } else if ("calendar".equals(app)) {
            intent = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_CALENDAR);
        } else if (Arrays.asList("gallery", "photos", "albums").contains(app)) {
            intent = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_APP_GALLERY);
        } else if (Arrays.asList("play store", "google play", "playstore").contains(app) && launcher.installed("com.android.vending")) {
            intent = activity.getPackageManager().getLaunchIntentForPackage("com.android.vending");
        } else if ("telegram".equals(app) && launcher.installed("org.telegram.messenger")) {
            intent = activity.getPackageManager().getLaunchIntentForPackage("org.telegram.messenger");
        } else if ("snapchat".equals(app) && launcher.installed("com.snapchat.android")) {
            intent = activity.getPackageManager().getLaunchIntentForPackage("com.snapchat.android");
        } else if ("facebook".equals(app) && launcher.installed("com.facebook.katana")) {
            intent = activity.getPackageManager().getLaunchIntentForPackage("com.facebook.katana");
        } else if (Arrays.asList("twitter", "x").contains(app) && launcher.installed("com.twitter.android")) {
            intent = activity.getPackageManager().getLaunchIntentForPackage("com.twitter.android");
        } else {
            intent = launcher.app(input);
        }

        if (intent == null) {
            finish(id, "not_installed", "No installed app matches '" + input + "'.");
            return;
        }
        boolean opened = launcher.open(intent);
        finish(
            id,
            opened ? "opened" : "unavailable",
            opened ? "Opened " + input + "." : "Android could not open " + input + "."
        );
    }

    private String whatsappPackage() {
        return launcher.installed("com.whatsapp")
            ? "com.whatsapp"
            : launcher.installed("com.whatsapp.w4b") ? "com.whatsapp.w4b" : null;
    }

    private void handleWhatsAppDraft(String id, String recipient, String text) {
        if (whatsappPackage() == null) {
            finish(id, "not_installed", "WhatsApp is not installed on this Android device.");
            return;
        }
        if (recipient.trim().isEmpty() || recipient.length() > 100
            || text.trim().isEmpty() || text.length() > 4000) {
            finish(id, "invalid", "Provide both the recipient and the message text.");
            return;
        }
        resolveRecipientAndRun(id, recipient, person -> confirmationGate.requestConfirmation(
            id,
            "Open WhatsApp draft for " + person.name + "?",
            "Aveylo will open WhatsApp with your draft text. Nothing is sent automatically.",
            () -> {
                String pkg = whatsappPackage();
                if (pkg == null) {
                    finish(id, "not_installed", "WhatsApp is no longer installed on this device.");
                    return;
                }
                boolean opened = launcher.open(whatsappDraftIntent(person.phone, text, pkg));
                finish(
                    id,
                    opened ? "draft_opened" : "unavailable",
                    opened
                        ? "WhatsApp draft opened for " + person.name + ". Review and tap Send in WhatsApp."
                        : "Could not open WhatsApp for " + person.name + "."
                );
            },
            () -> finish(id, "cancelled", "WhatsApp draft cancelled. Nothing was opened.")
        ));
    }

    private void handleDialWithConfirmation(String id, String recipient) {
        if (recipient.trim().isEmpty() || recipient.length() > 100) {
            finish(id, "invalid", "Provide a contact name or phone number to dial.");
            return;
        }
        resolveRecipientAndRun(id, recipient, person -> confirmationGate.requestConfirmation(
            id,
            "Open dialer for " + person.name + "?",
            "Confirm opening Android Phone dialer for " + person.name + ".",
            () -> {
                boolean opened = launcher.open(dialIntent(person.phone));
                finish(
                    id,
                    opened ? "dialer_opened" : "unavailable",
                    opened ? "Phone dialer opened for " + person.name + "." : "No dialer app available."
                );
            },
            () -> finish(id, "cancelled", "Call cancelled.")
        ));
    }

    private void handleSmsDraftWithConfirmation(String id, String recipient, String text) {
        if (recipient.trim().isEmpty() || recipient.length() > 100) {
            finish(id, "invalid", "Provide a contact name or phone number for SMS.");
            return;
        }
        resolveRecipientAndRun(id, recipient, person -> confirmationGate.requestConfirmation(
            id,
            "Open SMS composer for " + person.name + "?",
            "Confirm opening SMS draft for " + person.name + ". Nothing is sent automatically.",
            () -> {
                boolean opened = launcher.open(smsDraftIntent(person.phone, text));
                finish(
                    id,
                    opened ? "draft_opened" : "unavailable",
                    opened ? "SMS composer opened for " + person.name + "." : "No SMS app available."
                );
            },
            () -> finish(id, "cancelled", "SMS draft cancelled.")
        ));
    }

    private interface RecipientHandler {
        void accept(Recipient recipient);
    }

    private void resolveRecipientAndRun(String id, String recipient, RecipientHandler onResolved) {
        if (recipient.trim().matches("\\+?[0-9 ()-]+")) {
            String phone = recipient.replaceAll("[ ()+-]", "");
            if (phone.startsWith("00")) phone = phone.substring(2);
            boolean international = recipient.trim().startsWith("+")
                || recipient.trim().startsWith("00")
                || phone.length() >= 11;
            if (!international || !phone.matches("[1-9][0-9]{7,14}")) {
                finish(id, "invalid", "Include the country code in the phone number (e.g. +91...).");
                return;
            }
            onResolved.accept(new Recipient(recipient, phone));
            return;
        }

        if (contacts.needsPermission()
            && activity.checkSelfPermission(Manifest.permission.READ_CONTACTS) != PackageManager.PERMISSION_GRANTED) {
            if (pendingPermissionRetry != null) {
                finish(id, "busy", "Finish the pending permission prompt first.");
                return;
            }
            pendingPermissionId = id;
            pendingPermissionRetry = () -> resolveRecipientAndRun(id, recipient, onResolved);
            activity.requestPermissions(new String[]{Manifest.permission.READ_CONTACTS}, CONTACTS_REQUEST);
            return;
        }

        List<Recipient> matches = contacts.find(recipient.trim());
        if (matches.isEmpty()) {
            finish(id, "not_found", "No matching contact with a usable phone number was found.");
            return;
        }
        if (matches.size() == 1) {
            onResolved.accept(matches.get(0));
            return;
        }
        if (chooser != null) {
            finish(id, "busy", "Choose a contact from the open selector first.");
            return;
        }
        if (activity.isFinishing() || activity.isDestroyed()) {
            finish(id, "cancelled", "Activity closed before contact selection.");
            return;
        }
        String[] labels = new String[matches.size()];
        for (int i = 0; i < labels.length; i++) {
            labels[i] = matches.get(i).name + " · +" + matches.get(i).phone;
        }
        chooserId = id;
        chooser = new AlertDialog.Builder(activity)
            .setTitle("Which " + recipient + "?")
            .setItems(labels, (d, index) -> {
                chooser = null;
                chooserId = null;
                onResolved.accept(matches.get(index));
            })
            .setNegativeButton("Cancel", (d, w) -> {
                chooser = null;
                chooserId = null;
                finish(id, "cancelled", "Action cancelled.");
            })
            .setOnCancelListener(d -> {
                chooser = null;
                chooserId = null;
                finish(id, "cancelled", "Action cancelled.");
            })
            .show();
    }

    public void onContactsPermissionResult() {
        Runnable retry = pendingPermissionRetry;
        String id = pendingPermissionId;
        pendingPermissionRetry = null;
        pendingPermissionId = null;
        if (retry == null) return;
        if (activity.checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) {
            retry.run();
        } else {
            finish(id, "permission_required", "Contacts permission was denied.");
        }
    }

    public void cancel(String id) {
        if (id == null || !id.matches("[A-Za-z0-9-]{1,80}")) return;
        if (completed.containsKey(id)) return;
        if (id.equals(pendingPermissionId)) {
            pendingPermissionRetry = null;
            pendingPermissionId = null;
        }
        if (id.equals(chooserId) && chooser != null) {
            chooser.dismiss();
            chooser = null;
            chooserId = null;
        }
        finish(id, "cancelled", "Action cancelled.");
    }

    public void close() {
        pendingPermissionRetry = null;
        pendingPermissionId = null;
        if (chooser != null) {
            chooser.dismiss();
            chooser = null;
            chooserId = null;
        }
    }
}
