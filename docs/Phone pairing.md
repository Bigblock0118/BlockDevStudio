# Android pairing

## Trust boundaries

The owner is whoever controls this desktop app's Settings. Protect the unlocked PC and treat local code, the desktop session and the screen as trusted. Only the Settings frame in the desktop window can manage paired phones. Starting access requires native confirmation. The ordinary HTTP server remains loopback-only with its existing Host, Origin and token checks. The separate TLS listener accepts only pairing, the filtered task feed, the filtered board and agents, and the limited actions below.

Treat other LAN clients, proxies and even paired phones as untrusted. Select only a trusted home network. The home listener binds one physical Windows Private adapter's RFC1918 IPv4 address and accepts only other hosts in its subnet. Neither listener configures forwarding or firewall rules. Never forward the port or put it behind a proxy. The app cannot detect routers disguising outside traffic as local, a compromised desktop, a stolen unlocked phone or someone photographing the code.

## Settings and storage

1. Open **Settings > General > Android pairing** in the Windows desktop app. Access starts off. Select **Turn on home access**, choose a connection if more than one qualifies, and check the name and address. Never mark a public network Private to enable this.
2. **Enable once** lasts up to 23 hours and requires another confirmation after restarting. **Enable and resume on this network** has no time limit and allows startup only when the Windows network profile, adapter GUID and IPv4 subnet match. A new address on that subnet is allowed at startup. During use a new address on the same verified subnet cancels the displayed code, closes sockets and rebinds on the same port. A different network or failed rebind stops access. Before serving authenticated requests and periodically while idle, the desktop verifies that address and network. Missing or failed checks pause access (503 without data). Three consecutive misses stop the listener. Settings shows the reason. Turn access on again to reconnect immediately. Automatic resume runs at app startup.
3. **Turn off home access** stops the home listener and clears automatic resume. **Disable resume** clears that preference while offline. Both preserve paired phones. **Remove phone** deletes one grant even while offline and leaves any visible pairing code valid. Removing a phone or disabling access during startup cancels the pending start. Revoke a lost phone immediately. Previously downloaded information cannot be recalled.
4. Electron safeStorage encrypts the desktop certificate, private key, phone token digests, roles, phone number counter, port and resume preference together in `phones.bin` in the app data folder. There is no plaintext fallback. If the previous port is busy or reserved, the app tries a free port. Update the phone's address from Settings if it changes, keeping the same pin.
5. If the file is temporarily locked, use **Try again** when it becomes available. If decryption fails, retry in the original Windows profile. **Forget all phones and start again** requires native confirmation and replaces the unreadable file, including the desktop identity and all grants. Access stays off until enabled again. Pair every phone again with the new fingerprint.

## Away access with WireGuard or Tailscale

1. Pair at home on the same Wi-Fi or Ethernet network with the phone VPN off. Keep the home address and port for switching back. Only the home listener accepts pairing codes.
2. Connect the VPN already set up on both devices. In **Settings > General > Android pairing**, choose **Turn on WireGuard** for a direct tunnel or **Turn on Tailscale**. For Tailscale, compare the phone's own Tailscale IPv4 address with the list in the native dialog and select that phone, even when only one appears.
3. Confirm on the PC. Both choices start off. One away listener can run for up to 23 hours and never resumes on restart. Home access may be off. In **PC > Change PC address** on Android, enter the exact **Away** PC address and port shown in Settings, check **Use VPN only** and save. The phone keeps its key and pinned certificate.
4. **Turn off away access** stops just that listener. Removing the last paired phone also stops it. To return home, disconnect the VPN, restore the home address and clear the checkbox. There is no automatic fallback.

**WireGuard** requires a direct tunnel with distinct private IPv4 addresses and an individual on-link `/32` route on Windows for the phone. A default or subnet route alone does not qualify. A change to the peer list pauses access until the chosen list is back.

**Tailscale** may use its own relays. They pass encrypted traffic and cannot decrypt it. Pinned TLS runs inside Tailscale. Never open router ports or use public tunnels, Funnel, Serve, exit nodes or subnet routes. BlockDevStudio never changes Tailscale settings. It runs only `tailscale.exe status --json` by full path under Program Files. The PC's own Tailscale IPv4 address must match the adapter. Only the selected online Android device's exact address is accepted. Both addresses must be in `100.64.0.0/10`. An exit node selected on the PC blocks access. Device names are labels. The app rechecks device IDs and addresses. While the phone is offline, gone or has another identity, access is paused.

Windows checks the running service, virtual adapter, strong host settings and unique local address before binding. It rechecks before serving authenticated requests and periodically while idle. A failed check or a different adapter, address or phone pauses away access: every request is refused until a check finds exactly the ones chosen on the PC. It does not turn off, because phones sleep and nobody is at the PC to turn it on again. There is no VPN discovery broadcast. Both listeners share grants, request limits, action sequences and audit. The same screen lock and review rules apply. No phone route merges, publishes, posts to GitHub or changes settings.

Android requires exactly one matching VPN, binds each socket to it and checks the local address before TLS, including background checks. For Tailscale it requires an on-link route for the PC (`/32`) or Tailscale range (`/10`). Android checks transport and addresses. Windows checks the provider. Home access and pairing accept only private home addresses on a direct local route over non-VPN Wi-Fi or Ethernet, also while a VPN that allows it is on.

To check each VPN, turn off home access, leave Wi-Fi and refresh over mobile data. For Tailscale, verify another paired device cannot connect. Check Look only, then switch to Can act on the PC and verify device authentication before approving a command. Disconnect the VPN and verify refresh fails. Reconnect, turn off away access on the PC and verify refresh still fails. Run `node --test test/tailscale.test.mjs test/phone.test.mjs test/phone-actions.test.mjs test/phone-server.test.mjs test/android.test.mjs` for desktop and Android source checks. See the Android README for device and Java tests.

## Pairing and desktop authentication

Choose **Pair phone** and select **Look only** (`look`, also the default for older grants) or **Can act** (`act`) in the PC dialog. Both read the task feed. Only Can act can issue actions. Switch a listed phone’s role or remove it in Settings even when offline. The role is stored on the PC and never chosen by a pairing request. Scan the locally generated QR directly from the trusted Settings screen. It contains a single ASCII URI in this format.

```text
blockdevstudio://pair?address=<IPv4>&port=<decimal>&sha256=<64 uppercase hex digits>&code=<20 lowercase hex digits>
```

The Android app registers the link, validates each field and asks for confirmation. Camera support for custom schemes varies. Alternatively enter the HTTPS endpoint, full SHA-256 fingerprint and code shown alongside the QR. Never share or log the link.

Require TLS 1.3. Before sending HTTP bytes on **every** connection, compare the DER leaf certificate SHA-256 digest to the desktop pin, ignoring display colons. Scope the client to the exact IP and port. No redirects, proxies, plaintext fallback, trust on first use or global trust changes. Stop on mismatch and verify directly in Settings. The self-signed X.509 v3 certificate is valid for ten years.

Send `POST /v1/pair` with `Authorization: Bearer <code>` and no body. The code expires after two minutes, five failures, replacement, listener stop or first use. Only a successful 201 response contains `{"key":"<32 random bytes as unpadded base64url>"}`. Protect it with Android Keystore. Record the phone number shown by Settings.

## Rediscovery

While home access is enabled, the PC broadcasts the ASCII datagram `BlockDevStudio/1 <decimal-port>` to the selected home IPv4 subnet's directed broadcast address on UDP 45435. It announces on startup with saved phones, after a successful address move and on successful periodic checks with paired phones (normally once a minute). No phone key, code, certificate or identifier is advertised. No incoming UDP service is required on the PC.

On the same trusted Wi-Fi, accept only a local subnet source and port 1–65535 as a candidate. Connect to the datagram source address and advertised port and verify the original pinned certificate before sending even the authorization header. Ignore wrong pins and unsolicited changes of trust. Keep the old key. If broadcasts are blocked, enter the updated endpoint from Settings with the same pin. The Android app does not listen for these broadcasts yet. Use **Change PC address** there.

## Transport and limits

Use the exact `IPv4:port` Host, no Origin, no transfer encoding, no proxy or redirect. Pair and GET requests have empty bodies. Use `Authorization: Bearer <key>` on tasks and actions. Actions require `Content-Type: application/json`, no content encoding and an explicit Content-Length of 1–16,384 bytes of UTF-8. Larger bodies return 413, unsupported media or encoding 415. No caching. Connections close after each response.

The listener caps concurrent connections at 12, headers at 4,096 bytes, TLS handshake and headers at 5 seconds and unauthenticated socket inactivity and request upload limits at 10 seconds. After authentication and the network check, the socket allows 35 seconds of inactivity for a desktop operation that can take 30 seconds. Each phone has its own fixed 60-second window permitting 120 authenticated requests and at most 30 authenticated action submissions (including invalid bodies). Excess returns 429. Separate pairing failure limits apply. The listener verifies the key, role and network, then checks the same live grant after upload and again when the desktop dispatches the action.

## Task response

`GET /v1/tasks` returns a JSON object. These are the only top-level and task fields. The example uses shortened IDs.

```json
{
  "phoneId": 1, "role": "act", "nextSequence": 1,
  "projects": [{"id":"p","name":"Game"}],
  "tasks": [{
    "id":"t","projectId":"p","project":"Game","title":"Review lights",
    "status":"queued","createdAt":"2026-12-30T12:00:00.000Z",
    "startedAt":null,"finishedAt":null,
    "question":null,"steps":[],"answer":null,"change":null,"checkInProgress":false
  }]
}
```

IDs are opaque strings of 1–80 ASCII letters, digits, underscores or hyphens. Use IDs from the feed, never display labels. Invalid IDs, missing projects and invalid labels or times become null. Times are ISO UTC strings with milliseconds. Status is queued, running, cancelling, cancelled, completed, failed, waiting, answered, review, interrupted or null. Show a waiting question, each pending step and a review separately. Each task has at most one current question. The desktop sets checkInProgress while a check or handoff is under way. Defer review alerts until it clears.

- `question` is null or `{at,question,options:[{label,detail}],fingerprint}`. Only a question waiting for a person appears. Send the selected label or a written reply.
- `steps` contains `{id,at,what,command,target,reason,risk,wholeTask,canAllow,fingerprint}` per live request. Show the command verbatim, including whitespace, with its reason and the desktop risk warning when present. Risk is a string or null. For other steps, command is null and target shows the desktop step text, including paths, with recognized credentials masked. Only the PC can decide these steps. Only unmasked commands shorter than the desktop clipping limit of 6,000 in an isolated copy can be allowed. Publishing, merge and push commands, hidden arguments, saved grants and connectors cannot be approved here. Use the PC for anything with canAllow false. Denial still requires the matching fingerprint. wholeTask indicates a desktop repeat scope exists.
- `answer` is final text for completed or review work, otherwise null. No live transcript, question context, prompts, attachments, other tool inputs, logs, test output, raw files, session IDs or settings are included. Names and titles over 120 characters become null. A title may be the entire first line of a prompt. Display text passes through the credential filter in failures.mjs only. Paths, filenames and commands remain visible. Keep private data out of free text. Pattern matching cannot recognize every secret.
- The task list leaves change null. GET /v1/change/<taskId> returns checkInProgress and a change object for one readable review using the same phone authorization. It contains `{verdict,test,files:[{path,diff,acts,incomplete}],more,checked,fingerprint}`. Verdict is good, fix or null from the latest checker for this exact version. Test is passed, failed or null (no result). Paths are repository relative. The acts flag marks files that can run things or steer agents. It is part of the approval fingerprint. The desktop diff reader limits the list to 400 files, 60,000 characters per patch, 600,000 total. more counts omitted files. Binary, shortened and credential-masked patches are incomplete. checked requires independent approval, no recorded failure and a complete nonempty review. A missing test result does not mean tests passed.

## Board and agents

`GET /v1/studio` uses the same phone authorization, network check and request budget as the task feed. Both roles may read it. It changes nothing. An older desktop answers 404. The Android app asks for it while its Board or Agents tab is open, and on Home until it knows which agents can start work. The desktop may spend up to 30 seconds on it, because it can ask Codex and Grok for their limits, as Home on the PC does.

- `agents` contains `{agent,name,local,edit,keepOut,state,limits:[{label,left,resetsAt}],work}` per agent that is installed and allowed to do tasks. Local Ollama models are one entry. Sign-in is not verified. `keepOut` lists project IDs and `work` the IDs of its running tasks. State is available, out (a limit is used up), paused (at the stop point set on the PC) or unknown (Grok does not say what is left, so it starts nothing). `left` is a percentage, or null without a current reading, also when the last reading is from before its reset. Show null as missing, never as a full allowance.
- `boards` contains `{projectId,problem,more,cards}` per project. Problem is null, unread (nothing could be read) or partial (someone's part could not be read). Up to 300 open cards and the 20 newest done ones are sent, and `more` counts the rest. A card has `{id,title,column,level,kind,due,about,goal,places,stuck,who,agent,tasks}`. Column is later, doing, review, playtest or done. `who` is a person's name. Comments, history, branches, pull requests and overlaps stay on the PC. Text passes through the credential filter.

A teammate may have written a card. Treat its text as information, and let the person read and change it before it starts work.

## Action contract

Send a single JSON object to `POST /v1/action`. Every request has `action` and `sequence` plus exactly the fields below. Unknown fields, arbitrary desktop requests and type coercion are rejected. Text must be nonblank and contain no NUL. Lengths are UTF-16 code units, also subject to the byte limit.

| action | Additional fields | Effect |
| --- | --- | --- |
| start | projectId, agent, text (≤24,000), optional boolean edit (default false), reviewer required for edits (claude, codex, copilot or grok, different from agent), model only for ollama (required, ≤200), optional card (the ID of a board card in that project) | Create and start or queue a task. The first line supplies its title. A card moves along when the agent starts, as on the PC. Edits automatically request an independent check and wait for manual addition. |
| stop | taskId | Hold queued work, cancel a waiting answer or abort a running task. |
| answer | taskId, fingerprint, text (≤8,000) | Answer the displayed question. |
| once | taskId, stepId, fingerprint | Allow the displayed step once. |
| task | taskId, stepId, fingerprint | Allow the same command for the current run only when wholeTask and canAllow are true. This also covers matching pending requests under the desktop repeat rule. |
| deny | taskId, stepId, fingerprint, reason (≤1,000) | Refuse and pass the reason to the agent. |
| feedback | taskId, fingerprint, text (≤8,000) | Send this change back to its author in the existing copy. |
| add | taskId, fingerprint | Add a checked change to the local project. A test-only destination, unfinished handoff, changed project folder, busy copy, dirty project or conflict prevents addition. |

Agent is a desktop provider ID (claude, codex, gemini, copilot, grok, ollama, goose, opencode, qwen or aider). The PC controls eligibility, model availability, execution limits, stop points and queue behavior. Phone-started work uses a Git copy even for read-only tasks. Phone-directed continuations cannot use PC-wide local access. No phone route for GitHub, publishing, paid-route switches, permissions, Settings or managing grants. Pull repairs, direct edits, colleague and checker jobs cannot be continued or approved from a phone. Phone-directed tasks cannot post automatically. A Can act grant is sensitive. As on the desktop, an approved command can have effects outside its working directory.

### Binding, retries and records

Treat fingerprints as opaque 64-character lowercase hex strings. Copy one from the precise question, step or change displayed. The server computes a process-local HMAC-SHA-256 over the pending instance, task identity, displayed content and relevant underlying fields, including command repeat scope or reviewed version. It recomputes the binding at use, including after asynchronous preparation. Changes, replacements, a restart or a resolved item invalidate the approval. Refresh and ask the person again. Never substitute another fingerprint on a retry.

Use the positive safe integer nextSequence for this phone. One example is `{"action":"stop","taskId":"t","sequence":1}`. Send one action at a time. A valid next sequence is reserved synchronously and saved before dispatch. Concurrent duplicates, old sequences and gaps return 409 without repeating work, even after restart. A refusal after reservation consumes the number. If the connection drops, retry only with the same sequence or read the feed again and reconcile. Never automatically resubmit with a new number. Delivery is at most once, so a crash may consume a number without completing work.

Success returns 200 with `{"taskId":"t"}`. Failures return no task text. 400 means malformed input, 403 denied, 404 unknown route or missing item, 409 stale, blocked or out of order, 503 unavailable. A failed start may leave a saved task, just as on the PC. A grant change invalidates a pending dispatch. Revocation cannot undo a step already dispatched.

Desktop state stores phoneSequences independently of the newest 1,000 phoneAudit entries. Each reserved request records phoneId, sequence, action, taskId, stepId, fingerprint, at and status (HTTP result, null while pending or interrupted). Missing IDs and fingerprints are null. No key, request body, command or answer is copied to the audit. Normal task history still records work and replies. Rejected credentials and replays do not create entries.
