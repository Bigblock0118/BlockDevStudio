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
- [ ] Verify Codex account/provider and Ollama locally; test with small harmless tasks.
- [x] Implement experimental Claude subscription plan-mode review adapter with subscription preflight and fixed read tools.
- [x] Validate Claude execution on the owner’s Windows PC (one short read-only task).
- [ ] Implement separate Claude/Ollama profiles, honoring managed settings.
- [x] Prioritize setup guidance and CLI detection for Claude Code, Codex, Antigravity and GitHub Copilot.
- [x] Read-only tasks for Gemini (Antigravity) and GitHub Copilot through their official CLIs. Tested with stand-ins only; not yet run with real accounts on Windows.
- [x] Gemini and Copilot: model choice and chats. Tested with stand-ins only.
- [x] Gemini, Copilot and Codex: changing files with a live yes or no, commands, web and subagents. Copilot and Codex were tried with the real programs on Linux and a stand-in model, Gemini with a stand-in only.
- [ ] Try them with real accounts on Windows.
- [x] Goose, OpenCode, Qwen Code and Aider on local Ollama models, free, reading and changing files in a copy. Tried with the real programs on Linux and a stand-in model.
- [x] Try them with real local models on Windows.
- [x] Install, sign in and sign-in state for Grok Build, which now includes Cursor's agent.
- [x] Grok Build: tasks, changing files with a live yes or no, checks, chats and its usage. The real program (1.0.122, not the newer 2.0) was tried on Linux with a stand-in model.
- [x] Try Grok Build 2 with a real account on Windows: reading, editing, a refused step and web search.
- [ ] A switch for paid use of Grok past the limit is not built: it stops at the limit.
- [ ] Stream structured tool events, errors, cancellation and session resume; distinguish detection from auth.
- [ ] Confirm cost and account route explicitly; no paid fallback.

## Milestone 2 — safe repository editing
- [x] Collect approved changes locally for later jobs and let the person move them into the project together.
- [ ] Verify local test version playback and promotion in the desktop app with a Godot game.
- [x] Isolated Git worktrees per editing task. Tried with real Claude and Codex on Windows.
- [x] Review-only by default, with a separate choice to allow changes for one task.
- [x] Choose per agent what may be posted on GitHub: never, ask first, or by itself.
- [x] Let an agent repair, look over and merge pull requests, with a choice per agent and a switch per project. Not yet tried on the real GitHub.
- [x] Warn when cards, agents' changes, unsaved changes and open pull requests touch the same files or systems.
- [ ] Test execution and diff inspection, explicit push/merge controls.

## Milestone 3 — game development coordination
- [ ] GitHub read-only project/PR/issue discovery and task assignment.
- [x] Hand a change from its author to a reviewer, back for fixes, and to the project's tests by itself. Tested with stand-ins only.
- [ ] Agent handoff documents.
- [ ] Scoped Obsidian knowledge access and per-provider sharing controls.
- [ ] Game-specific task templates: graphics, animation, progression, multiplayer, QA.
- [x] Team page: an employment chart, a supervisor that plans and advises, posted tasks that start by themselves, and agents that ask each other. Tested with stand-ins only.
- [x] Local models wait for set hours, for you to be away, or for a game to stop using an NVIDIA card.
- [x] Team levels with titles, strengths and weaknesses; roles, model and effort set by the supervisor with undo; working hours; repeating tasks; helpers for local models. Tested with stand-ins only.
- [ ] Try the supervisor and the local model rules with real models on Windows.
- [ ] Plans that repeat, such as every night.
- [x] Live agents page: one building with shared rooms, the manager's office, a wing per project, subagents, subscription limits, out-of-usage display, and token usage.
- [x] Set up page: find and add projects, connect agents, room styles and layouts.
- [x] Move building rooms in pairs, one by one or per project to any place, spread the building out, switch rooms off, and open a workspace from each room.
- [x] The building as the hub: a shelf of tools, every page in a tab on top of it, and rooms for the board, testing and add-ons.
- [x] Vaults page: pictures, videos, notes and sounds, read-only.
- [x] Give tasks from the building, and have the secretary pass prompts and answers on to any agent.
- [x] One chat for every agent: prompts, replies, approvals, threads and results in one window. Tested with a stand-in only.
- [ ] Write to an agent while it is working.
- [x] Plain chats, a secretary that suggests task steps, and a janitor limited to cleanup.
- [x] Widescreen layouts for every page, and a desktop window that remembers its size and place.
- [x] Character options, new projects, and copying in saved Claude Code and Codex chats.
- [x] Ask an agent to design a room style or sky.
- [x] Studio vault split by project, with only a project's own notes given to its agents.
- [x] Test builds page: versions, checks, played marks, and one pull request for a build that works.
- [ ] Validate the Test builds page against a live test branch; tell the person when a new build is ready.
- [x] Playtest reports from each person, side by side.
- [x] Take one update out of the test branch, or go back to an earlier build, and reverse either.
- [x] Save test builds into one folder with a section per game, ready to sync.
- [x] Rules page for shared files in every new studio vault.
- [x] Shared task board with online status, kept in the studio vault. Not yet tried between two real computers.
- [ ] Sharing with a co-developer: his agents in the building, and handoffs.
- [x] Toolbox page: installed add-ons as cards, with where each is used.
- [x] Turn plugins on or off, and skills and connectors in Codex.
- [ ] Turn Claude Code's separate skills and connectors on or off.
- [x] Agents wait in the office for an answer, with answer cards and a reply box.
- [x] Step-by-step guide for every page, and one place to find add-ons, connectors, models and game tools.
- [x] Control panel: model, effort, on or off, a stop point, roles, permissions and projects per agent.
- [x] Rules page: own rules, limits for commands, files and websites, project rule files and the app's own wording.
- [x] List of coding agents that could be added, with setup steps and plan links.
- [x] Studio page: view and compare 3D models, images, audio and video.
- [x] File library in the studio vault, listed for agents and able to supply files to their changes.
- [x] Reviews for library files: approval, license, source, credits, and checks before a game uses them.
- [x] Studio page: make 3D models with Meshy, with the cost shown first.
- [x] Studio page: make images (Codex, Grok, ComfyUI), sound effects, and sound, music and video, with what it uses shown first.
- [ ] Voices, and music without a graphics card. The services for it need an API key.
- [ ] Turn finished videos into OGV for Godot.
- [x] Open installed game tools from projects, Studio files and Settings.
- [ ] Studio page: make images, audio and video with connected tools, with the cost shown first.
- [x] Add-ons in tasks: skills and connectors for Codex, Copilot and Gemini, skills for local models.
- [x] Ollama models on other computers of yours, with the setup steps in the app.
- [ ] Connectors for local models, and add-ons in plain chats.
- [x] Game tools page: website tools inside the window that save into the library, one-press installs, your own programs and websites.
- [x] Connect agents to Graphify, a map of the code.
- [ ] Shared vault plus a vault per project, with read access per agent; talk between projects.
- [x] Show Claude Code, Codex and Copilot sessions started outside BlockDevStudio, without their words.
- [x] The same for Gemini, Grok Build and Cursor.
- [ ] Show Gemini's subagents next to it; its files link them only in the conversation's words.
- [x] Claude: commands and tests, the web, subagents and add-ons, with a live yes or no for each step.
- [x] Pictures and files in tasks and chats.
- [x] Several agents at once, one to twelve.
- [x] Run and test page: play a Godot game, live console, collected errors, its own tests by part or group, exports, and handing an error to an agent.
- [ ] Run and test page, next part: a host and a guest at once for co-op, performance capture, and testing an agent’s copy with the full tests.
- [x] Search across tasks, chats, notes and files from every page.
- [x] Desktop notifications per kind: needs you, failed, finished, chat answers.
- [x] Research page: Steam games, YouTube channels and videos, TikTok videos and accounts, with notes per project.
- [ ] Try the Research page against the real sites.
- [ ] Search inside code files.

## Milestone 4 — distribution
- [x] Desktop app with a Windows installer and import of older data.
- [x] Build and run the desktop app on the owner’s Windows PC.
- [ ] Validate installing it and importing older data there.
- [x] Update button that installs a newer release after a press.
- [ ] Try a real update from one installed version to the next on Windows.
- [ ] Code signing and first-run onboarding.
- [ ] Accessibility and cross-platform UI verification.
- [ ] Trademark/domain clearance before public launch.
- [ ] Optional secure remote access only after threat modeling and authentication.

## Android companion

- [ ] Set up a private `BlockDevStudio-Android` repository for the companion.
- [x] Build the [Android app](android/README.md) as an installable debug APK, pair a real phone and start a task from it.
- [ ] Try approvals, notifications and the four tabs on a real phone.
- [ ] Sign Android builds with one lasting key, so a new one installs over the old one.
- [x] Document the [threat model](docs/Phone%20pairing.md) and implement optional read-only desktop pairing separately from the loopback app on the 0.10.1 baseline.
- [x] Add desktop phone roles, task actions, bound approvals, review diffs, audit and same-network address discovery.
- [ ] Verify Electron encrypted storage and network selection on Windows, and pairing, starting and approving from a real phone.
- [ ] Let the Android app find the PC again from its address broadcast.
- [x] Automatically request an independent check for edits started on Android.
- [x] Tabs on Android for Home, Board, Agents and the PC, with one project at a time. Not yet tried on a phone.
- [ ] Go on with finished work and change board cards from Android.
