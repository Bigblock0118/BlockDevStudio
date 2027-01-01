# BlockDevStudio

BlockDevStudio is a local-first Windows app for game developers who work with AI coding agents across several projects. Assign a task, follow the agent through a pixel-art office building, and review its proposed changes.

## What you can do today

New here, or an agent starting work? Read [where it stands](docs/STATUS.md) first. [Every page in detail](docs/PAGES.md) explains each part.

- **Manage projects and tasks.** Add local folders, start a task or save it for later, and let up to twelve agents work at once. Home shows what needs you, what runs and what is finished.
- **Work from the Building.** Give tasks there, watch agents in rooms you can arrange, and open the other pages on top of it.
- **Lead a team.** The Team page shows your agents in levels, with a supervisor that gives them roles, plans and hands out jobs. Tasks can repeat on a schedule. Work starts by itself only after you switch that on.
- **Use one Chat for every agent.** Talk to agents, answer questions, allow steps and look through changes in one window. It also has the secretary and the janitor.
- **Control access.** Choose each agent's roles, permissions, projects, models and limits in Settings, and what each may post on GitHub. Read and edit every rule agents get, and allow or forbid single commands, files and websites.
- **Share the work.** A board, notes and files can be shared through an Obsidian vault, with each project's agents getting only that project's notes.
- **Make and check assets.** View 3D models, images, audio and video, review library files, and make new ones with the cost shown first.
- **Test and ship.** Play and test Godot projects, collect playtest reports, and look after builds and pull requests.
- **Find things.** Ctrl+K searches tasks, chats, notes and file names in every project and vault.

### Agent support

Tasks run with Claude Code, Codex, Gemini, GitHub Copilot, Grok Build (which includes Cursor's agent), local Ollama models, and four free agents that use those models: Goose, OpenCode, Qwen Code and Aider. [Where it stands](docs/STATUS.md) lists what has not been tried with real accounts yet.

The app does not start a cloud agent when it finds an API key or another provider in the settings that could cost money per use. Check your plan's extra usage settings too.

**Edits are off by default.** With **Let it change files** on, an agent works in a separate copy of the project's latest commit. Look through the change, have another agent check it, throw it away, or add it on this computer without pushing. Local models can instead be given every file on the PC, a separate switch that is off at first. Look through code before you run its tests or start a game, since these run with your normal computer permissions.

Under **Settings > Projects > Add approved changes automatically**, choose **Wait for me** (default), **Add to test version**, or **Add to project** (kept for projects with the old switch on). With either automatic option, a change by Claude or Codex goes in by itself after the other one approves that exact version and any Node tests or Godot start check passed. Changes to files that can run things or steer agents, and anything else, keep waiting for you. Nothing is pushed.

With **Add to test version**, later jobs use the local test changes. Under **Home > Projects**, see who made and checked each one, play a Godot copy, or return a change to review. Remove later changes based on it first. Open each returned task and choose **Reapply edits** to check its own changes again without restoring earlier work. New project commits sync before jobs, play and promotion. Conflicts stop the operation. Choose **Move all to project** on a clean working tree to merge locally. The shared GitHub **Test builds** page is separate. Ordinary tasks in test mode cannot post to GitHub, including comments and issues. Pull request tasks keep their own permissions.

### Planned

- Try approvals and notifications of the Android app on a real phone.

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
4. Under **Settings > Projects**, add a trusted Git repository, or link one from GitHub. On Home, select the project and agent, leave editing off, and enter a request such as "Summarize how this project starts and where its tests live." Choose **Start**. Open **Guide** for step-by-step help. If the studio vault is already there, linking also makes that project's notes folder and library.

The window starts its own local server. Closing it stops the server and any running task. Cloud providers may receive prompts, code, and shared notes. Check your account, billing, and tool permissions before use. Read-only mode does not guarantee that file access is confined to the project. Keep secrets out of prompts.

### Windows installer and browser options

- **Installer.** After `npm ci`, run `npm run dist` on Windows. Run `dist/BlockDevStudio-Setup-<version>.exe` to install. The installer is unsigned, so Windows may show a warning. On first launch you can import projects and tasks from an older source folder.
- **Updates.** When a push to `main` passes tests and the version in `package.json` has no release yet, GitHub Actions builds and publishes the installer. In-app updates require `gh` signed in to an account with access to the private repository. The app verifies the download checksum and backs up local state before installation.
- **Browser.** Run `npm start` from the repository root and open <http://127.0.0.1:4317>, or double-click `Start BlockDevStudio.cmd`. This mode needs no npm dependencies. Set `FORGE_PORT` to change the browser server port. Press Ctrl+C in the terminal to stop it. Keep the server on loopback.

## Android companion

Desktop pairing starts off. In **Settings > General > Android pairing**, choose a trusted Private home network and confirm access. Choose **Look only** or **Can act** for each phone. Both see questions, commands, final answers, review diffs, board cards, and the agents with the usage left. Titles may include the first line of a prompt. Pairings are encrypted locally. Automatic restart on that network is optional. Never forward the port. See the [pairing protocol](docs/Phone%20pairing.md) or run `node --test test/phone.test.mjs test/phone-actions.test.mjs test/phone-server.test.mjs test/phone-walk.test.mjs` with loopback access.

The [Android app](android/README.md) pairs with the desktop and shows its tasks, board and agents. A **Can act** phone also starts tasks, answers questions, allows or refuses steps and approves checked changes. It needs Android 10 or newer.

Use JDK 17, Gradle 8.9, Android SDK Platform 35, and Build Tools 34.0.0. Set `ANDROID_HOME` to the SDK directory. From the repository root, run the same lint, tests and debug build as the [Android workflow](.github/workflows/android.yml).

```powershell
cd android
gradle --no-daemon :app:lintDebug :app:testDebugUnitTest :app:assembleDebug
```

The APK is at `app/build/outputs/apk/debug/app-debug.apk` inside `android/`. With an Android 10 or newer test device connected, run `adb install -r app/build/outputs/apk/debug/app-debug.apk` from `android/`. Then follow the checks in the [Android guide](android/README.md).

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
