# Nighters Android app

The Android app is one Capacitor app for customers, kitchen staff, riders, and admins. It opens the live Nighters home screen; the app requires sign-in before showing the menu or other pages, then routes each account to the area permitted by its Supabase app role. Customers use phone OTP, while staff and admins use their assigned email and password. The launcher icon is generated from the real Nighters logo in `public/Gemini_Generated_Image_ro5v2rro5v2rro5v.jpeg`.

## Notifications and Firebase

1. Register the Android package `in.nighters.app` in Firebase Cloud Messaging and put its `google-services.json` in `android/app/`. The file is ignored by Git.
2. Set the server-only Vercel variable `FIREBASE_SERVICE_ACCOUNT_JSON` to the Firebase service-account JSON. Never put it in Android assets, source control, or chat.
3. Keep `NATIVE_RIDER_SESSION_SECRET` set to a random server-only secret of at least 32 characters.
4. Apply the Supabase migrations, including `20261212192527_app_fcm_tokens.sql`. The app token table supports customer, admin, kitchen, and rider registrations; push requests are sent only to authenticated account tokens.
5. Customer order-status pushes are sent by FCM to the native app and by Web Push to opted-in browsers. Kitchen, rider, and admin operational alerts use FCM/Web Push as configured.

Android prompts users for notification permission. Device settings, Do Not Disturb, and background restrictions can still delay or suppress notifications.

Admins can send an app push from the Admin page to registered customer devices, staff devices, or both. The recipient must have signed into the Android app and allowed notifications; delivery requires the server-side Firebase service account.

## In-app APK updates

The app checks `public/android/latest.json`. To publish an update:

1. Increment `versionCode` and `versionName` in `android/app/build.gradle`.
2. Build the signed APK with `cd android && ./gradlew assembleRelease`.
3. Add the APK under a new versioned path in `public/android/releases/`, then update `latest.json` with that path, the SHA-256 digest, version, and `minimumUpdaterBuild`.
4. Deploy the site so the app can download the release.

The release signing key and `android/app/keystore.properties` are local, ignored files. Keep an encrypted backup; every release must use the same key or Android will reject updates. Never commit either file. Android requires the user to allow installs from Nighters and confirm each update in its system installer; silent installs are not available to a normal app.

Version 1.1 was a debug build. Moving from it to the release-signed app requires one uninstall/reinstall, then a new sign-in. Future updates install from inside the app.

## Build and install

Use Node.js 20+, JDK 21, and Android SDK Platform 35:

```sh
npm ci
npm run android:sync
cd android
./gradlew assembleRelease
```

The signed release APK is written to `android/app/build/outputs/apk/release/app-release.apk`. Debug builds remain available with `./gradlew assembleDebug`. The native shell needs network access to load the live site.

## Staff permissions and behavior

- Kitchen and rider accounts see the same permission checklist. Kitchen never requests location; rider location is used only while a shift is active.
- Rider location, including background access, is subject to Android/device controls and is accompanied by a visible foreground-service notification.
- Native FCM offers retain the staff alert workflow; rider offer notifications include Accept and Decline actions.
- Full-screen intent, overlays, battery optimization, location, and notification settings are OS-controlled. The app can open each relevant settings page but cannot grant or bypass permission.
