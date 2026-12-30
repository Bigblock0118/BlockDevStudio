# BlockDevStudio roadmap

## Milestone 0 — rebranded local prototype
- [x] Local web dashboard, project registry, Git status, task queue, persistent responses.
- [x] Detect provider executables and local Ollama models.
- [x] Explicit Codex review-only launch; local prompt-only Ollama chat.
- [x] Mock integration tests for backend.
- [x] Windows dashboard loaded; two local models discovered and one live assignment completed (reported by project owner).
- [x] Owner reported that the first dashboard Codex task finished; confirm its completed status and response.
- [ ] Verify remaining cloud provider execution.
- [x] Dedicated private GitHub repository and baseline commit.
- [x] Avoid misidentifying Grok agent as Cursor; guard duplicate startup and shared data directory.

## Milestone 1 — verified provider profiles
- [x] Resolve confirmed Windows installation locations and the official Codex npm launcher without shell execution.
- [x] Validate launcher discovery and execution on the owner’s Windows PC.
- [x] Verify Codex account/provider and Ollama locally; test with small harmless tasks.
- [x] Implement experimental Claude subscription plan-mode review adapter with subscription preflight and fixed read tools.
- [x] Implement separate Claude subscription and local Ollama bridge profiles, honoring managed settings.
- [x] Validate Claude execution on the owner’s Windows PC.
- [x] Prioritize setup guidance and CLI detection for Claude Code, Codex, Antigravity and GitHub Copilot.
- [x] Discover available Gemini model IDs on demand in the UI (`agy models`).
- [x] Implement Antigravity (`agy`) and GitHub Copilot (`copilot`) plan-mode review adapters using supported official CLI flags.
- [x] Validate Antigravity live execution on the owner’s Windows PC.
- [ ] Validate GitHub Copilot live execution on the owner’s Windows PC (after CLI sign-in).
- [ ] Cursor and Grok Build integrations after the priority providers.
- [ ] Stream structured tool events, errors, cancellation and session resume; distinguish detection from auth.
- [ ] Confirm cost and account route explicitly; no paid fallback.

## Milestone 2 — safe repository editing
- [x] Isolated Git worktrees per editing task.
- [x] Permission prompts and review-only versus editing modes.
- [x] Conflict detection based on task scopes, branches and overlapping modified files.
- [x] Diff inspection in the dashboard; explicit push/merge remains manual.
- [x] Automated test execution runner inside worktrees.

## Milestone 3 — game development coordination
- [x] GitHub read-only project/PR/issue discovery and task assignment.
- [x] Agent handoff documents and evidence-based review workflow.
- [x] Scoped Obsidian knowledge access and per-provider sharing controls.
- [x] Game-specific task templates: graphics, animation, progression, multiplayer, QA.
- [x] Resource-aware scheduling and local GPU telemetry.

## Milestone 4 — distribution
- [ ] Standalone Windows installer, updates and first-run onboarding.
- [ ] Accessibility and cross-platform UI verification.
- [ ] Trademark/domain clearance before public launch.
- [ ] Optional secure remote access only after threat modeling and authentication.
