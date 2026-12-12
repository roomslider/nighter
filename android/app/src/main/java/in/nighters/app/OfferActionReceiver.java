package in.nighters.app;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

public class OfferActionReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String offerId = intent.getStringExtra("offerId");
        String orderId = intent.getStringExtra("orderId");
        String action = intent.getStringExtra("decision");
        String role = intent.getStringExtra("role");
        String type = intent.getStringExtra("type");
        boolean riderResponse = "rider".equals(role) && "rider_offer".equals(type) &&
            offerId != null && !offerId.isEmpty() &&
            ("accept".equals(action) || "decline".equals(action));
        boolean kitchenResponse = "kitchen".equals(role) && "kitchen_order".equals(type) &&
            orderId != null && !orderId.isEmpty() &&
            ("accept".equals(action) || "reject".equals(action));
        if (riderResponse || kitchenResponse) {
            context.stopService(new Intent(context, OfferAlertService.class));
            ((NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE))
                .cancel(OfferAlertService.notificationId(offerId, orderId));

            Uri.Builder pendingAction = new Uri.Builder().scheme("nighters");
            if (riderResponse) {
                pendingAction.authority("rider-offer")
                    .appendQueryParameter("offerId", offerId)
                    .appendQueryParameter("decision", action);
                if ("decline".equals(action)) {
                    pendingAction.appendQueryParameter("rejectionReason", "Already handling deliveries");
                }
            } else {
                pendingAction.authority("kitchen-order")
                    .appendQueryParameter("orderId", orderId)
                    .appendQueryParameter("decision", action);
            }
            try {
                StaffNativePlugin.encryptedPreferences(context).edit()
                    .putString("pending_offer_action", pendingAction.build().toString())
                    .apply();
            } catch (Exception error) {
                android.util.Log.w("NightersPush", "Could not persist the staff order action.", error);
            }
        }

        Uri.Builder uri = new Uri.Builder().scheme("nighters").authority("staff")
            .appendQueryParameter("role", role == null ? "" : role);
        if (riderResponse || ("rider".equals(role) && "rider_offer".equals(type))) {
            uri.authority("rider-offer");
            if (offerId != null) uri.appendQueryParameter("offerId", offerId);
        } else if (kitchenResponse || ("kitchen".equals(role) && "kitchen_order".equals(type))) {
            uri.authority("kitchen-order");
            if (orderId != null) uri.appendQueryParameter("orderId", orderId);
        }

        Intent launch = new Intent(context, MainActivity.class)
            .setAction(Intent.ACTION_VIEW)
            .setData(uri.build())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        context.startActivity(launch);
    }
}
