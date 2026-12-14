package in.nighters.app;

import com.getcapacitor.BridgeActivity;
import android.net.Uri;
import android.view.WindowManager;
import android.webkit.WebView;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(StaffNativePlugin.class);
        super.onCreate(savedInstanceState);
        if (isCookApp() || isNightRiderApp()) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        }
        if (savedInstanceState == null) {
            getWindow().getDecorView().postDelayed(() -> openStaffRoute(getIntent()), 800);
        }
    }

    @Override
    protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openStaffRoute(intent);
    }

    private void openStaffRoute(android.content.Intent intent) {
        if (intent == null || intent.getData() == null || getBridge() == null) return;
        Uri data = intent.getData();
        if (!"nighters".equals(data.getScheme())) return;
        String host = data.getHost();
        String role = data.getQueryParameter("role");
        String route;
        if (isCookApp()) {
            if (!"kitchen-order".equals(host) &&
                !("staff".equals(host) && "kitchen".equals(role))) return;
            route = "/kitchen?cookApp=1";
            String orderId = data.getQueryParameter("orderId");
            if (isUuid(orderId)) route += "&alertOrderId=" + orderId;
        } else if (isNightRiderApp()) {
            if (!"rider-offer".equals(host) &&
                !("staff".equals(host) && "rider".equals(role))) return;
            route = "/rider?nightRider=1";
            String offerId = data.getQueryParameter("offerId");
            if (isUuid(offerId)) route += "&alertOfferId=" + offerId;
        } else if ("customer".equals(host) || "admin".equals(host)) {
            String path = data.getQueryParameter("path");
            if (path == null || !path.startsWith("/") || path.startsWith("//") || path.contains("\\")) return;
            if ("customer".equals(host) &&
                !("/".equals(path) || "/current-order".equals(path) || "/account".equals(path))) return;
            if ("admin".equals(host) && !("/admin".equals(path) || path.startsWith("/admin?"))) return;
            route = path;
        } else if ("rider-offer".equals(host) || "rider".equals(role)) {
            route = "/rider";
            String offerId = data.getQueryParameter("offerId");
            if (isUuid(offerId)) route += "?alertOfferId=" + offerId;
        } else if ("kitchen-order".equals(host) || "kitchen".equals(role)) {
            route = "/kitchen";
            String orderId = data.getQueryParameter("orderId");
            if (isUuid(orderId)) route += "?alertOrderId=" + orderId;
        } else {
            return;
        }
        WebView webView = getBridge().getWebView();
        loadStaffRouteWhenReady(webView, "https://nighters.in" + route, 0);
    }

    private boolean isCookApp() {
        return "in.nighters.cook".equals(getPackageName());
    }

    private boolean isNightRiderApp() {
        return "in.nighters.rider".equals(getPackageName());
    }

    private boolean isUuid(String value) {
        return value != null && value.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    }

    private void loadStaffRouteWhenReady(WebView webView, String url, int attempt) {
        if (webView.getProgress() < 100 && attempt < 30) {
            webView.postDelayed(() -> loadStaffRouteWhenReady(webView, url, attempt + 1), 200);
            return;
        }
        webView.loadUrl(url);
    }
}
