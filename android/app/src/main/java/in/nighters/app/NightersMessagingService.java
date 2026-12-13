package in.nighters.app;

import android.content.Intent;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.annotation.NonNull;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class NightersMessagingService extends MessagingService {
    @Override
    public void onMessageReceived(@NonNull RemoteMessage message) {
        super.onMessageReceived(message);
        Map<String, String> data = message.getData();
        if (data.isEmpty()) return;
        if ("admin_broadcast".equals(data.get("type"))) {
            showBroadcastNotification(data);
            return;
        }
        if ("customer".equals(data.get("role")) || "admin".equals(data.get("role"))) {
            showAppNotification(data);
            return;
        }

        Intent service = new Intent(this, OfferAlertService.class)
            .putExtra("title", data.getOrDefault("title", "Nighters staff alert"))
            .putExtra("body", data.getOrDefault("body", "Open the staff panel to respond."))
            .putExtra("url", data.getOrDefault("url", ""))
            .putExtra("role", data.getOrDefault("role", ""))
            .putExtra("type", data.getOrDefault("type", ""))
            .putExtra("orderId", data.getOrDefault("orderId", ""))
            .putExtra("offerId", data.getOrDefault("offerId", ""))
            .putExtra("expiresAt", parseExpiry(data.get("expiresAt")));
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(service);
            else startService(service);
        } catch (RuntimeException error) {
            android.util.Log.w("NightersPush", "Android did not allow the full-screen alert service.", error);
            OfferAlertService.showFallback(
                this,
                data.get("title"),
                data.get("body"),
                data.get("role"),
                data.get("type"),
                data.get("offerId"),
                data.get("orderId"),
                parseExpiry(data.get("expiresAt"))
            );
        }
    }

    private void showBroadcastNotification(Map<String, String> data) {
        String role = data.getOrDefault("role", "customer");
        String title = data.getOrDefault("title", "Nighters update");
        String body = data.getOrDefault("body", "Open the app for details.");
        String host;
        String path;
        if ("admin".equals(role)) {
            host = "admin";
            path = "/admin";
        } else if ("rider".equals(role)) {
            host = "staff";
            path = "/rider";
        } else if ("kitchen".equals(role)) {
            host = "staff";
            path = "/kitchen";
        } else {
            host = "customer";
            path = "/";
        }
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null && manager.getNotificationChannel("app_updates") == null) {
                NotificationChannel channel = new NotificationChannel(
                    "app_updates",
                    "Nighters updates",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Important updates for your Nighters account.");
                manager.createNotificationChannel(channel);
            }
        }
        Uri destination = "staff".equals(host)
            ? Uri.parse("nighters://staff?role=" + Uri.encode(role))
            : Uri.parse("nighters://" + host + "?path=" + Uri.encode(path));
        Intent launch = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .setData(destination)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(
            this,
            Math.abs(data.getOrDefault("tag", title).hashCode()),
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder notification = new NotificationCompat.Builder(this, "app_updates")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setAutoCancel(true)
            .setContentIntent(open)
            .setPriority(NotificationCompat.PRIORITY_HIGH);
        try {
            NotificationManagerCompat.from(this).notify(
                7100 + Math.abs(data.getOrDefault("tag", title).hashCode() % 100_000),
                notification.build()
            );
        } catch (SecurityException error) {
            android.util.Log.w("NightersPush", "Android suppressed an admin broadcast notification.", error);
        }
    }

    private void showAppNotification(Map<String, String> data) {
        boolean admin = "admin".equals(data.get("role"));
        String title = data.getOrDefault("title", admin ? "Nighters admin update" : "Nighters order update");
        String body = data.getOrDefault("body", admin ? "Open the admin panel to review." : "Your order has an update.");
        String path = data.getOrDefault("url", admin ? "/admin" : "/current-order");
        if (!path.startsWith("/") || path.startsWith("//") || path.contains("\\") ||
            (admin && !path.startsWith("/admin")) ||
            (!admin && !("/current-order".equals(path) || "/account".equals(path)))) {
            path = admin ? "/admin" : "/current-order";
        }
        String host = admin ? "admin" : "customer";
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null && manager.getNotificationChannel("app_updates") == null) {
                NotificationChannel channel = new NotificationChannel(
                    "app_updates",
                    "Nighters updates",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription("Important updates for your Nighters account.");
                manager.createNotificationChannel(channel);
            }
        }

        Intent launch = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .setData(Uri.parse("nighters://" + host + "?path=" + Uri.encode(path)))
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(
            this,
            Math.abs(path.hashCode()),
            launch,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder notification = new NotificationCompat.Builder(this, "app_updates")
            .setSmallIcon(android.R.drawable.ic_dialog_info)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setAutoCancel(true)
            .setContentIntent(open)
            .setPriority(NotificationCompat.PRIORITY_HIGH);
        try {
            NotificationManagerCompat.from(this).notify(
                7100 + Math.abs((title + body).hashCode() % 100_000),
                notification.build()
            );
        } catch (SecurityException error) {
            android.util.Log.w("NightersPush", "Android suppressed an app update notification.", error);
        }
    }

    private long parseExpiry(String value) {
        if (value == null) return 0L;
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException invalidDate) {
            return 0L;
        }
    }
}
