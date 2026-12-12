# Nighters Android staff app

The Android app is a Capacitor shell that loads the live site at `https://nighters.in/staff-app`. It supports the existing Kitchen and Rider staff roles only; customer and admin screens are not app entry points. Web/PWA behavior remains available separately.

## Firebase and deployment setup

1. In Firebase, create an Android app with package ID `in.nighters.app`, enable Firebase Cloud Messaging, and download its `google-services.json` file to `android/app/google-services.json`. This file is git-ignored; do not commit it.
2. Create a Firebase service account for the deployed Next.js server. Add its complete JSON contents as the server-only Vercel environment variable `FIREBASE_SERVICE_ACCOUNT_JSON`. Never add service-account credentials to the Android app or source control.
3. Configure `NATIVE_RIDER_SESSION_SECRET` as a random server-only secret of at least 32 characters. It signs 12-hour, rider-only location capabilities; the app stores those capabilities encrypted with Android Keystore-backed preferences. Do not reuse the Firebase service-account key.
4. Apply the Supabase migrations, including `20261212204500_android_staff_fcm_tokens.sql`, and deploy the Vercel app. Existing Web Push still needs its VAPID variables; native FCM is additional.
5. In Vercel, make sure these server environment values are configured for the production deployment before testing notifications. No Firebase credentials are required in `.env.example`.

## Build and install

Use Node.js 20+, JDK 21, and Android SDK Platform 35. From the repository root:

```sh
npm ci
npm run android:sync
cd android
./gradlew assembleDebug
```

Install `android/app/build/outputs/apk/debug/app-debug.apk` on a test device. `npm run android:open` opens the Android project in Android Studio. `capacitor.config.json` intentionally points to the production site; a debug APK therefore needs network access to `nighters.in`.

## Device permissions and behavior

- The first staff sign-in shows a role-specific Android setup gate. It checks notification, full-screen intent, overlay, and battery-optimization status again when the app resumes. Kitchen does not request or start location access.
- Riders must allow location access, including “Allow all the time”, and start a shift. A visible Android foreground-service notification accompanies native location updates, which post rider presence and any active delivery locations about every 20 seconds. Ending the shift stops the service. The signed location capability expires after 12 hours; reopening the app while signed in refreshes it.
- Native FCM data messages create an ongoing alert notification; Rider offer notifications include Accept and Decline actions. Declines use the existing predefined “Already handling deliveries” reason. The alert service rings for up to two minutes or until the user opens/responds.
- Android, device manufacturers, notification-channel settings, Do Not Disturb, and Google Play policy control whether notification sounds, foreground services, overlays, or full-screen intents are allowed. The app only opens the relevant system settings; it cannot grant or bypass them. Full-screen intent access may be restricted to calling/alarm use cases, and Android may show a regular notification instead. Overlay access is not required for the fallback notification.
- Background location and battery-exemption requests are subject to platform and Play review policies. A user can revoke permissions, force-stop the app, or restrict background execution at any time.
