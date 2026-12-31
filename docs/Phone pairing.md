# Android pairing and optional task controls

## Trust boundaries

The owner is whoever controls this desktop app's Settings. Protect the unlocked PC and treat local code, the desktop session and the screen as trusted. Only a Settings frame in the desktop window can request changes. Starting access requires native confirmation. The ordinary HTTP server remains loopback-only with its existing Host, Origin and token checks. The separate TLS listener has no management routes.

Treat other LAN clients, proxies and even paired phones as untrusted. Select only a trusted home network. The listener binds one physical Windows Private adapter's RFC1918 IPv4 address and accepts only other hosts in its subnet. It never configures forwarding, discovery or firewall rules. Never forward the port or put it behind a proxy. The app cannot detect routers disguising outside traffic as local, a compromised desktop, a stolen unlocked phone or someone photographing the code.

## Settings and storage

1. Open **Settings > General > Android pairing** in the Windows desktop app. Access starts off. Select **Turn on**, choose a connection if more than one qualifies, and check the name and address. Never mark a public network Private to enable this.
2. **Enable once** lasts up to 23 hours and requires another confirmation after restarting. **Enable and resume on this network** has no time limit and allows startup only when the Windows network profile, adapter GUID and IPv4 subnet match. A new address on that subnet is allowed at startup. During use the listener stays bound to one address. Before serving authenticated requests and periodically while idle, the desktop verifies that address and network. Missing or failed checks pause access (503 without data). Three consecutive misses stop the listener. Settings shows the reason. Turn access on again to reconnect immediately. Automatic resume runs at app startup.
3. **Turn off** stops access and clears automatic resume. **Disable resume** clears that preference while offline. Both preserve paired phones. **Remove phone** deletes one grant even while offline and leaves any visible pairing code valid. Removing a phone or disabling access during startup cancels the pending start. Revoke a lost phone immediately. Previously downloaded information cannot be recalled.
4. Electron safeStorage encrypts the desktop certificate, private key, phone token digests, port and resume preference together in `phones.bin` in the app data folder. There is no plaintext fallback. If the previous port is busy or reserved, the app tries a free port. Update the phone's address from Settings if it changes, keeping the same pin.
5. If the file is temporarily locked, use **Try again** when it becomes available. If decryption fails, retry in the original Windows profile. **Forget all phones and start again** requires native confirmation and replaces the unreadable file, including the desktop identity and all grants. Access stays off until enabled again. Pair every phone again with the new fingerprint.

## Pairing and desktop authentication

Choose **Pair phone**. Scan the locally generated QR directly from the trusted Settings screen. It contains a single ASCII URI in this format.

```text
blockdevstudio://pair?address=<IPv4>&port=<decimal>&sha256=<64 uppercase hex digits>&code=<20 lowercase hex digits>
```

The Android client registers the link, validates each field and asks for confirmation of the address, port and SHA-256 fingerprint. Camera scanning is not included. Alternatively paste the link or enter the HTTPS endpoint, port, full SHA-256 fingerprint and code shown alongside the QR. Never share or log the link. Pairing needs Android 10 or newer.

Require TLS 1.3. Before sending HTTP bytes on **every** connection, compare the DER leaf certificate SHA-256 digest to the desktop pin, ignoring display colons. Scope the client to the exact IP and port. No redirects, proxies, plaintext fallback, trust on first use or global trust changes. Stop on mismatch and verify directly in Settings. The self-signed X.509 v3 certificate is valid for ten years.

Send `POST /v1/pair` with `Authorization: Bearer <code>` and no body. The code expires after two minutes, five failures, replacement, listener stop or first use. Only a successful 201 response contains `{"key":"<32 random bytes as unpadded base64url>"}`. Protect it with Android Keystore. Record the phone number shown by Settings.

## Read contract

Send `GET /v1/tasks` with `Authorization: Bearer <key>`. Both endpoints require an empty body, exact `IP:port` Host and no Origin. The 200 JSON response has this exact shape.

```json
{
  "projects": [{"name":"Game"}],
  "tasks": [{
    "project":"Game", "title":"Review", "status":"queued",
    "createdAt":"2026-12-30T12:00:00.000Z", "startedAt":null, "finishedAt":null
  }]
}
```

Project is a name or null. Times are UTC ISO strings or null. Status is queued, running, cancelling, cancelled, completed, failed, waiting, answered, review, interrupted or null. Names and titles are nullable display text, never identifiers. Stored titles include paths and any first line copied from a prompt. A single-line prompt can therefore appear in full as its title. The prompt, answer and log fields are never sent. Labels over 120 characters become null. Credential matches from `failures.mjs` are replaced with `...` in place. Keep private information out of labels because filters cannot recognize every secret.

No file data or credentials in this feed. No caching. Invalid credentials return 403 and unsupported routes or methods return 404. Unpaired phones show only offline samples.

## Start and approve

Pairing is read-only by default. In Android pairing, select **Allow start and approve for phone N** and confirm on the desktop. Anyone holding that key can now run saved project jobs and add reviewed changes across projects. Only enable this on a trusted phone. **Disable start and approve** immediately blocks new requests. Stopping access or restarting clears all control permissions, even with automatic resume. Disabling access cannot cancel work already accepted.

Refresh on the phone. A client sending `X-Phone-Controls: 1` on the authenticated GET can receive an extra `control` field on eligible rows. It contains `action` (start or approve), `detail` (provider and access, or destination and short revision) and a random 48-character lowercase hexadecimal `token`. Check the saved request or review the exact diff and tests on the desktop before confirming on the phone.

Send an empty `POST /v1/start/<token>` or `POST /v1/approve/<token>` with the same bearer key and network checks. The server checks the task and destination again and consumes the token before dispatch. Each authorized list refresh renews displayed actions for five minutes. Start uses the desktop queue and permission checks. If Ollama switches between editing a copy and editing directly before execution, the job cannot start under the old confirmation. Approval adds the displayed revision to the local project or test version. Neither action accepts arbitrary prompts, paths or commands. A 200 means accepted, including queued work. A 403 means access denied and 409 means stale or refused. Refresh after submission. If disconnected, check the desktop before retrying.
