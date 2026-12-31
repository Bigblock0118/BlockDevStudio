# BlockDevStudio Android

The Android companion pairs with BlockDevStudio on a PC in the same home network and shows the studio's tasks, its board, and its agents with the usage left. If the PC set the phone to **Can act**, it also starts tasks, answers questions, allows or refuses steps, sends changes back and approves checked changes. The PC decides what each phone may see and do. An unpaired phone sees nothing and can do nothing. The rules and messages are in `docs/Phone pairing.md` of the desktop repository.

It needs Android 10 or newer, because pairing requires TLS 1.3. It connects to the paired PC, uses Android device authentication for approvals and can send generic notifications. Background checks use Android scheduling, survive restarts and may be delayed. With notifications enabled, dismiss an alert and refresh. The same pending items should stay quiet. A new step or question should alert again, and a review should alert only after its automatic check ends. Pairing details are encrypted with a key in Android Keystore.

## Build and check

Use JDK 17, Gradle 8.9, and the Android SDK with platform 35 and Build Tools 34.0.0. Set `ANDROID_HOME` to your SDK directory before building.

From this directory, run `gradle :app:lintDebug :app:testDebugUnitTest :app:assembleDebug`. The debug APK lands at `app/build/outputs/apk/debug/app-debug.apk`. Install it with `adb install -r app/build/outputs/apk/debug/app-debug.apk`.

Each GitHub build is signed with a new debug key, so Android refuses to install it over an older one. Uninstall the old app first, pair again, and remove the old phone in Settings on the PC.

Then check on a phone in the same network as the PC:

1. Before pairing, the app shows only how to pair, and no tasks.
2. On the PC, open **Settings > General > Android pairing**, turn it on, choose **Pair phone** and **Can act**. Scan the code or type the details. Compare the address and fingerprint before you press **Pair**.
3. Press **New task**, choose a project and an agent, and start it. It appears on the PC too.
4. Open a task with a change that a different agent found good. Look through its files and press **Approve and add to the project**. If nobody checked it, the app says so. For an edit, select a different reviewer when starting the job. Check that Android requires device authentication to approve and that without a screen lock approval stays on the PC.
5. Switch the phone to **Look only** on the PC. **New task** and the approval buttons go away.
6. Look through the four tabs, in light and dark. **Home** has what needs you first. Pick one project there: Home and **Board** show only that one, and a question in another project is still counted. **Agents** shows the same usage as Home on the PC, and says so when there is no reading.
7. Open a card on **Board** and press **Give to an agent**. The form holds the card's text and keeps its project. After **Start**, the card moves to **Working on it** on the PC.
8. Remove the phone on the PC. The app says that the PC does not accept it any more, and shows no tasks.

A phone that was paired before roles existed is **Look only**. Switch it to **Can act** on the PC. It does not have to pair again. If the PC's address changes, use **Change PC address** with the address shown in Settings.

### Away access

1. Pair at home on the same local Wi-Fi or Ethernet network with VPN off. Keep the home address and port for later.
2. Connect the VPN you already set up on the PC and phone. In PC Settings choose **Turn on WireGuard** for a direct tunnel or **Turn on Tailscale** and select your phone by its Tailscale address. Confirm on the PC. Only one away mode can be active at once.
3. In **PC > Change PC address** on Android, enter the PC VPN IPv4 address and port from Settings and check **Use VPN only**. Save and refresh. Disconnect the VPN and verify that refresh fails even on home Wi-Fi.
4. To return to home access, disconnect the VPN, uncheck the box and restore the home address and port. Both modes use the same certificate pin and phone key.

Android checks for a VPN route and matching phone and PC addresses. WireGuard uses private IPv4 addresses. Tailscale requires both addresses in `100.64.0.0/10` and a direct route for the PC (`/32`) or that Tailscale range (`/10`). Windows checks the adapter and peer. Tailscale may use its own relays, which pass encrypted traffic and cannot decrypt it. Pinned TLS runs inside the VPN. Never forward a port or use a public tunnel, Serve, Funnel, exit node or subnet router. The app leaves your network settings alone.

### Check actual Android routes

With the matching debug app installed on a test phone, run these commands from the Android folder. Replace the example addresses and ports with the PC endpoints in Settings and the phone's own Wi-Fi and VPN IPv4 addresses. The test opens TCP sockets and sends no application data.

```text
gradle :app:assembleDebugAndroidTest
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w -e mode home -e pc 192.168.1.34:9876 -e source 192.168.1.52 com.bigblock.blockdevstudio.companion.test/com.bigblock.blockdevstudio.companion.ConnectionTest
adb shell am instrument -w -e mode away -e pc 10.7.0.1:9876 -e source 10.7.0.2 com.bigblock.blockdevstudio.companion.test/com.bigblock.blockdevstudio.companion.ConnectionTest
adb shell am instrument -w -e mode blocked -e pc 10.7.0.1:9876 com.bigblock.blockdevstudio.companion.test/com.bigblock.blockdevstudio.companion.ConnectionTest
adb shell am instrument -w -e mode away -e pc 100.80.0.1:9876 -e source 100.90.0.2 com.bigblock.blockdevstudio.companion.test/com.bigblock.blockdevstudio.companion.ConnectionTest
adb shell am instrument -w -e mode blocked -e pc 100.80.0.1:9876 com.bigblock.blockdevstudio.companion.test/com.bigblock.blockdevstudio.companion.ConnectionTest
```

Run **home** on home Wi-Fi with VPN off and home access on. For **away**, turn off home access and test each VPN over mobile data, one at a time. Try WireGuard with just the PC route through the split tunnel. For Tailscale, use each device's own Tailscale address. Disconnect each VPN before **blocked**, leaving the desktop listener on. Look for PASS each time. Home and away check the actual socket source address. Blocked requires refusal before connecting. Every run checks that away mode refuses pairing.

## Private GitHub repository

The **Android debug APK** workflow in `.github/workflows/android.yml` runs lint and unit tests and builds both the app and the device test APK. Only the app is attached as `blockdevstudio-android-debug`. The connection tests still require a phone and the network setup above. The workflow runs for pull requests and pushes to `main` and can be run manually. It needs no project secrets or release signing keys.

To set up the private `BlockDevStudio-Android` repository, use the contents of this directory as its root, including `.gitignore`, and copy the workflow to `.github/workflows/android.yml` in that repository. The same workflow handles both layouts.
