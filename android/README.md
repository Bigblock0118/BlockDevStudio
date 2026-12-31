# BlockDevStudio Android

The Android companion opens to a read-only task list. Until a phone is paired it shows four bundled examples and works offline, including in airplane mode. After pairing it reads project names, task titles, statuses and times from the desktop listener. Pairing needs Android 10 or newer for TLS 1.3. The app asks for the `INTERNET` permission so it can reach the desktop on the home network. It does not use the camera: paste the pairing link, open that link, or enter the address, port, fingerprint and code from Settings.

## Start and approve

Save a project job for later on the desktop. Under **Settings > General > Android pairing**, allow start and approve for the paired phone number and confirm. Refresh the phone and confirm **Start job**. Check that the desktop starts or queues it. For a change awaiting review, inspect the diff and tests on the desktop, match the revision and destination on the phone, then confirm **Approve change**. Check the project or test version. Remove the phone in Settings and verify that an old button cannot act. Forgetting the desktop on Android returns to offline samples.

## Build and check

Use JDK 17, Gradle 8.9, and the Android SDK with platform 35 and Build Tools 34.0.0. Set `ANDROID_HOME` to your SDK directory before building.

From this directory, run `gradle :app:lintDebug :app:assembleDebug`. The debug APK lands at `app/build/outputs/apk/debug/app-debug.apk`. On an Android 6.0 or newer emulator or test device, run `adb install -r app/build/outputs/apk/debug/app-debug.apk`. Open BlockDevStudio in airplane mode. Check that the offline preview label and all four tasks show their project and status, and that the list scrolls in landscape or at a large text size.

To try pairing, turn on **Settings > General > Android pairing** in the Windows desktop app, choose **Pair phone**, then paste the link or enter the shown address, port, fingerprint and code on the phone. Confirm the desktop address and SHA-256 fingerprint. The phone should list the same task titles, statuses and times the desktop pairing feed allows. **Forget this desktop** clears the phone only; remove the phone in desktop Settings to revoke it.

## Private GitHub repository

The **Android debug APK** workflow in `.github/workflows/android.yml` runs lint, assembles the APK, and attaches it to the run as `blockdevstudio-android-debug`. It runs for pull requests and pushes to `main` and can be run manually. It needs no project secrets or release signing keys.

To set up the private `BlockDevStudio-Android` repository, use the contents of this directory as its root, including `.gitignore`, and copy the workflow to `.github/workflows/android.yml` in that repository. The same workflow handles both layouts.

Keep the desktop server loopback-only by default. Never forward the pairing port.
