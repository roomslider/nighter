package in.nighters.app;

import android.content.Intent;
import android.os.Build;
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

    private long parseExpiry(String value) {
        if (value == null) return 0L;
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException invalidDate) {
            return 0L;
        }
    }
}
