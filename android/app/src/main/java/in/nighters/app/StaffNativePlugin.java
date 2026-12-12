package in.nighters.app;

import android.Manifest;
import android.app.NotificationManager;
import android.app.NotificationChannel;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.messaging.FirebaseMessaging;
import java.util.HashSet;
import java.util.Set;

@CapacitorPlugin(
    name = "StaffNative",
    permissions = @Permission(
        alias = "location",
        strings = { Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION }
    )
)
public class StaffNativePlugin extends Plugin {
    private static SharedPreferences preferences(Context context) throws Exception {
        MasterKey key = new MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build();
        return EncryptedSharedPreferences.create(
            context,
            "nighters_staff_session",
            key,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        );
    }

    @PluginMethod
    public void getPermissionStatus(PluginCall call) {
        Context context = getContext();
        NotificationManager notifications = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        ensureAlertChannel(notifications);
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        JSObject result = new JSObject();
        NotificationChannel alertChannel = Build.VERSION.SDK_INT >= 26
            ? notifications.getNotificationChannel("staff_order_alerts")
            : null;
        result.put("notificationsEnabled",
            NotificationManagerCompat.from(context).areNotificationsEnabled() &&
                (alertChannel == null || alertChannel.getImportance() >= NotificationManager.IMPORTANCE_HIGH));
        result.put("fullScreenIntentAllowed", Build.VERSION.SDK_INT < 34 || notifications.canUseFullScreenIntent());
        result.put("overlayAllowed", Settings.canDrawOverlays(context));
        result.put("batteryOptimizationDisabled", power.isIgnoringBatteryOptimizations(context.getPackageName()));
        result.put("locationWhenInUse", hasRuntimePermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
            hasRuntimePermission(Manifest.permission.ACCESS_COARSE_LOCATION));
        result.put("locationAlways", Build.VERSION.SDK_INT < 29 ||
            hasRuntimePermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION));
        call.resolve(result);
    }

    @PluginMethod
    public void openSetting(PluginCall call) {
        String setting = call.getString("setting", "");
        Intent intent;
        switch (setting) {
            case "notifications":
                intent = new Intent(Build.VERSION.SDK_INT >= 26
                    ? Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS
                    : Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                    .putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
                if (Build.VERSION.SDK_INT >= 26) intent.putExtra(Settings.EXTRA_CHANNEL_ID, "staff_order_alerts");
                break;
            case "fullScreen":
                intent = Build.VERSION.SDK_INT >= 34
                    ? new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                        Uri.parse("package:" + getContext().getPackageName()))
                    : appSettingsIntent();
                break;
            case "overlay":
                intent = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName()));
                break;
            case "battery":
                intent = Build.VERSION.SDK_INT >= 23
                    ? new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                        Uri.parse("package:" + getContext().getPackageName()))
                    : appSettingsIntent();
                break;
            case "location":
                intent = appSettingsIntent();
                break;
            default:
                call.reject("Unknown Android setting.");
                return;
        }
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (Exception exception) {
            call.reject("Android could not open this setting.", exception);
        }
    }

    @PluginMethod
    public void requestLocationPermission(PluginCall call) {
        if (hasRuntimePermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
            hasRuntimePermission(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            call.resolve();
            return;
        }
        requestPermissionForAlias("location", call, "locationPermissionResult");
    }

    @PermissionCallback
    private void locationPermissionResult(PluginCall call) {
        if (hasRuntimePermission(Manifest.permission.ACCESS_FINE_LOCATION) ||
            hasRuntimePermission(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            call.resolve();
        } else {
            call.reject("Allow device location to continue rider setup.");
        }
    }

    @PluginMethod
    public void getFcmToken(PluginCall call) {
        try {
            FirebaseMessaging.getInstance().getToken()
                .addOnSuccessListener(token -> {
                    JSObject result = new JSObject();
                    result.put("token", token);
                    call.resolve(result);
                })
                .addOnFailureListener(error -> call.reject("Firebase Messaging is not configured.", error));
        } catch (RuntimeException error) {
            call.reject("Firebase Messaging is not configured.", error);
        }
    }

    @PluginMethod
    public void startRiderLocation(PluginCall call) {
        if (!"rider".equals(call.getString("role"))) {
            call.reject("Background location is only available to rider accounts.");
            return;
        }
        String sessionToken = call.getString("sessionToken", "");
        if (sessionToken.isEmpty()) {
            call.reject("A scoped rider tracking session is required.");
            return;
        }
        if (!hasRuntimePermission(Manifest.permission.ACCESS_FINE_LOCATION) &&
            !hasRuntimePermission(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            call.reject("Allow device location before starting a rider shift.");
            return;
        }
        if (Build.VERSION.SDK_INT >= 29 && !hasRuntimePermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) {
            call.reject("Set rider location permission to Allow all the time in Android settings.");
            return;
        }
        try {
            preferences(getContext()).edit()
                .putString("presence_token", sessionToken)
                .putString("role", "rider")
                .apply();
            Intent service = new Intent(getContext(), RiderLocationService.class)
                .putExtra("latitude", call.getDouble("latitude", 0.0))
                .putExtra("longitude", call.getDouble("longitude", 0.0));
            if (Build.VERSION.SDK_INT >= 26) getContext().startForegroundService(service);
            else getContext().startService(service);
            call.resolve();
        } catch (Exception exception) {
            call.reject("Could not start background rider location.", exception);
        }
    }

    @PluginMethod
    public void updateRiderSession(PluginCall call) {
        String token = call.getString("sessionToken", "");
        if (!"rider".equals(call.getString("role")) || token.isEmpty()) {
            call.reject("A scoped rider tracking session is required.");
            return;
        }
        try {
            preferences(getContext()).edit().putString("presence_token", token).apply();
            call.resolve();
        } catch (Exception exception) {
            call.reject("Could not update the encrypted rider session.", exception);
        }
    }

    @PluginMethod
    public void setActiveDelivery(PluginCall call) {
        if (!"rider".equals(call.getString("role"))) {
            call.reject("Delivery tracking is only available to rider accounts.");
            return;
        }
        String orderId = call.getString("orderId", "");
        if (!orderId.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")) {
            call.reject("A valid active order is required.");
            return;
        }
        try {
            SharedPreferences preferences = preferences(getContext());
            Set<String> orderIds = new HashSet<>(preferences.getStringSet("active_order_ids", new HashSet<>()));
            if (call.getBoolean("active", false)) {
                if (!orderIds.contains(orderId) && orderIds.size() >= 2) {
                    call.reject("At most two active deliveries can be tracked.");
                    return;
                }
                orderIds.add(orderId);
            } else {
                orderIds.remove(orderId);
            }
            preferences.edit().putStringSet("active_order_ids", orderIds).apply();
            call.resolve();
        } catch (Exception exception) {
            call.reject("Could not update active delivery tracking.", exception);
        }
    }

    @PluginMethod
    public void stopRiderLocation(PluginCall call) {
        getContext().stopService(new Intent(getContext(), RiderLocationService.class));
        try {
            preferences(getContext()).edit()
                .remove("presence_token")
                .remove("role")
                .remove("active_order_ids")
                .apply();
        } catch (Exception exception) {
            call.reject("Could not clear the encrypted rider session.", exception);
            return;
        }
        call.resolve();
    }

    @PluginMethod
    public void stopAlert(PluginCall call) {
        getContext().stopService(new Intent(getContext(), OfferAlertService.class));
        call.resolve();
    }

    @PluginMethod
    public void getPendingOfferAction(PluginCall call) {
        try {
            SharedPreferences preferences = preferences(getContext());
            String url = preferences.getString("pending_offer_action", null);
            preferences.edit().remove("pending_offer_action").apply();
            JSObject result = new JSObject();
            result.put("url", url);
            call.resolve(result);
        } catch (Exception exception) {
            call.reject("Could not read the pending rider action.", exception);
        }
    }

    static SharedPreferences encryptedPreferences(Context context) throws Exception {
        return preferences(context);
    }

    private boolean hasRuntimePermission(String permission) {
        return ContextCompat.checkSelfPermission(getContext(), permission) ==
            android.content.pm.PackageManager.PERMISSION_GRANTED;
    }

    private void ensureAlertChannel(NotificationManager manager) {
        if (Build.VERSION.SDK_INT < 26 || manager.getNotificationChannel("staff_order_alerts") != null) return;
        NotificationChannel channel = new NotificationChannel(
            "staff_order_alerts",
            "Kitchen and rider alerts",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Time-sensitive staff order and delivery offer alerts.");
        channel.setSound(null, null);
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);
    }

    private Intent appSettingsIntent() {
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:" + getContext().getPackageName()));
    }
}
