package in.nighters.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.media.RingtoneManager;
import android.media.MediaPlayer;
import android.net.Uri;
import android.content.Context;
import android.media.AudioAttributes;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.IBinder;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

public class OfferAlertService extends Service {
    private static final String CHANNEL_ID = "staff_order_alerts";
    private static final String FALLBACK_CHANNEL_ID = "staff_alert_fallback";
    private static final int SERVICE_NOTIFICATION_ID = 8700;
    private MediaPlayer alertPlayer;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable timeout = this::stopSelf;
    private final Runnable vibrationRepeat = this::repeatVibration;
    private Vibrator vibrator;
    private WindowManager windowManager;
    private View alertBubble;

    private void repeatVibration() {
        if (vibrator == null || !vibrator.hasVibrator()) return;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(700L, VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vibrator.vibrate(700L);
            }
            handler.postDelayed(vibrationRepeat, 5_000L);
        } catch (RuntimeException error) {
            android.util.Log.w("NightersPush", "Android could not vibrate for the staff alert.", error);
        }
    }

    private int alertNotificationId;
    private boolean preserveFallbackNotification;

    static int notificationId(String offerId, String orderId) {
        String key = offerId == null || offerId.isEmpty() ? orderId : offerId;
        return 8701 + Math.abs((key == null ? "nighters" : key).hashCode() % 100_000);
    }

    static void showFallback(Context context, String title, String body, String role, String type,
        String offerId, String orderId, long expiresAt) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = context.getSystemService(NotificationManager.class);
            NotificationChannel channel = new NotificationChannel(
                FALLBACK_CHANNEL_ID,
                "Staff alert fallback",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Fallback notifications when Android restricts persistent staff alerts.");
            channel.setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            );
            channel.enableVibration(true);
            manager.createNotificationChannel(channel);
        }
        boolean riderOffer = "rider".equals(role) && "rider_offer".equals(type) &&
            offerId != null && !offerId.isEmpty();
        boolean kitchenOrder = "kitchen".equals(role) && "kitchen_order".equals(type) &&
            orderId != null && !orderId.isEmpty();
        long remaining = remainingAlertDuration(expiresAt);
        if (expiresAt > 0 && remaining <= 0) return;
        Intent launch = alertLaunchIntent(context, role, type, offerId, orderId);
        PendingIntent open = PendingIntent.getActivity(
            context,
            notificationId(offerId, orderId),
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder notification = new NotificationCompat.Builder(context, FALLBACK_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title == null ? "Nighters staff alert" : title)
            .setContentText(body == null ? "Open the staff panel to respond." : body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setOngoing(true)
            .setFullScreenIntent(open, true)
            .setContentIntent(open);
        if (remaining > 0) notification.setTimeoutAfter(remaining);
        if (riderOffer) {
            notification.addAction(0, "Accept",
                fallbackAction(context, role, type, offerId, orderId, "accept", 1));
            notification.addAction(0, "Decline",
                fallbackAction(context, role, type, offerId, orderId, "decline", 2));
        } else if (kitchenOrder) {
            notification.addAction(0, "Accept",
                fallbackAction(context, role, type, offerId, orderId, "accept", 1));
            notification.addAction(0, "Reject",
                fallbackAction(context, role, type, offerId, orderId, "reject", 2));
        }
        try {
            NotificationManagerCompat.from(context).notify(
                notificationId(offerId, orderId),
                notification.build()
            );
        } catch (SecurityException error) {
            android.util.Log.w("NightersPush", "Android suppressed the fallback alert notification.", error);
        }
    }

    private static PendingIntent fallbackAction(Context context, String role, String type,
        String offerId, String orderId, String decision, int requestCode) {
        Intent intent = new Intent(context, OfferActionReceiver.class)
            .putExtra("role", role)
            .putExtra("type", type)
            .putExtra("offerId", offerId)
            .putExtra("orderId", orderId)
            .putExtra("decision", decision);
        return PendingIntent.getBroadcast(
            context,
            requestCode + notificationId(offerId, orderId),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String title = intent.getStringExtra("title");
        String body = intent.getStringExtra("body");
        String role = intent.getStringExtra("role");
        String type = intent.getStringExtra("type");
        String offerId = intent.getStringExtra("offerId");
        String orderId = intent.getStringExtra("orderId");
        long expiresAt = intent.getLongExtra("expiresAt", 0L);
        long remaining = remainingAlertDuration(expiresAt);
        if (expiresAt > 0 && remaining <= 0) {
            stopSelf();
            return START_NOT_STICKY;
        }
        boolean riderOffer = "rider".equals(role) && "rider_offer".equals(type) &&
            offerId != null && !offerId.isEmpty();
        boolean kitchenOrder = "kitchen".equals(role) && "kitchen_order".equals(type) &&
            orderId != null && !orderId.isEmpty();
        int id = notificationId(offerId, orderId);
        alertNotificationId = id;
        if (!alertsAllowed()) {
            stopSelf();
            return START_NOT_STICKY;
        }
        PendingIntent open = PendingIntent.getActivity(
            this,
            id,
            alertLaunchIntent(this, role, type, offerId, orderId),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title == null ? "Nighters staff alert" : title)
            .setContentText(body == null ? "Open the staff panel to respond." : body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setFullScreenIntent(open, true)
            .setContentIntent(open);
        if (riderOffer) {
            builder.addAction(0, "Accept", actionIntent(role, type, offerId, orderId, "accept", 1));
            builder.addAction(0, "Decline", actionIntent(role, type, offerId, orderId, "decline", 2));
        } else if (kitchenOrder) {
            builder.addAction(0, "Accept", actionIntent(role, type, offerId, orderId, "accept", 1));
            builder.addAction(0, "Reject", actionIntent(role, type, offerId, orderId, "reject", 2));
        }
        Notification alert = builder.build();
        try {
            startForeground(SERVICE_NOTIFICATION_ID, alert);
            NotificationManagerCompat.from(this).notify(id, alert);
            showBubble(title, body, role, type, offerId, orderId);
            startRingtone();
            handler.removeCallbacks(timeout);
            if (remaining > 0) handler.postDelayed(timeout, remaining);
        } catch (RuntimeException error) {
            android.util.Log.w("NightersPush", "Android restricted the persistent alert.", error);
            try {
                NotificationManagerCompat.from(this).notify(id, alert);
                preserveFallbackNotification = true;
            } catch (SecurityException ignored) {
                android.util.Log.w("NightersPush", "Android suppressed the fallback alert notification.");
            }
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private PendingIntent actionIntent(String role, String type, String offerId, String orderId, String action, int requestCode) {
        Intent intent = new Intent(this, OfferActionReceiver.class)
            .putExtra("role", role)
            .putExtra("type", type)
            .putExtra("offerId", offerId)
            .putExtra("orderId", orderId)
            .putExtra("decision", action);
        return PendingIntent.getBroadcast(
            this,
            requestCode + notificationId(offerId, orderId),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    private static Intent alertLaunchIntent(Context context, String role, String type, String offerId, String orderId) {
        Uri.Builder uri = new Uri.Builder().scheme("nighters");
        if ("rider_offer".equals(type)) {
            uri.authority("rider-offer");
            if (offerId != null) uri.appendQueryParameter("offerId", offerId);
        } else if ("kitchen_order".equals(type)) {
            uri.authority("kitchen-order");
            if (orderId != null) uri.appendQueryParameter("orderId", orderId);
        } else {
            uri.authority("staff");
        }
        uri.appendQueryParameter("role", role == null ? "" : role);
        return new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .setData(uri.build())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    private void showBubble(String title, String body, String role, String type, String offerId, String orderId) {
        if (!Settings.canDrawOverlays(this)) return;
        removeBubble();
        if ("in.nighters.cook".equals(getPackageName()) &&
            "kitchen".equals(role) && "kitchen_order".equals(type) &&
            orderId != null && !orderId.isEmpty()) {
            showCookOrderOverlay(title, body, orderId);
            return;
        }
        if ("in.nighters.rider".equals(getPackageName()) &&
            "rider".equals(role) && "rider_offer".equals(type) &&
            offerId != null && !offerId.isEmpty()) {
            showNightRiderOverlay(title, body, offerId, orderId);
            return;
        }
        TextView bubble = new TextView(this);
        String label = "rider".equals(role) ? "RIDER OFFER" : "KITCHEN ORDER";
        bubble.setText("🔥 " + label + "\n" + (title == null ? "Nighters alert" : title) +
            (body == null || body.isEmpty() ? "" : "\n" + body) + "\nTap to respond");
        bubble.setTextColor(Color.WHITE);
        bubble.setTextSize(14);
        bubble.setMaxWidth(dp(300));
        bubble.setMaxLines(4);
        bubble.setPadding(dp(16), dp(12), dp(16), dp(12));
        bubble.setElevation(dp(8));
        GradientDrawable background = new GradientDrawable();
        background.setColor(Color.rgb(28, 23, 36));
        background.setCornerRadius(dp(18));
        background.setStroke(dp(1), Color.rgb(255, 138, 31));
        bubble.setBackground(background);
        bubble.setOnClickListener(view -> startActivity(
            alertLaunchIntent(this, role, type, offerId, orderId)
        ));

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.END;
        params.x = dp(12);
        params.y = dp(96);
        try {
            windowManager = getSystemService(WindowManager.class);
            windowManager.addView(bubble, params);
            alertBubble = bubble;
        } catch (RuntimeException error) {
            android.util.Log.w("NightersPush", "Could not display the always-on-top alert bubble.", error);
        }
    }

    private void showCookOrderOverlay(String title, String body, String orderId) {
        showResponseOverlay(
            title, body, "kitchen", "kitchen_order", null, orderId,
            "Accept", "accept", "Reject", "reject"
        );
    }

    private void showNightRiderOverlay(String title, String body, String offerId, String orderId) {
        showResponseOverlay(
            title, body, "rider", "rider_offer", offerId, orderId,
            "Accept", "accept", "Decline", "decline"
        );
    }

    private void showResponseOverlay(
        String title,
        String body,
        String role,
        String type,
        String offerId,
        String orderId,
        String primaryLabel,
        String primaryDecision,
        String secondaryLabel,
        String secondaryDecision
    ) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp(16), dp(14), dp(16), dp(14));
        card.setElevation(dp(10));
        GradientDrawable background = new GradientDrawable();
        background.setColor(Color.rgb(28, 23, 36));
        background.setCornerRadius(dp(18));
        background.setStroke(dp(1), Color.rgb(255, 138, 31));
        card.setBackground(background);

        TextView heading = new TextView(this);
        heading.setText(title == null
            ? "rider".equals(role) ? "New delivery offer" : "New kitchen order"
            : title);
        heading.setTextColor(Color.rgb(255, 184, 96));
        heading.setTextSize(15);
        heading.setTypeface(null, android.graphics.Typeface.BOLD);
        card.addView(heading);

        TextView details = new TextView(this);
        details.setText(body == null || body.isEmpty() ? "This offer needs a response." : body);
        details.setTextColor(Color.WHITE);
        details.setTextSize(14);
        details.setMaxWidth(dp(310));
        details.setMaxLines(4);
        LinearLayout.LayoutParams detailsParams = new LinearLayout.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT
        );
        detailsParams.topMargin = dp(6);
        card.addView(details, detailsParams);

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        Button primary = overlayButton(primaryLabel, Color.rgb(255, 138, 31));
        Button secondary = overlayButton(secondaryLabel, Color.rgb(112, 45, 50));
        LinearLayout.LayoutParams actionParams = new LinearLayout.LayoutParams(
            0,
            dp(44),
            1
        );
        actionParams.topMargin = dp(12);
        actionParams.rightMargin = dp(6);
        actions.addView(primary, actionParams);
        LinearLayout.LayoutParams rejectParams = new LinearLayout.LayoutParams(
            0,
            dp(44),
            1
        );
        rejectParams.topMargin = dp(12);
        rejectParams.leftMargin = dp(6);
        actions.addView(secondary, rejectParams);
        card.addView(actions);

        primary.setOnClickListener(view ->
            respondToStaffAlert(role, type, offerId, orderId, primaryDecision));
        secondary.setOnClickListener(view ->
            respondToStaffAlert(role, type, offerId, orderId, secondaryDecision));
        card.setOnClickListener(view -> startActivity(
            alertLaunchIntent(this, role, type, offerId, orderId)
        ));

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        params.y = dp(72);
        try {
            windowManager = getSystemService(WindowManager.class);
            windowManager.addView(card, params);
            alertBubble = card;
        } catch (RuntimeException error) {
            android.util.Log.w("NightersPush", "Could not display the Cook order overlay.", error);
        }
    }

    private Button overlayButton(String label, int color) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextColor(Color.WHITE);
        button.setTextSize(13);
        button.setAllCaps(false);
        button.setPadding(dp(8), 0, dp(8), 0);
        GradientDrawable background = new GradientDrawable();
        background.setColor(color);
        background.setCornerRadius(dp(10));
        button.setBackground(background);
        return button;
    }

    private void respondToStaffAlert(String role, String type, String offerId, String orderId, String decision) {
        sendBroadcast(new Intent(this, OfferActionReceiver.class)
            .putExtra("role", role)
            .putExtra("type", type)
            .putExtra("offerId", offerId)
            .putExtra("orderId", orderId)
            .putExtra("decision", decision));
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void removeBubble() {
        if (windowManager == null || alertBubble == null) return;
        try {
            windowManager.removeView(alertBubble);
        } catch (RuntimeException error) {
            android.util.Log.w("NightersPush", "Alert bubble was already removed.", error);
        }
        alertBubble = null;
    }

    private void startRingtone() {
        stopRingtone();
        vibrator = getSystemService(Vibrator.class);
        if (vibrator != null && vibrator.hasVibrator()) repeatVibration();
        try {
            alertPlayer = MediaPlayer.create(
                this,
                R.raw.ring,
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
                0
            );
            if (alertPlayer == null) {
                android.util.Log.e("NightersPush", "Could not load the bundled staff alert ring.");
                return;
            }
            alertPlayer.setLooping(true);
            alertPlayer.start();
        } catch (RuntimeException error) {
            android.util.Log.e("NightersPush", "Could not play the bundled staff alert ring.", error);
        }
    }

    private void stopRingtone() {
        handler.removeCallbacks(vibrationRepeat);
        if (vibrator != null) {
            vibrator.cancel();
            vibrator = null;
        }
        if (alertPlayer != null) {
            if (alertPlayer.isPlaying()) alertPlayer.stop();
            alertPlayer.release();
            alertPlayer = null;
        }
    }

    private static long remainingAlertDuration(long expiresAt) {
        if (expiresAt <= 0) return 0L;
        long remaining = expiresAt - System.currentTimeMillis();
        return Math.max(0L, Math.min(10 * 60_000L, remaining));
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Kitchen and rider alerts",
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("Time-sensitive staff order and delivery offer alerts.");
        channel.setSound(null, null);
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);
    }

    private boolean alertsAllowed() {
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return false;
        if (Build.VERSION.SDK_INT < 26) return true;
        NotificationChannel channel = getSystemService(NotificationManager.class).getNotificationChannel(CHANNEL_ID);
        return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(timeout);
        stopRingtone();
        removeBubble();
        if (!preserveFallbackNotification) NotificationManagerCompat.from(this).cancel(alertNotificationId);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
