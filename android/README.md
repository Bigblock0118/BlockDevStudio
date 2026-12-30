# BlockDevStudio Android

The Android companion opens to a read-only task list with four bundled examples. It runs offline, including in airplane mode, and requests no Android permissions. The intended desktop baseline for future pairing is BlockDevStudio v0.7.0.

## Build and check

Use JDK 17, Gradle 8.9, and the Android SDK with platform 35 and Build Tools 34.0.0. Set `ANDROID_HOME` to your SDK directory before building.

From this directory, run `gradle :app:lintDebug :app:assembleDebug`. The debug APK lands at `app/build/outputs/apk/debug/app-debug.apk`. On an Android 6.0 or newer emulator or test device, run `adb install -r app/build/outputs/apk/debug/app-debug.apk`. Open BlockDevStudio in airplane mode. Check that the offline preview label and all four tasks show their project and status, and that the list scrolls in landscape or at a large text size.

## Private GitHub repository

The **Android debug APK** workflow in `.github/workflows/android.yml` runs lint, assembles the APK, and attaches it to the run as `blockdevstudio-android-debug`. It runs for pull requests and pushes to `main` and can be run manually. It needs no project secrets or release signing keys.

To set up the private `BlockDevStudio-Android` repository, use the contents of this directory as its root, including `.gitignore`, and copy the workflow to `.github/workflows/android.yml` in that repository. The same workflow handles both layouts.

Desktop pairing is a later milestone. It needs a threat model and authenticated pairing before the companion reads real task data. Keep the desktop server loopback-only by default.
