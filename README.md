# BlockDevStudio

BlockDevStudio is a local-first Windows app for game developers who work with AI coding agents across several projects. Assign a task, follow the agent through a pixel-art office building, and review its proposed changes before adding them to your project.

## What you can do today

- **Manage projects and tasks.** Add local folders, check Git status, and start a task or save it for later. Tasks and chats share one active slot. Home groups work that needs your attention, running tasks, saved requests, and finished answers.
- **Follow work in the Building.** Each project has its own wing. Answer questions, retry failed tasks, and check usage when providers report it. The desktop app can notify you when an agent needs an answer.
- **Use the Chat room.** Import saved Claude Code and Codex conversations from **Settings > Bring in chats**. Ask the secretary to suggest next steps or the janitor to suggest cleanup. You choose which suggestions to run.
- **Control access.** Choose each agent's roles, permissions, and projects in Settings. Set model, effort, and usage limits where supported. A stop point can only be checked when the provider reports usage.
- **Explore tools.** Toolbox lists installed Claude Code and Codex add-ons. Get more helps you find game tools, connectors, and local models.
- **Share project context.** Browse folders and Obsidian vaults, save answers as notes, and share selected projects' notes and library files with agents. A studio vault combines an `Everyone` folder with project-specific notes. Notes under `Reference` stay out of automatic sharing.
- **Inspect game assets.** Compare GLB models, images, audio, and video in Studio. Open files in supported installed tools or generate a model with the optional Meshy CLI after confirming the price.
- **Check test builds.** With an authenticated GitHub CLI (`gh`), inspect branch checks and record playtest results. For a passing build marked as working, you can confirm opening a pull request for that exact revision. The app leaves merging to you.

### Agent support

| Agent | Available now |
| --- | --- |
| Claude Code and Codex | Chat, read-only reviews, and optional edits in a separate Git worktree |
| Gemini through Antigravity | Project reviews in a temporary copy. Chats cannot link to a project or vault. |
| GitHub Copilot | Read-only reviews and chat. Plain chats have no tools. |
| Ollama | Local prompts and chat using a downloaded model, without file-reading tools |
| Grok Build | Detection and setup only |

**Gemini safety.** Antigravity's plan mode does not prevent writes. For project reviews, Gemini gets a temporary copy of the latest Git commit, excluding uncommitted changes. Your Antigravity settings still apply. Do not configure it to always proceed.

Gemini and Copilot reviews and chats have been tested with stand-ins only. The app blocks tasks when it detects certain API key or provider overrides that could trigger per-use billing. Check your plan's extra usage settings too.

**Edits are off by default.** With **Let it change files** enabled, Claude or Codex works from the project's latest Git commit. Uncommitted changes stay in your working folder. Inspect the diff, request a second review, discard the changes, or add them locally without pushing. Review the code before running a proposed test or launching a game, since these run with your normal computer permissions.

**Add approved changes automatically** is off by default under **Settings > Projects** for each project. Turn it on, then use **Look at changes** to ask a different agent to check the change. Only a standalone **looks good** approves that version. If Node tests or a Godot startup check are detected, run them there too. They must pass. Conflicts or uncommitted work leave the change waiting. Nothing is pushed. Find **Added automatically** on Home and open the task for the maker, checker, time and **Take it back out** while the change is still the latest local commit and unpublished.

### Planned

- Run multiple agents at once and detect overlapping work across branches and pull requests.
- Add read-only tasks for Grok Build and isolated editing for Gemini and Copilot.
- Pair the Android companion with the desktop app using authentication.

## Start the Windows desktop app

### Requirements

- Windows with Node.js 22 or newer and npm for running from source.
- Git for repository tasks. Editing and Gemini project reviews require at least one commit.
- For AI tasks, the official command-line tool for your chosen provider and an eligible account, or Ollama running locally with a downloaded model.

### Install and run from source

1. Clone or extract the repository into its own folder. Open PowerShell in the folder containing `package.json`.
2. Install the locked dependencies and launch the Electron window.

   ```powershell
   npm ci
   npm run desktop
   ```

3. Open **Settings > Agents** to connect a provider. For local use, start Ollama at its default address, `127.0.0.1:11434`. Run `node check-providers.mjs` from the repository root to check discovery. Detection alone does not verify sign-in or billing.
4. Under **Settings > Projects**, add a trusted Git repository. On Home, select the project and agent, leave editing off, and enter a request such as "Summarize how this project starts and where its tests live." Choose **Start**. Open **Guide** for step-by-step help.

The window starts its own local server. Closing it stops the server and any running task. Cloud providers may receive prompts, code, and shared notes. Check your account, billing, and tool permissions before use. Read-only mode does not guarantee that file access is confined to the project. Keep secrets out of prompts.

### Windows installer and browser options

- **Installer.** After `npm ci`, run `npm run dist` on Windows. Run `dist/BlockDevStudio-Setup-<version>.exe` to install. The installer is unsigned, so Windows may show a warning. On first launch you can import projects and tasks from an older source folder.
- **Updates.** When a push to `main` passes tests and the version in `package.json` has no release yet, GitHub Actions builds and publishes the installer. In-app updates require `gh` signed in to an account with access to the private repository. The app verifies the download checksum and backs up local state before installation.
- **Browser.** Run `npm start` from the repository root and open <http://127.0.0.1:4317>, or double-click `Start BlockDevStudio.cmd`. This mode needs no npm dependencies. Set `FORGE_PORT` to change the browser server port. Press Ctrl+C in the terminal to stop it. Keep the server on loopback.

## Android companion

The [Android prototype](android/README.md) shows four bundled sample tasks in a read-only list. It works offline, requests no Android permissions, and has no connection to desktop tasks. The roadmap still lists building and verifying the debug APK as open.

Use JDK 17, Gradle 8.9, Android SDK Platform 35, and Build Tools 34.0.0. Set `ANDROID_HOME` to the SDK directory. From the repository root, run the same lint and debug build as the [Android workflow](.github/workflows/android.yml).

```powershell
cd android
gradle --no-daemon :app:lintDebug :app:assembleDebug
```

The APK is at `app/build/outputs/apk/debug/app-debug.apk` inside `android/`. With an Android 6.0 or newer emulator or test device connected, run `adb install -r app/build/outputs/apk/debug/app-debug.apk` from `android/`. Open the app in airplane mode and check that each task shows a project and status.

## Tests

From the repository root, run the checks used by the [desktop test workflow](.github/workflows/test.yml).

```powershell
node --check server.mjs
node --check public/app.js
npm test
```

The Node.js test suite uses stand-ins for AI providers and creates temporary Git repositories. Have Git available on your PATH. The Android lint check is included in the build above.

<details>
<summary>How to rebuild the Studio 3D viewer bundle</summary>

In an empty build folder, install `three@0.188.0` and `esbuild`. Copy [the viewer entry file](public/vendor/three-entry.txt) there as `entry.js`. Use esbuild to bundle and minify it as an ES module named `three.js` with `--legal-comments=none`. The repository keeps the bundle in `public/vendor/` alongside the [three.js license](public/vendor/three-license.txt).

</details>

## Local data and settings

Source and browser runs share `.forge-data/` in the repository root, which Git ignores. The installed Windows app stores data in `%APPDATA%\BlockDevStudio\data`. Choose **File > Open data folder** to find the active location. Run only one instance per data folder.

Settings, tasks, chats, and logs in `state.json` can include sensitive project content. Keep data and backups out of Git, including any custom location set with `FORGE_DATA_DIR`.

See the [roadmap](ROADMAP.md) for milestones and remaining verification work.
