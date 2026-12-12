package in.nighters.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.Set;

public class RiderLocationService extends Service implements LocationListener {
    private static final String CHANNEL_ID = "rider_location";
    private static final int NOTIFICATION_ID = 8800;
    private final ExecutorService updates = Executors.newSingleThreadExecutor();
    private LocationManager locationManager;
    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
        locationManager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (readSessionToken().isEmpty() || !"rider".equals(readRole())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        startForeground(NOTIFICATION_ID, buildNotification());
        double latitude = intent == null ? Double.NaN : intent.getDoubleExtra("latitude", Double.NaN);
        double longitude = intent == null ? Double.NaN : intent.getDoubleExtra("longitude", Double.NaN);
        if (Double.isFinite(latitude) && Double.isFinite(longitude)) postPresence(latitude, longitude);
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            stopSelf();
            return START_NOT_STICKY;
        }
        try {
            locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 20_000L, 0f, this);
            locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 20_000L, 0f, this);
        } catch (SecurityException error) {
            android.util.Log.w("NightersLocation", "Android denied background location updates.", error);
            stopSelf();
            return START_NOT_STICKY;
        }
        return START_STICKY;
    }

    private String readRole() {
        try {
            return StaffNativePlugin.encryptedPreferences(this).getString("role", "");
        } catch (Exception error) {
            return "";
        }
    }

    private String readSessionToken() {
        try {
            return StaffNativePlugin.encryptedPreferences(this).getString("presence_token", "");
        } catch (Exception error) {
            android.util.Log.e("NightersLocation", "Could not read the encrypted rider session.", error);
            return "";
        }
    }

    private Notification buildNotification() {
        Intent open = new Intent(this, MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .setData(android.net.Uri.parse("nighters://staff?role=rider"));
        PendingIntent pending = PendingIntent.getActivity(
            this,
            8800,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("Rider shift active")
            .setContentText("Sharing your location for delivery dispatch.")
            .setOngoing(true)
            .setContentIntent(pending)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .build();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Rider shift location",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Visible status notification while rider location sharing is active.");
        getSystemService(NotificationManager.class).createNotificationChannel(channel);
    }

    private void postPresence(double latitude, double longitude) {
        updates.execute(() -> {
            HttpURLConnection connection = null;
            try {
                String token = readSessionToken();
                if (token.isEmpty()) return;
                connection = (HttpURLConnection) new URL("https://nighters.in/api/rider/native-presence").openConnection();
                connection.setRequestMethod("POST");
                connection.setConnectTimeout(10_000);
                connection.setReadTimeout(10_000);
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setRequestProperty("Authorization", "Bearer " + token);
                Set<String> activeOrderIds = StaffNativePlugin.encryptedPreferences(this)
                    .getStringSet("active_order_ids", java.util.Collections.emptySet());
                StringBuilder orderIdsJson = new StringBuilder("[");
                boolean first = true;
                for (String orderId : activeOrderIds) {
                    if (!orderId.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")) continue;
                    if (!first) orderIdsJson.append(',');
                    orderIdsJson.append('"').append(orderId).append('"');
                    first = false;
                }
                orderIdsJson.append(']');
                String json = "{\"latitude\":" + latitude + ",\"longitude\":" + longitude +
                    ",\"orderIds\":" + orderIdsJson + "}";
                try (OutputStream output = connection.getOutputStream()) {
                    output.write(json.getBytes(StandardCharsets.UTF_8));
                }
                int statusCode = connection.getResponseCode();
                if (statusCode == HttpURLConnection.HTTP_UNAUTHORIZED) {
                    android.util.Log.w("NightersLocation", "The rider tracking session expired; reopen the app to resume location updates.");
                    stopSelf();
                } else if (statusCode >= 400) {
                    android.util.Log.w("NightersLocation", "Presence update was rejected by the server.");
                }
            } catch (Exception error) {
                android.util.Log.w("NightersLocation", "Could not post rider location.", error);
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    @Override
    public void onLocationChanged(Location location) {
        postPresence(location.getLatitude(), location.getLongitude());
    }

    @Override
    public void onProviderDisabled(String provider) {}

    @Override
    public void onProviderEnabled(String provider) {}

    @Override
    public void onStatusChanged(String provider, int status, Bundle extras) {}

    @Override
    public void onDestroy() {
        if (locationManager != null) locationManager.removeUpdates(this);
        updates.shutdown();
        stopForeground(true);
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
