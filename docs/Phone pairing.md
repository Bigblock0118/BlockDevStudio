# Read-only Android pairing (desktop 0.10.1)

## Threat model

Trust Block's locked Windows session, the installed desktop code, the administrator who binds Block's Windows SID, and the screen used to compare the pin. An editable studio name proves nothing. A local administrator must first set the machine registry string HKLM\SOFTWARE\BlockDevStudio\BlockSid (value BlockSid under BlockDevStudio) to Block's account SID. Missing or mismatched policy fails closed. Keep this local. Never put account details in the repository.

Treat websites, other LAN devices, proxies and even paired phones as untrusted. The normal HTTP app stays on loopback. Only the desktop Settings frame can open the native management dialog. Only native confirmation enables a separate, session-only listener. No remote management, discovery, forwarding, relay or firewall changes. Select only a trusted home Windows Private network. Require one eligible physical IPv4 interface, bind its exact RFC1918 address and accept only same-subnet peers. Recheck network identity and stop on change or failure. Never forward this port or use a proxy. The app cannot detect a router disguising forwarded traffic as local, a compromised PC, a stolen unlocked phone or someone photographing the screen.

## Windows setup

1. While signed in as Block, run `whoami /user` in a local terminal. Note the SID locally. Do not use the administrator's SID if it differs.
2. Have an administrator open Registry Editor and go to `HKEY_LOCAL_MACHINE\SOFTWARE`. Create the `BlockDevStudio` key if absent. Inside it create a String Value (REG_SZ) named `BlockSid` and enter Block's exact SID. Keep write access restricted to administrators. This step alone leaves pairing off.
3. Check that only one physical adapter has a Private home network with one eligible IPv4 address. Never mark a public network Private to enable access.

The desktop verifies Windows policy and network identity for each authenticated request and periodically while idle. Invalid credentials cannot trigger the Windows query. A temporary query failure returns 503 without data. Retry later with the same pin. Three consecutive failures, a confirmed policy denial or a changed network end the session.

## Pairing and removal

1. In Settings > General open Android pairing. Check the network and enable access. Each start creates a fresh self-signed certificate and random port. Access starts off and ends after 23 hours, on network change, on manual stop or at app exit. Pair again after any stop.
2. Choose Pair phone. Enter the shown HTTPS address and complete SHA-256 leaf certificate fingerprint into Android directly from the desktop. Before sending any HTTP bytes, require TLS 1.3 and compare the DER leaf digest with that pin on every connection. Use a dedicated client scoped to that exact IP and port. No redirects, proxies, plaintext fallback, trust on first use or global trust changes. On mismatch stop and re-pair from Settings.
3. Send `POST /v1/pair` with `Authorization: Bearer <code>` and no body. The 20 lowercase hexadecimal digits expire after two minutes, five failures, replacement or first use. A successful 201 JSON response contains only `{"key":"<32 random bytes as unpadded base64url>"}`. Protect this credential with Android Keystore. Desktop retains only a digest and a local phone number. Pair one device at a time and record its number.
4. Reopen Settings to revoke a number immediately for subsequent requests, or turn off to disconnect everyone, invalidate all keys and discard the pin. Revoke lost phones. Already downloaded information cannot be recalled.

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

Project is a name or null. Times are UTC ISO strings or null. Status is queued, running, cancelling, cancelled, completed, failed, waiting, answered, review, interrupted or null. Names and titles are nullable display text, never identifiers. Home, Chat and Building derive titles from prompts, so expect null for those titles. A distinct title stays visible when repeated in a log or answer. The filter also suppresses path-like and key-like labels. Keep private information out of labels because filters cannot recognize every secret.

No details, paths, prompts, answers, files, logs or credentials in this feed. No caching. Invalid credentials return 403 and unsupported routes or methods return 404. Neither endpoint can act on work. The Android prototype remains offline.
