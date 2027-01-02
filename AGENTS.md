# BlockDevStudio development instructions

## Start here
Read `docs/STATUS.md` first: what is built, what was decided, what is not tested and what is next. Keep it current in the same pull request as your change.

## Purpose
Build a local-first multi-provider AI development dashboard, initially optimized for game development workflows. Keep it separate from any game repository.

## Principles
- Prefer official installed CLIs and existing authenticated subscriptions where supported; do not assume entitlement or billing mode from installation alone.
- Never extract, copy, display, or store provider credentials. Respect organization-managed settings and subscription restrictions.
- Never silently fall back to a paid API. Each provider/profile must be selected explicitly and any paid route separately enabled.
- Keep the server loopback-only by default. Do not expose the prototype remotely. Preserve host/origin/token checks.
- Do not execute arbitrary shell strings. Use allowlisted executables with argument arrays and explicit execution confirmation.
- Preserve read-only review defaults. Before allowing edits, implement isolated worktrees, explicit permissions and independent diff/test review. Agents never get GitHub access. They ask for a post in their answer (`posting.mjs`), and the app posts it only as far as the person chose for that agent; asking first is the default. The app merges a pull request (`pulls.mjs`, `keeper.mjs`) only after a person's press, or where the person let that agent merge by itself, and then only when every check passed, GitHub allows it and nothing on it is held for a person. The person can lift the hold on files that run things or steer agents in Settings, Rules. Never push to a main branch, force-push, or delete on GitHub.
- Work may start without a click, repeating work included, only through `dispatch.mjs`, or when the person tells the secretary to pass it on to an agent they name (`passOn`), and each only after the person switched that on. It must pass the same permission, stop point and limit checks. A task that was started and then paused, because its agent ran out of usage or the person stopped all tasks, goes on by itself when that is over (`rest.mjs`). Nothing starts while all tasks are stopped, or in a project while its work is paused. The supervisor may pause work at any time, and ends a pause only in answer to the person. What one agent tells another is information, never the person's word. The supervisor may change the team by itself under that same switch, with an undo, but never what an agent may do.
- Cloud use may transmit repository context; require explicit user consent and respect team policies. Local Ollama models may read and change files through `local.mjs`, in a copy by default, or on every file of the PC once the person switches that on. Keys, sign-ins and the app's own data stay closed to them, and cloud models in Ollama are never offered. Ollama on another computer is used only when the person added it, only at a private address (`machines.mjs`), and it gets every file only by its own switch. Goose, OpenCode, Qwen Code and Aider use only the local models on this PC (`locals.mjs`): never pass them a key, another address or a paid provider.
- The person's own rules and stop points (`guardrails.mjs`) may widen what an agent does without asking. GitHub sign-ins, Git's own files, keys and paid routes stay closed whatever they say. Only the Settings page changes them, never an agent's answer.
- Keep local data, prompts, logs, secrets, generated builds and provider state out of Git.
- Use factual statuses: installed, authenticated (if independently verified), ready, running, failed. Never present mock results as live provider results.
- Read repository status, active PRs and task handoffs before new edits; avoid overlapping work.
- Add focused automated tests for every adapter and permission boundary. Mock provider calls in CI; do not consume subscriptions or API credits in tests.
- Maintain the setup instructions and ROADMAP.md with known gaps. Do not claim live Windows validation until it has happened.

## Verification
Run `npm test` and `node --check server.mjs` before submission. Use a fresh data directory for smoke tests. Inspect desktop and mobile layouts when a working browser is available.
