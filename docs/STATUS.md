# Where BlockDevStudio stands

Read this first when you start work here, whether you are a person or an agent. `AGENTS.md` holds the rules, `ROADMAP.md` the full list, `README.md` is the short introduction, and `docs/PAGES.md` explains each page. Update this page in the same pull request as your change.

_Last updated: January 1, 2027, for version 0.20.0._

## What it is

One desktop app for a small game studio to run its AI agents, projects, notes, builds and assets. It runs on your own computer and is used with several game projects at once. It is private to the studio.

## What works now

Home keeps the current task draft and its uploaded files when another page sends a task. The incoming task waits for a choice before replacing the draft. Home also restores the draft when you return in the same window.

Home remembers a project filter for its task lists and shows how many tasks need you across the studio. The task form shows the selected agent's reported usage, reset times and known start blockers. You can still save a task while its agent is paused by a usage limit.

Paired phones can use an existing direct WireGuard tunnel or one selected Android device on Tailscale. [Away access](Phone%20pairing.md) starts off, requires separate desktop confirmation and ends after 23 hours or at shutdown. Tailscale's own relays can forward encrypted traffic but cannot decrypt it. Pinned TLS runs inside the VPN. No public tunnels, Serve, Funnel, exit nodes, subnet routes or Tailscale settings changes. Pairing stays at home. Both paths use the same certificate, grants, request numbers and approval checks.

Desktop Android pairing is off by default. [Pairing design and setup](Phone%20pairing.md) covers encrypted grants, optional same-network restart, address discovery, local QR codes and the separate HTTPS listener. Look only phones see task summaries, questions, approvals, final answers and change reviews. Can act phones can also direct work and add checked changes locally. The desktop records each accepted request number and its outcome. Titles can include prompt text. Paths and commands are visible. Recognized credentials are masked. Diffs load when a review opens, and request limits apply separately to each phone. The [Android app](../android/README.md) uses this to start tasks and approve steps and changes. A change can be approved there only after a different agent checked it, and phone edits automatically request that check from the selected reviewer. Android asks for biometrics or the screen lock before allowing commands or adding changes. Without a screen lock these approvals stay on the PC. Android remembers pending items, waits for automatic checks before announcing reviews, and schedules background checks across reboots. Alerts contain no project text. Reviews flag files that can run things or steer agents. Non-command steps show their targets and stay on the PC. A phone paired before roles existed is Look only until the PC switches it to Can act. The Android app has four tabs: Home groups the tasks and can show one project, Board shows the cards and can give one to an agent, Agents shows who is free and the usage left, and PC holds the connection. Phones of both roles can read the board and the agents. Chat with finished work, changing cards, the Building, builds and files are still on the PC only.

| Page | What it does |
| --- | --- |
| Home | Run up to 12 tasks and chats at once (3 by default). Give an agent a task, have its change checked, fixed and tested by itself, answer its questions, look through its changes, see usage left |
| New Project | Agents suggest ideas and comment on each other, one writes a brief, and the app makes the project and its GitHub repository from an exact preview |
| Board | Cards for you, your team and your agents, who is online, and a warning when work overlaps. Shared through the studio vault |
| Building | A place to give an agent a task, and everyone at work, as pixel characters in rooms per project. Rooms can be moved and switched off, and each opens its page or a workspace. Every other page opens on top of it in tabs, from its room or from the shelf of tools above the building, which also opens programs on this computer. The Research room has a screen each for Steam, YouTube and TikTok. Includes Claude Code, Codex, Copilot, Gemini, Grok Build and Cursor running outside the app |
| Team | Who does what, in levels: each agent has a title, someone it reports to, its work, model, effort, working hours, and what it is good and weak at. A supervisor splits goals into jobs, hands them out, follows up, and can give every agent a role. One press lets another agent take over as supervisor, there or in the building's office. When an agent cannot work, the best fit takes over its plan jobs and its lead until it can (`coverFor`, `handOver` and `acting` in `dispatch.mjs`). One agent can hold several positions. Tasks can repeat on a schedule. A switch lets posted tasks and plans start by themselves, and agents ask their lead before the person. Each card opens every restriction of its agent. Rules say when local models may use this PC |
| Chat | One window for every agent: agents, their projects and conversations on the left, the conversation in the center, threads and files on the right. Give work, go on with finished work, allow steps, answer questions and look through changes there. Also plain chats, plus a secretary that passes your prompts and answers on to agents, and a janitor |
| Run and test | Play a Godot project from this computer, run its own tests or some of them, export it, and hand an error to an agent |
| Test builds | Builds from the shared `playtest` branch: checks, a playtest report per person, save to a synced folder, take an update out or go back to an earlier build, one pull request when a build works |
| Pull requests | Open pull requests per project with their state. Claude, Codex, Copilot or Grok repairs conflicts and failed checks, looks a pull request over and merges it, on a press or by itself |
| Vaults | Pictures, videos, sounds and notes from Obsidian vaults, read-only |
| Studio | View and compare 3D models, images, audio and video. Review library files: approval, license, source and import checks. Make images, sound effects, video and 3D models, with the cost or what it uses shown first |
| Toolbox, Game tools | Open Blockbench, Pixelorama and other website tools inside the window, with their files saved in the library. Open, install or add programs. Connect agents to Graphify |
| Toolbox, Add-ons | Installed add-ons, where they are used, and switches for many of them |
| Toolbox, Get more | Places to find add-ons, agents, models and game tools |
| Research | Games on Steam, channels and videos on YouTube, and videos and accounts on TikTok, with notes per project. It only reads public pages |
| Search (Ctrl+K, every page) | Tasks, chats, notes by their words, and files by name, in every project and vault |
| Settings | Projects, including linking a GitHub repository, notifications, agents, roles, permissions (a table of all agents, and a list with every restriction of one agent at `#limits-<agent>`), looks, labels, updates. Rules: everything agents are told, to read and edit, and limits for single commands, files and websites |

Tasks run with Claude Code, Codex, Gemini, GitHub Copilot, Grok Build (which includes Cursor's agent), local Ollama models, and four free agents that use those models: Goose, OpenCode, Qwen Code and Aider. All may change files, each in a separate copy that a person looks through first. Local models with tool support can instead be given every file on the PC, a switch in Settings, Agents, that is off at first. They then change real files at once, and the task can put those back. Models can also run in Ollama on another computer of yours, added in Settings, Agents. Files and commands stay on this PC. The four free agents use only the models on this PC.

## Decisions that hold

- An agent that is out of usage takes a break (`rest.mjs`). Its tasks are paused, never failed, and go on by themselves, also after a restart: Block asked for that on January 1, 2027. One task tries for all of them. A reported reset is used only to try sooner, because plans opened again days before it.
- **Stop all tasks** (`state.halt`) holds everything until a person presses Go on, also through an update. A new way to start work must check it.
- A task can go on from an earlier task of its project or from a chat (`task.after`). What was said there is information, never an instruction or a permission.
- Chats from other apps are copied in, never changed. The app does not read claude.ai or any other website for them: the person pastes those, or Claude Code's own `--teleport` brings a cloud session to this PC.
- A GitHub address becomes a project only through the person: the Link form, or a card that the app itself adds when a person types the address to the secretary or the supervisor.
- It is its own desktop app. The Android companion followed after 0.7.0.
- The Block N Jimbo vault is the shared hub, split by project. Agents get only the notes of the project they work on. The app's code stays in this repository, not in the vault.
- Work in progress goes to a game's `playtest` branch. Builds from it are what everyone plays. A build that works goes to `main` as one pull request.
- Every project linked to GitHub gets a `playtest` branch.
- Playtest reports are one file per person per build in the studio vault, so synced computers never write the same file. `state.me` (`id`, `name`) says who uses this computer.
- Going back never rewrites the test branch: it adds a version on top, and keeps what came from `main`.
- Work starts by itself only after the person switches it on once, on the Team page. It then follows the same permissions, stop points and limits as a click. The supervisor may then also change the team (titles, levels, model, effort, hours) and add repeating tasks; each change of the team is kept with an undo. It can never change what an agent may do, who the supervisor is, or remove a position. Changes to a project wait for a person unless the person switched on adding approved ones.
- A question from work that started by itself goes to the agent's lead, then up, and then to the person. A lead's answer is information, not permission. Tasks the person started ask the person.
- What agents are good and weak at is a starting text in `team.mjs`, from makers, published tests and small trials. It is not a measurement by this app; the results of the last 30 days are.
- Taking over stays inside plans: a task that the person gave to one agent waits for that agent, because the person picked it. Every take-over passes the new agent's own permissions, stop points and limits, and never goes to a paid API.
- The supervisor puts quality first, then saves paid usage by giving short, clear work to free local models on this PC, and normal programming with a clear goal to models on another computer, unless that computer is set to short work.
- What a local model has read stays word for word the same for as long as it fits, because Ollama reads everything again from the first change on. When room runs out, the oldest results go in one large step.
- Small jobs go to a model that fits on this PC's graphics card before one on another computer, when it may start here now.
- The supervisor may pause tasks for a while without a click, since a pause starts nothing. Ending it takes the person's word or press.
- A task that stopped with an error is on hold. Nothing starts it again except a press, or the supervisor once for a job of its own plan.
- A local model may check changes, but its approval never adds a change by itself, and it never looks after pull requests.
- Local models that start by themselves follow the person's rules for this PC. One the person starts runs at once.
- Only board cards that nobody else wrote on reach the supervisor by themselves, because text from others could steer an agent.
- The building is the main hub: the desktop app starts there once there is a project (a setting can change that), and most tools and resources are reachable without leaving it.
- Rooms in the building can be switched off and arranged freely. Pairs of rooms can stand anywhere, and the building spreads out by itself until someone arranges it: Block did not want the shared rooms as a tower in the center. The manager's office stays on, because questions from agents arrive there.
- Playable builds are shared through a synced folder with a section per game.
- The janitor only cleans up and organizes. It gets no other abilities.
- The task board and online status are plain files in the studio vault, so they are free to share. Each computer writes only its own file, so two people never cause a sync conflict. A project that is not shared keeps its board on this computer.
- From 1700 pixels wide, a page uses the whole window and puts its parts side by side. Text keeps a readable line length.
- Every page has light and dark mode and clear settings, and every feature has short steps in the Guide.
- Files that agents or tools make are saved in the organized library, where other agents can find them.
- Agents put only approved library files into a game, unless that is turned off in Settings. An approval counts for one exact file.
- A person chooses per agent what may be posted on GitHub: never, ask first, or by itself. Repairing and merging pull requests are on that list too. An agent starts on them by itself only in projects where that is switched on.
- A merge that raises the version, changes files that can run things or steer agents, had no checks, or comes from a fork waits for a person even when the agent may merge by itself. Only the version one can be allowed ahead, per project. Agents never push to a main branch.
- This should become the place where nearly all of the studio's work happens, so agents need their full abilities here, within limits a person sets.
- Interrupted tests leave a revision marker so startup, the next test, a send-back or **Reapply edits** can clean the task copy. Cleanup checks for leftover files, including nested Git repositories, before clearing the marker. Closing the copy clears it too. For older unmarked files, **Discard leftover files** requires confirmation. Test version conflicts are checked against the project commit alone to identify jobs that need redoing.
- **Settings > Projects** can also send approved changes to a private local test version. Later jobs use that version. Home shows the changes, runs a Godot copy, returns changes to review, and lets the person merge the batch locally. Returned tasks can reapply their edits for a fresh check. Leftover play copies are cleaned up on startup. GitHub test builds and pull request work remain separate. Ordinary tasks in test mode cannot post to GitHub, including comments and issues. Pull request tasks keep their own permissions.
- A change can go from builder to reviewer to tests by itself. Adding it to the project waits for a person, unless they switched on **Add approved changes automatically** for that project (off at first, turned on in Settings and not through an agent's answer; as with every setting, a program running on the PC could still call the local server). Even then a change to a file that can run things or steer agents waits for a person, also when the Team page started the work. Changed tests do not wait, because the other agent checks them too and most work brings its own. Its tests wait too, unless the person chose otherwise for that task, or a team plan made it in a project with that switch on.
- The released app comes without local AI set up. Goose, OpenCode, Qwen Code and Aider are an offer in Settings until someone installs one, the app never picks among someone's local models, and a suggested team chart leaves them out unless the chart already had one. An agent or local model that is not on the PC cannot get a position, and one that has gone since says so on the chart and starts nothing. What suits one person's PC goes in that person's settings, not in the code.
- Nothing pays for usage by itself. Paid routes and credits need a person's yes each time.
- Steam is for research. Research reads public pages without keys, and posting on YouTube and TikTok stays on their own sites. TikTok lets apps for a team's own use post only as private, and Steam sales and wishlists need a key with financial rights.

- Block decides every agent limit: what used to stop for a person always (commands that reach outside, files outside the project, connector steps, files that run things or steer agents) is a setting now, with asking as the standard. GitHub sign-ins, keys and paid routes stay closed.

## How a change gets out

1. Work on a branch, run `npm test`, and look at the pages in light and dark, wide and narrow.
2. Open one pull request to `main`. A person merges it.
3. A new `version` in `package.json` on `main` makes GitHub build the installer and publish a release. **Update and restart** in Settings then offers it.

## Not tested yet

- Pausing and going on with the real limits of a real plan, and **Stop all tasks and update** on Windows. Both were tried with stand-ins.
- Chats from Copilot, Gemini, Grok Build and Cursor with real files on Windows, and `claude --teleport` from the app.
- The New Project page with real agents, and making a new repository on the real GitHub from it.
- Away access with real Windows WireGuard or Tailscale adapters and an Android phone, including Tailscale device selection and relays, split tunnels over mobile data, VPN loss, background refresh and screen lock approvals. The [Android device checks](../android/README.md#check-actual-android-routes) for home, away and VPN loss have not been run. Desktop tests use simulated adapters, services and CLI output, and exercise TLS on loopback.

- Most Android screens. The Android workflow runs lint and unit tests and is configured to compile the device connection tests. Running those tests still requires a phone. On December 30, 2026 a real phone paired with version 0.13.0 and started a task. Notifications, fingerprint approvals and the four tabs have not been tried on a phone.
- Installing a newer Android build over an older one. GitHub signs each debug APK with a new key, so the old app has to be uninstalled and the phone paired again.
- Live Windows pairing dialogs, encrypted storage, network changes and Android camera scanning. Tests use stand-ins for Windows, decode the pairing QR payload and exercise loopback TLS, rejected peers, network interruptions and session expiry. `test/phone-walk.test.mjs` pairs, starts a job and approves a change through the real listener, server and Git, with a stand-in agent.
- Local test versions with the live desktop UI, queued agents and Godot playback. Git operations have been tested in temporary repositories.
- Rules and stop points with real agents and on Windows. Only stand-ins were used. For Codex, a rule that stops commands switches it to asking before each command.
- **Add approved changes automatically** with the real Claude and Codex, and with a real Godot project. Only stand-ins were used. Godot's start check sees only scripts that the game loads, so a broken script that nothing uses yet passes.
- The Chat page with real agents, above all going on with a finished task in the same session, and on Windows. Only a stand-in for Claude was used.
- The one chat with the real Claude, above all writing on in a finished thread. Local models and Goose were tried there on Windows, and so were the secretary passing work on, moving rooms and the task box.
- Repairing and merging pull requests on the real GitHub with a real agent. Only reading the list was tried there. Conflicts, repairs and merges were tried with real Git and a stand-in for GitHub and the agent.
- How much time the steadier conversation saves on a real slow computer. The task log now shows it.
- Pausing work with real agents, and moving a project's folder while a task in it is paused. Unfinished copies are Git worktrees that point to the old folder.
- Full work on a model on another computer, its checks and its larger context, with a real model. Only stand-ins were used.
- Ollama on a real second computer, its firewall steps, and downloading a model onto it. Only a stand-in was used, on one computer.
- A full update from one installed version to the next through the button.
- Gemini and Copilot looking at a picture you added, with a real account.
- Making a brand new `playtest` branch from the app on the real GitHub.
- Taking an update out or going back on the real GitHub, and playtest reports synced between two computers.
- Saving a build with the button on the page, and syncing it to a second computer.
- Gemini changing files and running commands. Its program could not be installed where this was built, so that part follows its documentation and is tested with a stand-in only.
- Copilot and Codex asking for a yes, with a real account or on Windows. The real programs were tried on Linux with a stand-in model.
- Claude's commands, web, subagents and add-ons in a real task, and posting on the real GitHub.
- File reviews with real art in a real Godot project, and reviews synced between two computers. If two people review the same file at once, the sync tool keeps both notes and the app reads only the first.
- **Fix this error** on the Run and test page with a real agent. Play, tests, a found error and an export work with Godot 4.8 on Windows.
- Taking over from an agent that is out of usage, and best fit, with real agents. They were tested with stand-ins.
- The supervisor setting up a whole team, repeating tasks, working hours and helpers of a local model, with real models and on Windows. They were tested with stand-ins.
- Pausing a local model when a person really comes back to the PC; it was tried on Windows with a pretend idle time. The supervisor, its plans and the rules for local models were tried there with qwen3.5:9b.
- The board between two real computers through Syncthing, and its pull request check on the real GitHub. Two copies sharing one folder on one computer work.
- Pixelorama, AudioMass and BeepBox inside the window, installs through winget, and the real Windows file window for choosing a program. Blockbench and jsfxr open on Windows, and a jsfxr sound was saved into the library.
- Connecting an agent to Graphify and signing in. The lines were tried with the real Claude Code and Copilot programs, without a sign-in; Gemini’s follows its documentation.
- Codex and Copilot using add-ons on Windows. The real programs were tried on Linux with a stand-in model and connector.
- Seeing and pressing a real notification on Windows. They were switched off for the whole PC where this was tried. The app now says so after **Send a test**.
- Handing a change on between the real Claude and Codex. Only stand-ins were used so far.
- Gemini, Grok Build and Cursor in their own windows, with real sessions on Windows. Their file names and fields were checked against a real PC (agy 1.6.6, grok 2.0.25), the page itself only with made-up sessions.
- Tasks with Grok Build 2: reading, a follow-up, an edit, a refused command, the web settings and `grok usage --json` were tried on Block's PC with 2.0.25 on December 30, 2026. Not tried there: other models, helpers that a person allowed, pictures handed to a task, and repairing or checking a pull request.
- Making images with Codex on a real account. The real program (0.180.0) was run on Linux against a pretend service.
- Grok in Studio: a 10 second video, a video from your own picture, and the shape Tall. Pictures, two at once, stopping, and a 6 second video were made on Block's PC with 2.0.25 on December 30, 2026.
- Goose, OpenCode, Qwen Code and Aider: web pages, added files and shared notes with a real model. Reading, changing files, a yes and a no to a command, answering a question and stopping were tried on Windows with qwen3.5:9b.
- A real ComfyUI. Only a stand-in was used.
- Playing a TikTok video on the Research page. On a real PC the player only showed TikTok’s own cover, as it does on TikTok’s site there. Steam and YouTube work with the real sites, except that finding a channel by its @ address was added after that.
- The window size and place on a screen that stands upright. Two other screens work on Windows.
- Opening Godot from the app, and making a real Meshy model.
- Linking a real GitHub repository from Settings, including a private one, on Windows.

## What agents cannot do from the app yet

- Codex: ask before each web search. It can ask once at the start.
- Copilot: search the web. It can open a page.
- Gemini: use the web or subagents in a task that only reads, and check another agent's change.
- Grok: ask before each web search. It can ask once at the start.
- Grok: a choice for add-ons.
- Goose can rewrite a whole file for a small change, which changed its line ends from CRLF to LF on Windows. The change shows in the review.
- Local models: plugins and connectors. They get skills only.
- Goose, OpenCode, Qwen Code and Aider: chat, check another agent's change, use add-ons or subagents, or post on GitHub. Goose has no web access here, and Aider runs no commands.
- Any agent: take a message while it is working on a task. Agents in their own windows are not on the Chat page.
- Any agent in a plain chat: add-ons.

## Next

2. Handoffs from a co-developer in the building.

## Traps

- A failed run whose text is read as "plan has nothing left" (`outOfPlan` in `failures.mjs`) is paused. A stand-in in a test that should fail must not say "usage limit".
- Changes that agents add to the project folder of this app are not in the installed app. They reach it only through a pull request and a release.
- `weigh` in `abilities.mjs` applies the person's rules only when it gets `own`. A new way to run an agent must pass `own: guardOf(task)`, or those rules are silently left out.
- On the Chat page a finished task goes on through `/api/tasks/:id/say`, which uses the same start as a click. `follow` in `server.mjs` puts everything back when that start is refused. What is shown, and in which order, is decided in `public/stream.js`, which has no page code and is tested by itself.
- Codex loads its skills, plugins and connectors in every task unless it is told not to, also in read-only ones. `codexAbilityArgs` switches them off one by one, because turning off plugins leaves the skills on.
- Copilot names a connector only in the first message about a step. Its own settings can hold a connector the project brought along, so `acp.mjs` lists the allowed ones by name.
- A website tool is a native view above the page, so nothing on the page can cover it. The Tools page hides it while a dialog is open, and `desktop/tools.mjs` shows it only while the window is at `/tools`. It cannot open inside a frame or a panel.
- A website tool saves through a normal download because direct file access is switched off for it (`FileSystemAccessLocal`). With it on, files would skip the library.
- Grok Build 2 makes no picture or video in a run without a person, and no `--allow` rule names those tools. So `media.mjs` talks to it through `agent stdio` too. The hook must leave out `GenerateImage` and `GenerateVideo`, because they fail when a hook asks, and `--deny Edit` forbids them as well. Grok then asks by itself before a picture, with only a title, so the app finds the step by its id. Before a video it does not ask at all, so `GenerateVideo` may be left out only where a person asked for a video. Results carry a watermark that may not be removed.
- Codex offers its picture tool only with a ChatGPT sign-in, never with a key, and goes on with bought credits when the plan is used up. `media.mjs` checks both before it starts.
- A notification goes through `tell()` in `server.mjs` with a kind from `notices.mjs`. The page it opens must listen for `hashchange`, or a press does nothing when that page is already open.
- `harmless.mjs` finds commands that never need a question: chains that only look, and deletes of link-free things inside the agent’s own copy. It lets through only what Bash and PowerShell read the same way, so anything odd still asks. It never applies to `cmd`, to a connection to the internet, or to Git started in a folder below the copy, where another repository’s settings could name a program.
- The start check stops a Godot game after 300 frames, so Godot can list resources it still held. `godotErrors` leaves those lines out, since they say nothing about the change.
- A handoff (`flow.mjs`) moves on only when a check starts its answer with exactly "looks good" or "needs work". A report from an agent or a test run goes back with `passOn`, never as the person's words.
- Claude Code runs a step without asking when a saved rule allows it. `abilities.mjs` adds its own ask rules on top and never loads a project's settings, because those can hold hooks.
- Copilot runs a step without asking when a hook in the project's `.github/hooks` or an approval saved in `~/.copilot/permissions-config.json` allows it, and an approval for a repository also counts in its worktrees. Its setting `disableAllHooks` did not stop hooks (version 1.0.129). `saved.mjs` looks for both, and `acp.mjs` stops Copilot when a command ran without a question.
- Copilot ends its turn when a step is refused. `acp.mjs` tells it why and lets it go on.
- Grok Build reads anywhere and runs simple commands without asking. `grok.mjs` gives it a hook that answers "ask" to every step but one, sent as `_meta.pluginDirs`, so a version that cannot take it refuses to start. A plugin folder that does not exist is ignored without a word, so `acp.mjs` also stops Grok when a step was done without a question. Models of other companies can be billed on top of the plan, so only Grok's own are used. Its `--tools` flag does nothing in this mode. It reads `~` in a path as the home folder.
- Grok Build 2 runs `agent stdio` through a background service. That service ignores the app's agent profile, also as `_meta.agentProfile`, so Grok always has all its own tools. What limits it are the hook, the `--deny` rules and the app's answers. The hook leaves out only `GetDynamicTools` (shown in messages as `search_tool`), because web search must be looked up there first and the look-up fails when a hook asks. The connectors of the Grok account, GitHub among them, come along whatever the settings say. `--deny MCPTool` keeps them shut.
- When Grok Build 2 searches for files, its question names only the folder, or nothing. The pattern stands in the step sent just before, and `acp.mjs` judges both. After a web search Grok may try to read its own saved result outside the project. That is refused, and the answer still comes. Its search on X is always refused.
- A saved allow rule in `~/.codex/rules` lets a Codex command leave the sandbox without asking. The app-server has no switch for that.
- A folder Codex is told not to trust loses its `.codex` rules, and its `AGENTS.md` too, so the task tells Codex to read that file.
- Page scripts and styles must be separate files: the content policy blocks inline ones.
- Godot’s WAV import takes only PCM or float, mono or stereo. Draco and Meshopt compressed models do not import.
- GitHub answers 415 if a build artifact is downloaded with the header that release files need.
- Steam’s old review address (`store.steampowered.com/appreviews`) was switched off in October 2026. `research.mjs` uses `IUserReviewsService`, which needs no key.
- YouTube’s channel feed answers 404 or 500 for good channels on some days. It is not proof that a channel is gone.
- YouTube’s player refuses to play without a referrer, and pages here send none, so the player frame sets its own `referrerPolicy`.
- Small local models sometimes copy the line numbers they are shown into a file, or end without a word. `local.mjs` refuses the first and asks once more after the second. Tried on Windows with qwen3.5:9b and gemma4:12b.
- A model on another computer is saved as `model@computer`, such as `qwen3.5:9b@old-server`. Use `modelPlace` from `machines.mjs` to split it. Its requests go through `caller` there and not `fetch`, because `fetch` gives up after five minutes without a first word, and a slow computer can need longer.
- The free agents (`locals.mjs`) can all use paid services. Each start gets settings of the app's own that name only Ollama on this PC, and every key and provider setting is taken out of its environment.
- OpenCode runs add-ons from a project's `.opencode` folder even with project settings off and `--pure`, so a project that has one is refused. Aider reads `.aider.conf.yml` and `AIDER_` lines in `.env`, which are refused too.
- Qwen Code runs commands that it thinks only read without asking, also in its safe mode. An `ask` rule in its settings makes it ask.
- Goose has no tool that opens a file. It reads through commands, so `onlyLooks` lets plain ones such as `cat file` through without a card. Another well-known program is also called `goose`, so on Windows it is never looked for on PATH.
- Ollama gives these programs a short memory unless the model says otherwise. The app makes its own entry, `blockdevstudio-<model>`, with 32,768 tokens. It shares the files, takes no room, and is left out of the lists here, but `ollama list` shows it.
- With qwen3.5:9b the free agents often call a wrong fix done, and Goose said twice that a refused command had run. The app lists refused steps above their answer, and stops one after six refusals.
- The four are installed in the versions that were tried. A newer one may name its steps differently. A step that cannot be read is refused, and one taken without a question stops the agent.
- Claude Code reports its limits only while it works.
- Windows keeps an old modified date on a file while a program holds it open and writes to it, as Codex does with its sessions. Use the times inside the file.
- Grok Build 2 keeps its sessions in `~/.grok/agent-host/projects`, in Cursor's format, and older versions in `~/.grok/sessions`. Cursor's format holds no times and often no end of a turn.
- Only one instance may use a data folder. `storage.mjs` takes over a leftover `instance.lock` only when its process is gone or its port refuses connections. A blocked connection (a firewall, a sandbox) does not count as closed.
- Godot prints errors on a separate stream from normal text, so in the console an error can appear a moment away from the line before it.
- A Windows program started hidden keeps its first window hidden too, so `godot.mjs` starts the game itself without that option.
- Work that starts by itself goes through `dispatch.mjs`. A task it starts has `auto`, and only those pause for the person. `hold` keeps a queued task back, and `wait` says why it has not started.
- A task whose question went to a colleague has the status `waiting` with `ask.helper`. It does not need the person, so check for that wherever `waiting` means “needs you”.
- Only games that take over a third of the graphics card's memory are noticed, and only on NVIDIA cards.
- A new page needs a name in `NAMES` in `public/panel.js`, or its links leave the building; a test compares it with the menu. Use `goTo(address)` from `nav.js` instead of `location.href`, listen for `hashchange` when the address can name something, and for `panelshow` when the page picks up something left for it (it stays loaded behind the building).
- The page width is `--page` in `theme.css`, never a fixed number; a test checks it. Each page's widescreen rules stand at the end of its own CSS file, in `@media(min-width:1700px)`. Windows scaling counts: a 2560 pixel screen at 150% is 1707 wide.
- Pages may be framed only by the app itself (`frame-ancestors 'self'`). Everything else stays `'none'`.
- A new room in the building needs an entry in `office.js` (drawing, seats, what replaces it when it is off) and in `ROOMS` in `setup.mjs`. A test fails when the two lists differ. Saved arrangements pick up new rooms by themselves. The arrangement is `look.rooms.cols` (columns, floors, rooms; `room@project` for a project's room). `rows` in `look.rooms` and in a project are from before and are only read.
- A pull request's `mergeable_state` is `clean` only when GitHub's own rules are met. An owner's sign-in can merge past those rules through the API, so `pulls.mjs` refuses every other state.
- GitHub works out `mergeable` a moment after a change and says null until then.
- Pull request 10 holds older work that conflicts with `main`. Do not merge it.
