# Every page of BlockDevStudio, in detail

The [README](../README.md) is the short version, and [where it stands](STATUS.md) says what is built and what is not tested. This page explains each part.

## Desktop app

The desktop app is the same hub in its own window. It starts the local server itself and stops it, with any running agent, when you close it. The first start offers to copy your projects and tasks from an older BlockDevStudio folder; the old copy is not changed. Its data is then kept in `%APPDATA%\BlockDevStudio\data`.

The window first opens over most of your screen and later where and how you closed it. On a widescreen (1700 pixels or wider, after Windows scaling) every page uses the full width: the building fits the height of the window with your agents, limits and tokens beside it, the home page shows the task form, tasks and projects side by side, and the console stands beside the test results.

While you are elsewhere, Windows shows a notification when an agent needs you, when a task fails or finishes, and when a chat has an answer. Press one to open it. Settings, General switches each kind on or off and sends a test.

## Search

**Search** at the top of every page, or Ctrl+K, looks through task requests and answers, chats, the words in notes, and file names, in every project and vault. Files in the library are also found by their description. It runs on your computer, keeps what it read in memory only, and leaves out hidden folders and `node_modules`.

To build the installer on Windows:

```
npm ci
npm run dist
```

It lands in `dist`. It is not code-signed, so Windows SmartScreen warns the first time you run it. `npm run desktop` opens the app without installing it and uses the same `.forge-data` folder as the browser version, so run one of them at a time.

**Updates.** When `main` gets a new version number and its tests pass, GitHub Actions builds the installer and publishes it as a release in this private repository. **Settings, About** shows a newer version and what changed. **Update and restart** downloads it with the GitHub CLI and your own sign-in, compares it with the checksum GitHub gives, saves a copy of your data in `backups`, and runs the installer. It waits while an agent works. Raise `version` in `package.json` for each version you want to publish. The installer is not code-signed.

The window shows only BlockDevStudio's own pages. Other https links open in your normal browser, pages have no access to Electron or Node, and all permission requests are refused. The npm version of Codex still needs Node.js installed.

## What is working

- Register multiple local folders and inspect Git branch / working-tree status.
- Detect Codex, Claude, Antigravity, GitHub Copilot and Grok Build executables. Detection is not authentication verification. Cursor's command line agent is now part of Grok Build, so one card covers both. The generic agent executable is not treated as Grok Build.
- Choose a model, an effort and a stop point for each agent, switch it off, and set its roles, permissions and projects under Settings. The server enforces them, not only the page.
- Chat with Claude, Codex, Gemini, Copilot, Grok or a local model. In a chat Copilot gets no tools, and Gemini works in an empty folder of its own and cannot be pointed at a project.
- Discover locally listed Ollama models at 127.0.0.1:11434; cloud/remote-looking model names are excluded. Local models use 32K context, or more when the model was set up in Ollama with a larger `num_ctx`. Those with tool support read the project, change files in a separate copy and run a fixed list of programs with your approval. Settings, Agents can give them every file on the PC instead. Changes are then real at once, and the task can put them back, except what a command changed. Keys, sign-ins and the app’s own data stay closed.
- Use Ollama on your other computers: Settings, Agents, **Models on your other computers** has the steps, including `OLLAMA_HOST`. Only addresses on a home or private network (and Tailscale) are accepted, over http. Only the model runs there; files and commands stay on this PC. What the model reads is sent to that computer without encryption, and Ollama has no password, so use only a network you trust. Every file on this PC is a separate switch for each computer, off at first. **Work its models get** says what the team gives them. With **Any work that fits**, the standard, they get features, fixes, tests, reading and checks like any other agent, may take up to 200 steps per task, and can go on with a change another agent had to leave. With **Only short and simple work** they are treated like the small models on this PC. Models on one computer take turns. They have no web access and no GitHub access.
- Launch an explicit Codex read-only audit with no automatic approval, stream its execution-event summary, and store assistant output.
- Launch Claude Code plan-mode reviews with a first-party subscription preflight, read-only tool allowlist, and structured result. No raw auth or stderr data is retained.
- Queue, cancel, delete and persist tasks. One active task total to limit contention.
- Host exclusively on loopback with host/origin checks and a per-process request token.

The launcher accepts native CLI executables or the official Codex npm JavaScript entrypoint, invoked through the current Node executable with a fixed argument array. Windows .cmd/.bat wrappers are never executed. Automatic Windows discovery checks the confirmed Claude, Antigravity and standalone Copilot locations plus the standard Codex installation and npm directories before or alongside PATH. It does not change PATH or sign-in settings. This release uses your actual existing Codex configuration, does **not** change it, and does not infer or enforce subscription billing versus API billing. Verify routing and account settings before every first run. Read-only is the requested Codex sandbox; verify its support on your platform. Existing Codex configuration and tools can have additional capabilities, so review those settings before using it on sensitive projects. Never enter secrets into prompts.

## Home page

If a card or another page sends a task while you have words or files in the Home form, the incoming task waits above the prompt. Finish the current draft, dismiss the incoming task, or open it and confirm replacement. Each task starts with its own attachments. Home remembers the draft within the current window, including files that finished uploading.
Describe a task, pick a project and an agent, then choose **Start** or **Save for later**. By default, up to three agents work at the same time. In **Settings, General**, you can choose a limit from one to twelve. A task started when every place is taken waits its turn. After a restart, nothing starts by itself, except tasks that were paused because their agent was out of usage. Below are the tasks that need you, the ones running, and finished answers. Every page has the same menu at the top.

Use **Filter tasks by project** to narrow the task lists. Home remembers the filter and keeps the studio-wide **Needs you** count visible while filtered. Press that count to return to all projects. Beside the form controls, the selected agent's usage shows the last reported reading and when its limits reset. If a stop point pauses starts, you can still save the task.

**On hold** on the home page lists the tasks that stopped with an error. None of them starts again by itself. **Try again** starts one, and **Dismiss** puts it away. The supervisor may try a failed job of its own plan once more, and after a second failure it waits for you. Repeating work whose last run stopped is on hold too.

**When an agent is out of usage**, its tasks are paused and not failed. The task that ran into the limit keeps what it did, and everything else waiting for that agent waits with it. One task tries again after 15 minutes, then half an hour, then every hour, or as soon as the plan says it resets. When that one works, the others follow. This also holds after a restart. **Try now** tries at once. A stop point you set pauses tasks in the same way. Looking after pull requests, plans and posted tasks start nothing for an agent that is out.

**Stop all tasks**, next to **Working now**, ends every run, keeps the work so far, and starts nothing until you press **Go on**, also after a restart or an update. Tasks, chats, brainstorms and test runs all count. Settings, About has **Stop all tasks and update**, which does the same first and then installs the new version.

**Go on from** gives a new task an earlier task or a chat as background. The agent gets what was asked and answered there, up to 24,000 characters, marked as information and not as an instruction. A task keeps to its own project. A chat without a project can be used anywhere.

## New Project page

**New Project** in the menu plans a game with several agents before anything exists. Write an idea or pick a saved chat, tick the agents and choose who writes the brief. Each agent first suggests its own direction without seeing the others, then comments on all of them, and the writer turns it into a brief with a name, a pitch, a first milestone and first jobs. You can edit the brief, or comment and let them go over it again. Agents only think here: they get no files, no commands and no GitHub.

Then you fill in the form for the project. The preview lists the folder, the files, the repository with its owner and visibility, the branches, the notes folder and the board cards. **Create** makes exactly that preview, and a changed one has to be looked at again. The app does this, never an agent. A step that was interrupted goes on where it stopped and makes nothing twice. A folder or repository that this session did not make is never taken over. Sessions are kept until you delete them, and deleting one leaves its project alone.

## Board
**Board** (http://127.0.0.1:4317/board) is one list of work across your projects: backlog, working on it, in review, playtesting, done. A card has a person, priority, date, files and systems it touches, a branch or pull request, what it waits for, comments and history. **Give it to an agent** opens the home page with the task filled in, and the card moves along when the agent starts.
- **Sharing.** A project under **Shared notes** keeps its board in the studio vault (`Projects/<game>/Board`). Whoever syncs that vault sees the same board. Other projects keep theirs in the data folder. The project needs the same name on both computers.
- **No sync conflicts.** Each computer writes only its own file there, and the newest change to each field counts. A copy of your own file is kept in the data folder.
- **Overlaps.** A card warns when another card in progress, an agent's change, someone's unsaved changes or an open pull request touches the same files. Pull requests are read with the GitHub CLI, at most every five minutes and the 25 newest. If GitHub cannot be read, the page says so. A warning never blocks anything.
- **Who is online.** After you gave your name, the open app writes `Everyone/Team/<id>.json` when something changed, and otherwise every five minutes: your name, the titles of your agents' tasks in shared projects, and names of changed files there. Never file contents. Someone whose PC stopped without closing the app shows as online for up to 12 minutes. Turn it off in **Settings, General**.

## Research
**Research** (http://127.0.0.1:4317/research) keeps games, channels and videos to learn from in one list, each with a note and a project. It reads public pages only, with no key and no sign-in, and never posts anything.
- **Steam**: search the store, then follow a game's price, reviews and players right now. **Ask an agent** fills in a task with those numbers and your note. Steam's store search and store details are not officially documented and allow about 200 looks in five minutes, so answers are used again for ten minutes. If one stops working, the page says so.
- **YouTube**: newest videos of a channel from its public feed, which fails on some days, and single videos in YouTube's own player. Searching opens YouTube in your browser, because searching from an app needs a key.
- **TikTok**: videos in TikTok's own player, and links to accounts.
- **Not here on purpose**: Steam sales and wishlists need a publisher key with financial rights. TikTok lets apps for one team's own use post only as private. The page links to Steamworks, YouTube Studio and TikTok for those.
- A picture or player loads from Steam, YouTube or TikTok directly, so those sites see your internet address. A player loads only after you press **Play**.

## Guide and Get more
**Guide** (http://127.0.0.1:4317/guide) has numbered steps for every part, with a button to the right place. **How this works** on each page opens its steps. When you change a page, change its steps in `public/guide.js`; a test checks that every link in it leads somewhere.

**Get more** (http://127.0.0.1:4317/more) is where to look for:
- **Game tools**: a short list with links to official pages. The list is in `public/more.js`.
- **Plugins**: read from the lists Claude Code saved on this computer. It shows the line to paste; the app installs nothing.
- **Connectors**: searches the public MCP registry when you press Search, and sends only your words. Anyone can list a connector there, so check the maker. A line to paste appears only when the address is plain and needs no key.
- **Models**: downloads a model into Ollama on this computer after you confirm. Cloud models are refused.

**Posting on GitHub.** An agent never gets GitHub access. It ends its answer with what it wants to post, and the app posts it with your GitHub CLI sign-in, or asks first. **Settings, Roles and permissions** has a choice for each agent and kind: never, ask me (the standard), or by itself. Kinds are its change on a branch of its own (`agents/...`), a pull request, its change merged into the shared test branch, a comment, and a new issue. Only agents that can change files have the first three. A change that touches files which run things or steer agents, holds something like a key, or is too long to check waits for you (Settings, Rules can lift the first of these). Mentions are switched off, and each text says which agent wrote it. Pushing to the main branch, force-pushing and deleting are not possible from here. Repairing and merging pull requests are two more choices in the same table, and are started from the **Pull requests** page.

**Rules** (Settings, Rules).
- **Your own rules** go to every agent, or to the ones and the project you pick, at the start of each new task and chat.
- **Commands, files and websites**: never, ask every time, or without asking. Never wins over ask, and ask over without asking. An allowance covers only plain commands that begin with those words, with nothing hidden in them and no file with keys named. Never and ask catch the usual ways to write a command, but a script can hide one. Codex runs a few commands that only read without asking anyone, so a rule for those does not reach it. For Codex, an allowed command may also leave its sandbox.
- A closed file that changed anyway, for example through a command, is put back when the agent is done. A pull request repair that touched one is not sent. A file you want to be asked about is never added or posted by itself. Aider and Codex can change such a file in their copy without a question first.
- **Wait for me when a file can run things or steer agents** is on at first. Off, such changes are added, tested, posted and merged like others where you allowed that. Files that look like keys still wait.
- **Files in your projects**: AGENTS.md, CLAUDE.md and similar files, and the vault's shared rules. The app refuses to save over a newer version. **Save it in Git** commits only that file.
- **The app's own rules** can be read and rewritten. A few stay fixed because the app reads the answer by them. Changing words changes what agents are told, not what the app allows.

**Every restriction of one agent** (Settings, Roles and permissions, pick the agent under Show; or All restrictions on its card). Each restriction has its own switch or choice, what you changed is marked, and what an agent's program cannot do or what stays locked is listed with the reason. Your own rules that reach the agent can be switched off for it alone. One button puts everything back to the standard. `public/limits.js` holds the rows for this list and the table. Another page can show the list with `Limits.list(box,{call,agent}).show()` and `limits.css`.

**When it stops for you** (Settings, Roles and permissions) sets, per agent, what happens with commands that reach outside, install or delete, with reading files outside the project, and with connector steps. Ask me is the standard. GitHub stays closed, and steps that name a file with keys or sign-ins still ask.

**What Claude may do while it works.** Settings, Roles and permissions has a choice for each kind of step: never, ask me, or by itself. Ask me is the standard, except for subagents.
- **Commands and tests**: only in a task that may change files, in its own copy. They run as you, without a sandbox. Commands that reach outside the copy, install something or are hard to undo ask, except deleting files inside the copy itself, unless you choose otherwise under **When it stops for you**. That list catches the usual ones, not everything. With **By itself**, commands that only look around do not ask either, also several in a row, and also when Codex wants to run them outside its sandbox.
- **The web**, **subagents**, and **your skills, plugins and connectors**. With the last one on, your own Claude Code setup loads, including its hooks. A project's own Claude Code settings never load. Each connector step asks at least once in a task, unless you choose otherwise.
- A waiting step shows on the home page and in the building. Stopping the task counts as no. Permission rules you saved in Claude Code do not skip this.
- Commands cannot use your GitHub sign-in, and GitHub connectors can only read. Posting goes through the choices above.
- A task does not start with add-ons on if your Claude Code settings name a key or another provider.

**What Codex, Copilot, Gemini and Grok may do while they work.** The same table has a column for each. **Your skills, plugins and connectors** works for all of them except Grok, and each uses the ones of its own program:
- **Codex** loads its own skills, plugins and connectors. *Ask me* asks before each connector step, *By itself* only before ones that change something, and *Never* switches them off for the task.
- **Copilot** can use your skills, and the connectors you added yourself. Its built-in GitHub and computer control ones stay off, and so do the ones a project brings along.
- **Gemini** asks before each connector step. That part follows its documentation and has not run with the real program.
- **Local models** get your skills only. The app hands them the instructions; they have no plugins or connectors.
- **Local models in Ollama have subagents through this app.** A model can send up to eight helpers per task. A helper is the same model with a fresh memory. It only reads, sends no helpers of its own, and follows the same rules. Helpers take turns, because they share one graphics card. Goose, OpenCode, Qwen Code and Aider get none, because the app cannot hold theirs to your limits.
- Plain chats use no add-ons.

For the rest:
- **Codex** keeps its own sandbox: commands can write only in its copy and have no internet. *By itself* is its standard for commands, and it asks you before one leaves the sandbox. With *Ask me* it asks before every command that does more than look. It cannot ask before each web search, so its web access starts as *Never*, and *Ask at the start* asks once per task.
- **Copilot** asks before each command and each web page. Commands run as you, without a sandbox. It opens pages but has no search. Its subagents are asked about once, at the start.
- **Gemini** works this way only in a task that may change files, with its own sandbox on. A task that only reads stays as it was, without commands, web or subagents. This has not been run with the real program yet.
- **Grok** asks before each command. Commands run as you, without a sandbox. It cannot ask before each web search, so its web access starts as *Never*, and *Ask at the start* asks once per task.
- If steps are already allowed for good in the agent's own program, they would run without asking here. The app shows them to you before a task that changes files starts. Codex's rules also count in its read-only tasks, where they are not shown.
- Copilot and Gemini do not change files in a project that brings its own hooks for them, because a hook can answer in your place.
- Copilot needs its own sign-in (`copilot login`). A sign-in that comes only from the GitHub CLI does not count, since agents get no access to that.

Claude tasks do not load a project's `CLAUDE.md` by themselves, so each task tells Claude to read `CLAUDE.md` and `AGENTS.md` first.

## Grok Build and Cursor

Cursor's command line agent is now part of Grok Build. Sign in with either account under **Settings, Agents**.

- By itself, Grok reads files and runs simple commands without asking. The app gives it a small hook, kept in its data folder, that makes it ask before every step. The app then allows the step, refuses it, or shows it to you. If a step was done without a question, Grok is stopped and the task fails.
- A task that only reads gets a temporary copy of your last saved version. A task that changes files gets its own copy, like the other agents. A check of another agent's change, and a chat about a project, look at the files where they are.
- A step that needs your yes is refused in a chat, because chats have no place to ask.
- Connectors of your Grok account, such as GitHub, stay shut in the app.
- It does not work in a project that has its own hooks in `.grok/hooks`.
- Pictures and videos made with Grok in Studio follow the same limit and stop point.
- It uses Grok's own models only. Models of other companies can be billed on top of the plan, so they are refused.
- It runs only on your plan. It does not start with `XAI_API_KEY` or another key set, or once the plan's limit is used up, or when Grok does not say how much is left. **Usage left** shows the limit. If paid use past the limit is switched on in your account, a task that is already running can still pass the limit. The app says so there.

## Pictures and files
**+ Add pictures or files** is on the home page, in every chat, where you answer an agent, and where you send a change back. You can also paste a picture, or drop files on the text box. Pictures show as small previews. Click one to see it larger. Up to 10 files of 25 MB each.
- They are copied into the data folder (`files`), given only to the agent of that task or chat, and deleted with it. What the agent looks at goes to its maker, like the rest of the task.
- In a task, Claude, Codex, Copilot and Grok open them there, and Gemini gets them in its temporary copy, or opens them there when it may change files. An agent that changes files can also put them into its copy of the project, and you see that with its other changes.
- In a plain chat, text files go into the message, and the agent gets the pictures. A local model has to be one that can see.

## Letting an agent change files
Turn on **Let it change files** on the home page before you start a Claude or Codex task. It is off for every new task.
- The agent works in its own copy (a Git worktree in the data folder). Your unsaved changes are not in that copy.
- Claude can also run commands there, each with your yes unless you chose otherwise. Codex uses its `workspace-write` sandbox with network access off.
- When it is done, look through each changed file. You can send it back with a note, have the other agent check it, try it, add it to your project, or throw it away.
- **Then hand it on by itself** sends the change to another agent when it is made. If that agent says it needs work, its report goes back to the author, up to the number of times you chose. When the check is good, the project's tests run after your yes, by themselves, or not at all, as you chose. Tests run the changed code on your computer without a sandbox. Even when set to run by themselves they wait for you if the change holds a file that can run things or steer agents. The handoff stops and asks you when the report is unclear, when the author changes nothing more, or when a step fails. It never adds a change to your project, and after a restart it waits until you start it again.
- **Add approved changes automatically** under **Settings, Projects** starts at **Wait for me**. Choose **Add to test version** or **Add to project** to have a change by Claude or Codex added locally once the other one checked that exact version and answered only "looks good". A project with Node tests or a Godot project also needs that check to pass. A handoff adds at its end. A file that can run things or steer agents (such as `AGENTS.md`, `.mcp.json`, `package.json` or a build script), a key file or something like a key, unsaved work in the direct destination, a conflict, an unclear answer or a handoff you stopped leaves the change waiting, with the reason. Nothing is pushed, and **Take it back out** works while it is the newest change. Work that the Team page starts follows the same rule, and the tests in its plans then run by themselves. Godot's start check sees only scripts that the game loads. An agent's answer cannot change this choice.
- **Home, Projects** shows local test changes. Later jobs start with these changes and the latest compatible project commits. Play a Godot copy, take a change out to review it again (later jobs based on it must come out first), or move everything to the clean project branch. This does not use the shared Test builds page. Ordinary tasks in test mode cannot post to GitHub, including comments and issues. Pull request tasks keep their own permissions.
- **Add** merges exactly the version you looked at into your current branch on this computer. Conflicts are found before any file is touched. Nothing is pushed.
- Trying it runs the changed code on your computer with your normal rights, outside any sandbox, so look through the changes first.

## Settings

Open **Settings** in the menu, or http://127.0.0.1:4317/settings. It has one part each for general choices, projects, agents, shared notes, tests and builds, building style, characters, bringing in chats, and your data.

Every page has a light and a dark mode. It follows your computer until you choose one, in Settings or with the button in the menu. All colors live in `public/theme.css`.

- **New project**: give a name and a place. It makes the folder with a README and starts Git, without a commit.
- **Link a GitHub repository**: give `owner/name` or a plain GitHub address, and a folder to clone into. The app uses Git and your existing Git sign-in. It does not keep a key or a sign-in from the address. A project from GitHub can also get the shared `playtest` branch, as below. If the studio vault is already there, linking also makes `Projects/<name>` and its library.
- **Projects**: pick a folder (desktop app), paste a path, or add one of the projects found on this computer: Git folders, and Godot, Unity, Unreal and GameMaker folders that are not in Git yet. Agents need Git, so those get a **Start using Git** button, which changes no files. It looks next to the folders Claude Code and Codex already use and in common places such as Documents. Several copies of one repository are grouped, newest first. **Change folder** points a project at another copy and keeps its tasks. Removing a project never touches its folder.
- **Agents**: each card shows whether the agent is connected. **Install** and **Sign in** open a visible terminal with the official command, and the card updates by itself. Sign-in status comes from the official CLIs; account details are not kept. An agent that uses an API key is marked as not using your subscription.
- **Bring in your chats**: lists conversations saved by Claude Code, Codex, Copilot, Gemini, Grok Build and Cursor in your home folder and copies one to Chat. The original is only read. When you carry on, the copied words are sent to the agent as a new conversation.
  A Cursor chat goes on with Claude or the first agent that is ready, because Cursor cannot chat here. What the app ran itself is left out. A conversation from a website or the cloud can be pasted in as text. A Claude Code cloud session can be moved here with `claude --teleport`, which opens in a terminal in the folder of its project. It needs a clean folder, the same repository and a pushed branch. Project threads on claude.ai have no such link, so paste those.
- **Connect to GitHub**, on a project's card, adds the address of a repository to a project that has none. It changes nothing on GitHub and never replaces an address. A card also says when its folder is gone.
- **Characters**: change the manager (name, skin, hair, beard, glasses, hat, outfit, colors, desk and chair), the secretary, the janitor, and each agent's color and head.
- **Your own designs**: describe a room style or a sky, and Claude, Codex or a local model draws it. A design is only a name, colors and rectangles. You see it before you keep it.
- **Room labels**: every room has a standard name until you type your own, for the whole building or for one project. Clear the box to go back.
- **Arrange rooms** (on the building page): drag pairs of rooms, single rooms or a whole project to any floor of any column, or beside the building for a new column, and switch rooms off. **Spread out** makes the building wide and low by itself, and **Tower in the middle** stacks the shared rooms with the projects beside them. Work of a room that is off happens in another room. Your office always stays on, because agents wait there for answers.
- **Building style**: seven room styles for each project and your office, four layouts per project, project order, and the sky outside.

## When a task fails

A failed task says why in plain words when the agent gave a known reason: signed out, a model it cannot use, a setting it does not accept, or no connection. Keys and email addresses are taken out of saved logs. This catches common forms, not every secret, so do not paste passwords into tasks. An answer that was cut off counts as failed.

## Free agents on your PC

Goose, OpenCode, Qwen Code and Aider are open coding agents. Here they work with the models in Ollama on this PC and cost nothing.

1. Install Ollama and download a model that can use tools under **Get more**, **Models**.
2. Open **Settings**, **Agents**, then **Add a free agent**, and choose **Install**. None is set up before that.
3. Choose a model on the card, then pick the agent on the home page.

- They read a temporary copy of your last saved version, or change files in a separate copy that you look through first.
- **Goose, OpenCode and Qwen Code** ask before a command, unless you choose otherwise. Plain looks at files inside the project need no yes. OpenCode and Qwen Code can open web pages, which you can switch off.
- **Aider** runs no commands and has no web access. It opens only files inside the project.
- All four can use paid services when you run them yourself. BlockDevStudio starts them with its own settings, which name only Ollama on this PC, and passes no key or saved setting along. Your own setup of these programs is not changed.
- A project with an `.opencode` folder cannot be used with OpenCode here, and one with Aider settings not with Aider, because the program would follow them before the app is asked.
- They do not chat, check other agents' changes or post on GitHub.
- `gpt-oss:20b` needs more memory than a 12 GB graphics card has, so it runs partly on the processor and is slower there.

## Gemini and Copilot

Both can take tasks that read a project and report back. They cannot change files here or answer in plain chats yet.

- **Copilot** gets three tools: view, grep and glob. Writing, commands, web addresses and connectors are off.
- **Gemini** runs in Antigravity's plan mode with its sandbox. Plan mode is not a hard lock, so the app also gives it a temporary copy of your last saved version, and removes the copy when the task ends. Unsaved changes are not in it. It cannot list files itself, so its instructions include the file names. Rules in your own Antigravity settings still apply, so do not set it to always proceed.
- Both use your own plan. If a key or another provider is set in the environment (for example `GEMINI_API_KEY` or `COPILOT_PROVIDER_BASE_URL`), the task does not start. Extra use beyond a plan follows the budget in your Google or GitHub account, which the app cannot see.
- Copilot has no command that only reports its sign-in, so Settings shows it as installed, not connected.

## Live agents page

Open **Live agents** in the sidebar, or http://127.0.0.1:4317/live. The page is one building:

- **Secretary and janitor**: click one to talk. See below.
- **Shared rooms**: a chat room, a vault, a studio meeting room, a 3D workshop, an art room, a sound room, a screening room, a Research room and a Shipping room around your office. The three screens in the Research room open Steam, YouTube and TikTok. Agents go to the workshop, art, sound or screening room when they read or write that kind of file, and to Shipping when a command pushes or opens a pull request. Click a room with an underlined name to open its page. The file room in a project's wing opens that project in the Studio. Work, Meeting, Break, the studio meeting room and your office open a workspace on the page: who is there, what they do, what is next, and buttons for the next step. Nothing sends agents to the vault or studio meeting room yet.
- **What should an agent do?** at the top gives an agent a task without leaving the building: project, agent, files, and whether it may change files. **Give an agent a task** in a work room picks that project. **More choices** takes your words to the Tasks page.
- **The shelf** above the building has every tool: tasks, the board, chat, 3D models, pictures, sounds, videos, run and test, test builds, search, vaults, research, add-ons, settings and the guide. **On this computer** opens the game programs you have installed.
- **Pages open on top of the building**, each in its own tab. Closing the panel keeps them, with what you typed. **Open full page**, the menu at the top, or Ctrl and a click leave the building. The Planning room opens the board, the Test lab opens Run and test, and the Tool room opens the Toolbox.
- The desktop app starts here once you have a project. Change it in **Settings**, **General**, **Open the app in**.
- **Your office and waiting area**. An agent that asks you a question or fails sits here. Click it to open its chat bubble: pick an answer card or write your own, and the agent carries on. A failed agent offers **Try again** or **Dismiss**, and leaves after a day.
- **Rooms for each project** under its name, with a file room (reading), a work room (thinking, writing, running commands), a meeting room (questions and talking to subagents; queued tasks are notes on its board) and a break room (finished in the last ten minutes).
- **Subagents** are smaller versions of their main agent and walk back to it to report. Claude tasks started here currently have no access to subagents, so expect them only from Codex.

**How questions work**: Codex and Claude are told to end with one question when only you can decide something. The task then stops, so it uses nothing while it waits, and your answer resumes the same conversation with the same read-only limits. If every place is taken, your answer is sent when an agent ends. After a restart, questions are still there but nothing resumes until you answer. Resuming needs the conversation saved by the CLI, so Claude tasks started here now appear in Claude Code's own history on this computer, as Codex tasks already did. Ollama tasks cannot ask.

**Agents outside the app**: Claude Code, Codex, Copilot, Gemini (Antigravity), Grok Build and Cursor sessions that you run in their own windows show up with a dashed name tag. The page looks at the session files these tools save in your home folder, at most every five seconds and only while it is open. It takes the folder, branch, time, kind of step and the name of a file being opened, never words or commands, and keeps this in memory. A session belongs to a project when its folder is inside the project, a worktree of it, another copy of the same GitHub repository, or in a folder named after the project; the rest are listed under **Other folders**. Ten quiet minutes send an agent to the break room and an hour removes it. One that finished its turn leaves after fifteen minutes. A permission question inside those programs is not written to the files, so it looks like work. Cursor and Grok Build often do not write down that a turn ended, so they count as finished after a minute of silence. They name a project's folder only with dashes for all other signs, so the page looks for the folder on your disk that fits. Gemini does not always write down its folder. A session whose folder cannot be found is left out. Gemini's subagents are not shown next to it. They can be watched here, not controlled. Turn it off in **Settings, General**.

**Your character** sits at the desk while you use the computer. On Windows, a small PowerShell process reads how many seconds have passed since the last keyboard or mouse input, only while the page is open. It does not read keys, windows or apps. Under five minutes counts as here. Elsewhere, or if that is blocked, only activity on the page counts.

**Out of usage**: when Codex or Claude reports a used-up limit, the page shows a red banner with the time it is back, its last failed task's agent turns gray in the break room, and the dashboard connection says "Out of usage". Claude reports limits only during a task, so the app learns this only from a task run here.

**Subscription limits** come from the official CLIs. Codex is asked through its app server, at most every five minutes while the page is open, which starts no conversation. Claude Code reports limits only while a task runs, and not always with a percentage. Only percentages and reset times are kept, in memory. **Tokens used here** adds up what Claude, Codex and Ollama report for tasks started in BlockDevStudio.

One task runs at a time, so for now at most one main agent is working. Current activity is kept in memory only.

## Chat

One window for every agent (http://127.0.0.1:4317/chats). It uses the same tasks, permissions, stop points and limits as the rest of the app.

- **Left**: every agent with its projects and its own conversations, and the office people. A number says how many things need you, a green dot that something is running.
- **Center**: what you asked, what agents answered, and what they need: a yes or no to a step, an answer to a question, a look at a change, or a post for GitHub. The box below gives an agent new work in a project, or just talks.
- **Right**: threads, one for each piece of work, and the files and results that came out of them. In a thread, your message goes on with that work, in the same session of the agent.

Limits: you cannot write to an agent while it works. A thread is closed for new messages once its change was added, thrown away or sent. Agents running in their own windows are not in it. It was tested with a stand-in for Claude, not with real agents or on Windows.

## Plain chats, secretary and janitor

All three are conversations with Claude, Codex or a local model, and they share the one-at-a-time queue with tasks.

- **Plain chats** (**+ New conversation** in Chat): no project. They run in an empty folder. Claude gets no tools; Codex keeps its read-only sandbox, which can still read files on this computer. You can also start a chat about one project or vault, which the agent can read.
- **Secretary**: gets project and vault names, task titles, statuses, questions and usage with each message, not prompts, answers or paths. It also gets the list of agents and models that may take tasks. It passes your prompt on to any of them, also for work that changes files in a copy, and your answer to an agent that waits for one. It can suggest running, retrying, stopping or dismissing a task too. **Start right away when I name the agent** (off at first) sends what you told it to pass on without a click, but only if your last message names that agent. The same permission, stop point and limit checks apply. Work that changes your real files at once always waits for a click.
- **Janitor**: can only suggest putting away finished tasks, moving files to another folder, or moving files to a bin folder. In a project it refuses files that Git tracks. It refuses moves that would break links in a vault. It never deletes or overwrites, and each step has **Undo**.

Suggestions are cards. The app checks each one against that role's fixed list, drops anything else, and runs it only after your click. The janitor's bin is a hidden `.blockdev-bin` folder in the same place; empty it yourself when you are sure.

## Team page

The team and its levels, a supervisor, repeating tasks, and a switch that lets work start by itself (http://127.0.0.1:4317/team). The Guide has the steps.

- **Who does what**: each position has a title, an agent or model, an effort, someone it reports to, the kinds of work it is for, and optionally projects and working hours. **Suggest a team** fills in a first version from the agents you have. Drag a card onto another to change who it reports to, or use the form.
- **Good at and weak at** start from what makers and published tests say, and from how each agent works here. You can rewrite them. Results of the last 30 days stand beside them, per project.
- **The supervisor** splits a goal into jobs, picks who does each, and sets the order, the time, and a model and effort for one job. It can also give every agent that is ready a role, and add repeating tasks. It cannot remove a position, replace its own agent or change what an agent may do. While it is out of usage, its stand-in supervises.
- **Who directs the work** lists every agent that may supervise, with whether it has usage left. One press gives it the supervisor's seat. The chart, the plans and the conversation stay, a message that got no answer is asked again, and swapping back brings back the model and effort that agent had there. The office in the building has the same list. Only a person can swap; the supervisor cannot.
- **When an agent cannot work** (out of usage, at your stop point, not here or not allowed), the agent that fits best takes its jobs until it can work again. The one you chose as its stand-in goes first. A job that was cut off halfway goes on in the same copy with the new agent, and a check goes to an agent that did not make the change. A local model can check too, but what it approved is never added by itself. When the supervisor is the one that is out, its stand-in directs the work, then a lead, and a free local model last. The card says who covers for whom. Working hours and the rules for local models are waiting, not absence, so nobody takes over then. Tasks you gave to one agent yourself wait for it, and so does a change that was sent back to its author. Switch it off under **More settings**.
- **Best fit** is the kind of work a position is for, its results in that project, how much it has in hand and its cost. The supervisor weighs these for each job and can leave the choice to the app.
- **Several roles**: one agent can hold several positions, each with its own title, work, model and effort. Open its card and choose **Give it another role**. The supervisor can add roles too.
- **Work starts by itself** is off until you switch it on. Then posted tasks, plans and repeating tasks begin when their agent is free, and the supervisor's steps need no click. Its changes to the team are listed with **Undo**. An agent with a question asks its lead first, then the next one up, and a lead passes on what only you can decide. Permissions, stop points and usage limits still apply, and changes to a project still wait for you.
- **Speed of local models**: every task starts a fresh conversation, and small jobs go first to a model that fits on this PC's graphics card, when it may start now. The task's log says how long a model took to read and write and how much Ollama still had in memory (Ollama 0.33.3 or newer). A step that took long to read gets its own line. Few tokens in memory there means that it had to read everything again.
- **Pause work**, for all projects or one, is for times when agents should keep their hands off, such as while you move files. Use the Team page, or tell the supervisor, for example "pause work on Goblinworks, I am moving its files". Agents stop at once and keep what they did. Nothing starts there until the pause ends, also after a restart, and then each task goes on where it was and is told to look at the files again. A pause suits moving files inside a project. To move the project's own folder, finish its open work first. Conversations keep working. The supervisor ends a pause only when you say so. While work does not start by itself, you press its step to end it.
- **Repeating tasks** run only while work starts by itself. A missed run is caught up within twelve hours, and one is skipped while the last is still open.
- **See what it may do**, on each card, opens every restriction of that agent with its switches. They belong to the agent, not to the position.
- **More settings**: work that starts by itself with a local model can wait until you are away, for set hours, or for a game to stop using the graphics card. A local model you start yourself runs at once.

Limits: only NVIDIA cards are read, and only programs that take over a third of the card's memory are noticed. Working hours count only for work that starts by itself. This was tested with stand-in programs, not with real models or on Windows.

## Vaults page

Open **Vaults**, or http://127.0.0.1:4317/vault, to browse the pictures, videos, notes and sounds in an Obsidian vault or any folder. Search, filter by type or folder, and open notes with working links. Hidden folders are left out, nothing is written, pictures from the web are not loaded, and canvases and bases are not shown.

### Studio vault
A new studio vault starts with `Everyone/Rules for shared files.md`: where things go, how to name them, and what never belongs there. Every agent that gets notes gets this page. Edit it as you like; the app never replaces it.

Notes in a folder named `Reference` are for people, and ones in `Archive` are out of date: the app hands neither to agents. One vault can be the studio vault, shared by several projects. It has an `Everyone` folder and a folder per project under `Projects`. Choose the projects that share it on the Vaults page. A task or a project chat is then given the notes in `Everyone` and in its own project's folder, up to about 40,000 characters, with the most related notes first. The task shows which notes it was given. This decides what an agent is handed; it does not stop a read-only agent from opening other files on the computer. A finished answer can be kept as a new note, and existing notes are never replaced.

## Pull requests page
Lists the open pull requests of a project (the 30 oldest) with their state: ready, conflicts, checks failed, checks running, draft, or not allowed yet. Claude looks after them unless you choose Codex, Copilot or Grok.

- **Repair.** The agent works in a separate copy of the pull request's branch. For conflicts, the newest main version is merged into that copy first and the agent solves what clashes. For failed checks it gets the end of what each one printed. The repair is added to the branch with a normal push, never a forced one. It is not sent while conflicts are left, or when someone changed the pull request in the meantime.
- **Merge.** The agent first looks the pull request over in a copy it only reads. Only a clear "looks good" leads to a merge, and only of exactly the version it looked at. Every check must have passed and GitHub must allow it. The app never goes around a branch rule, also when your sign-in could.
- **Never, Ask me, By itself.** Both have this choice per agent in **Settings, Roles and permissions**, with **Ask me** as the standard.
- **Let it start by itself.** Off at first, per project. While the app is open it looks every five minutes. Each version is looked over once and repaired at most twice in a row. After that it is your turn. When a try stops with an error, that pull request is on hold: nothing starts on it again until you start it here or press **Try again** on the task. After three errors in a row the agent takes no new pull request by itself until one works.
- **Always yours.** Pull requests that raise the version number (which can publish a release, as it does for this repository), change files that can run things or steer agents, change too many files to check, or had no checks wait for your press. You can allow the version ones per project, and the files that run things in Settings, Rules. Agents leave alone what comes from a fork, a shared test build, a draft, and anything marked "do not merge" or "on hold".

## Test builds page
Watches a shared test branch (`playtest` unless changed) of a project hosted on GitHub. It lists each tested version, its updates and who added them, its check results and its download. Reading uses the official GitHub CLI (`gh`) with its own sign-in.

For a build that passed its checks and was marked as working, **Open one pull request** shows the text first. After you confirm, it creates a `test-build/...` branch at exactly that version and opens one pull request. Nothing is merged. If someone else reported a problem in that build, the text says so before you go on.

**Playtest reports.** Each person writes their own report for a build: whether it works, how each thing to test went, and a note. The page shows one column per tester. When the project shares notes, reports are kept in the studio vault under `Projects/<project>/Playtests`, one file per person per build, so two synced computers never write the same file. Your name is asked for once and can be changed in **Settings, General**. The list of things to test is under **Branches, checks and what to test**, and in `What to test.md` beside the reports. Agents are not handed these files. The older `Test builds.md` list is no longer added to.

**Going back.** **Take out** removes one update from the test branch and keeps everything else. **Go back to this build** removes every update after a build. **Put back** or **Undo** reverses either one. Each asks first, then adds one new version to the test branch with Git and your own sign-in: nothing is erased or force-pushed, the main branch is not touched, and what came from the main version always stays. If newer updates changed the same places, nothing happens and the files are named. This needs Git 2.40 or newer. Merging a taken-out branch again does not bring its update back, so use **Put back**, and do that before the test build goes to the main branch, because the page lists only what is not on main yet.

**Making the branch.** Adding a project from GitHub also makes `playtest` from the newest main version, unless you untick that in **Settings, Projects**. **Make the test branch** on this page does it for a project you already have. An existing branch is never changed. The project's GitHub checks must run on `playtest` too, or its builds show as not tested.

**Test builds folder.** Choose a folder, and **Save to Test builds** downloads a passed build, compares it with GitHub's checksum and unpacks it into a section for that game, in a folder named by date and version. A Stone and Embers build takes about 1.4 GB unpacked. Sync the folder with a program such as Syncthing to share playable builds. It must be outside every Git project. If Syncthing is used, ignore `.saving-*`, the short-lived folder of a build that is still being unpacked.

## Run and test page
For a Godot project on this computer: play it, run its own tests, and export it. The app uses the Godot program from **Settings, Game tools**, and shows what it prints as it happens. Errors are collected with their file, line and calls, and the same error is counted instead of repeated.

- **Tests** are the files in `tests` or `test` that end in `_test` or `_check` (or start with `test_`): scenes, and scripts that extend `SceneTree`. A test file that takes `--shard=I/N` with a `SHARD_STARTS` list runs part by part. One that takes `--only=NAME,NAME` can run single groups of checks, and what failed can be run again alone. A test passes only if Godot ends normally, no check failed, no script error came up and at least one check ran.
- **Fix this error** gives the error, its calls, the version and the end of the output to the agent you pick, as a normal task that changes a separate copy. **Only find the cause** changes nothing.
- **Export** uses the project's own export settings and saves into the app's data folder under `exports`. The newest three of each are kept. Godot's export templates must be installed.

Play and tests run on the project as it is, with unsaved changes. Before tests, Godot refreshes its import files, as opening the project does. One thing runs per project at a time, and each test may take 25 minutes. Keys and tokens in the environment are not handed to the game. The output stays in memory until the next run or until the app closes.

## File library

Every project that shares notes has a `Library` folder in the studio vault, and `Everyone` has one for all of them. Each holds `Models`, `Pictures`, `Sounds`, `Videos`, `Documents` and `Other`. Add files on the Studio page, or save there from any program. An added file gets a note beside it (`barrel.glb.md`) with what it is, what made it and when. Nothing is ever replaced.

Each file also has a review under its preview: its license, where it came from, who to credit, and a result (needs a look, approved, works in the game, needs changes, do not use). It is kept in the properties of the note beside the file, with a `## Reviews` history, so it syncs with the vault and shows in Obsidian. An approval needs a license and counts for that exact file: if the file changes, it has to be approved again. The checks only read the file. They cover whether Godot can import the type, damaged or wrongly named files, model compression and missing parts, triangles, texture size, WAV and OGG kinds, duplicates, and where a project already has the same file. A problem never blocks a person, but the button then says **Approve anyway**.

By default an agent can bring only approved files into a project. **Settings**, **Shared notes** turns that off. Files marked as not to be used are never listed or copied.

Agents with the shared notes permission get a list of their own project's library and the one for everyone, best matches first. Claude and Copilot are given those folders to read while they cannot edit, and Codex can read them from its sandbox. A task that may change files asks for a library file in `library-files.txt`; the app checks the request, copies the file into the agent's copy of the project and shows it with the other changes for review.

## Game tools

**Toolbox** (http://127.0.0.1:4317/tools) has everything you make games with. It shares its place in the menu with the add-ons and Get more.
- **Open inside the app.** Blockbench, Pixelorama, jsfxr, AudioMass, BeepBox and websites you add open in the desktop window, below the page's bar. What they save goes into the library you picked, with the tool named in its note. If the library cannot take a file, it goes to Downloads. In a normal browser they open in a new tab.
- **How a website tool is kept apart** (`desktop/tools.mjs`): a session of its own, no Electron access, https only, and no way to reach this app, this computer or the home network. It stays on its own site; other links open in your browser. Camera, microphone and direct file access are off. At most four are open at once. Signing in there is kept by that session, as in a browser; the app never reads it.
- **Install.** One press starts `winget` in a window you can see, with a fixed name from `setup.mjs`.
- **Add your own.** A program (its .exe) or a website (https). Programs that run commands or scripts are refused. They are kept in this computer's data.
- **A code map for your agents.** Connects Claude, Codex, Copilot or Gemini to Graphify, an online service, through the agent's own program. You sign in there yourself. The app keeps no key.

**Settings, Game tools** lists programs found on this computer, such as Godot, Blender, Blockbench, Krita, Aseprite, Audacity, Obsidian, VS Code and CapCut. They are looked for on PATH, in the list of installed programs that Windows keeps, and where you say they are. A project can be opened in Godot or a code editor from the home page, and a file in a matching tool from the Studio. Only programs in `tools.mjs` can start, with separate arguments and never through a shell. The app asks first when the project's Godot version is different. Agents cannot open them.

## Making images, sound and video

In a library, the Studio page can make files and save each one with its source and license, as "Needs a look". What a tool uses is shown above its button, and nothing starts without that press.

| Tool | Makes | What it needs |
| --- | --- | --- |
| Sound effect maker | Sound effects (WAV) | Nothing. It is part of the app (`public/synth.js`) and free |
| Codex | Images | A ChatGPT plan. Images count toward the Codex limit. A free plan may not include them |
| Grok Build | Images, and videos of 6 or 10 seconds | SuperGrok or higher. Uses the weekly Grok allowance. Results carry a watermark that may not be removed |
| ComfyUI | Images, sound, music and video, from workflows you export and add | A good graphics card. Free. Each model has its own license |

Codex and Grok run without API keys, with every tool but the picture and video ones switched off, and stop after one result. Codex does not start on a key, on a plan billed per use, or once a limit is used up. Grok starts only while it reports that some of the plan is left, but a run that already started can pass the limit and use paid credit. ComfyUI is reached only at `127.0.0.1` on port 8188 or 8000, and workflows with nodes that cost credits are refused. Services that need an API key, such as ElevenLabs, are left out, because the app stores no keys.

## Making models with Meshy

The Studio page can make a 3D model from words with the official Meshy CLI (`meshy-cli`, installed from npm) and its browser sign-in. Keys and other addresses in the environment are not passed on. The price comes from the tool's own dry run, which sends nothing. Pressing the button with the price starts one model, with that price as the limit. If the start is unclear, the app says so and never sends it again. A model that was paid for but not fetched can be fetched again without a new charge. Agents cannot start one.

## Studio page

Open **Studio** in the menu to look at GLB models, images, audio and video from a project or vault. It only reads files, and serves media types only. The 3D view uses three.js r188 (MIT), kept in `public/vendor` so nothing loads from the web. To rebuild it, install `three@0.188.0` and `esbuild` in an empty folder, save `three-entry.txt` there as `entry.js`, and run `npx esbuild entry.js --bundle --minify --format=esm --legal-comments=none --outfile=three.js`. Models packed with Draco or Meshopt are not supported yet.

## Toolbox page

Open **Toolbox**, then **Add-ons**, or http://127.0.0.1:4317/toolbox. It shows the plugins, skills, connectors, hooks and custom agents installed for Claude Code and Codex as cards, grouped by what they help with (guessed from names). Each card shows which agents have it and how often each project used it in the last 30 days. Filter by project, group, type, or what needs a look (sign-in, turned off, not used), and open a card for details.

Open a card to turn a plugin on or off in Claude Code or Codex, or a skill or connector in Codex. The app asks the program itself to make the change (`claude plugin enable|disable`, and Codex's app server), then reads it back to check. It applies everywhere on the computer. Claude Code's own connectors and separate skills are not switched from here.

It reads the settings folders `.claude` and `.codex` in your home folder and in registered projects, plus the sessions both tools save on this computer. Only names, counts, folders and times are kept, in memory; commands, inputs, results, addresses and conversation text are not. Codex does not record skill use, so those counts are estimates. Claude account connectors appear only after a session on this computer has loaded them.

## Claude review limitations

The Claude adapter checks the official CLI's authentication status for a recognized first-party subscription before launching. It rejects alternate-provider and credential environment variables and does not configure paid API fallback. This does not guarantee zero additional fees if Claude extra usage is enabled in your account. Verify your subscription and extra-usage settings before the first task. It uses session-only safe mode, plan mode, Read/Glob/Grep built-in tools, strict MCP configuration and denies MCP tools. Existing managed policies can still apply; this is not an operating-system sandbox, and read tools are not independently confined to the repository. Only use trusted projects and configurations. No explicit code editing mode is enabled. One short live task each with Claude Code and Codex has completed on Windows; longer reviews are not validated yet. Raw auth payloads and CLI stderr are not persisted.

## Priority connections (Windows)

Open **Connections → Connection setup** for installation links and version commands. The preferred order is Claude Code (existing personal subscription or future Team account), Codex (ChatGPT account), Antigravity (Gemini), then GitHub Copilot. Install only the CLI if it is not already available. Use the normal provider sign-in and preserve managed settings; do not paste account tokens into the dashboard. Copilot requires eligible account access and may require organization CLI permission.

For a script-policy-friendly detection check, run `node check-providers.mjs` from this folder. This only checks command discovery and local Ollama availability, never launches cloud agents. Restart the dashboard after installing CLIs so it inherits the current PATH. A CLI found status does not mean authenticated or subscription-backed. Claude has an experimental plan-mode review adapter; Gemini and Copilot remain detection/setup-only.

## Android companion

Pair at home with the phone VPN off. Connect your existing VPN and open **Settings > General > Android pairing**. Choose **Turn on WireGuard** for a direct tunnel or **Turn on Tailscale** and select your phone by its Tailscale address. Confirm on the PC. Only one away connection runs at a time. It starts off and expires after 23 hours or at shutdown. In **PC > Change PC address** on Android, enter the **Away** address and port, check **Use VPN only** and save. Restore the home address and clear the checkbox to switch back.

Tailscale's own relays can forward encrypted traffic but cannot decrypt it. Pinned TLS runs inside the VPN. The app leaves Tailscale settings alone. Never forward ports or use public tunnels, Funnel, Serve, exit nodes or subnet routes. See [Phone pairing](Phone%20pairing.md) for checks and limits.

In **Settings > General > Android pairing**, enable access on a trusted Private home network. Access starts off. Choose **Pair phone** and compare the address and fingerprint on both screens. Existing pairings start as **Look only**. Switch a trusted phone to **Can act** on the PC to allow work. Removing it cuts off new requests immediately.

The app has four tabs. **Home** puts what needs you first, then work that is running, not started and finished. **Board** shows the cards of each project; open one and press **Give to an agent** to start its work with the card's text, which you can change first. **Agents** shows who is free, what each may do and how much usage is left, or that there is no reading. **PC** holds the connection. The project picked on Home also applies to the board. Cards, agents and their limits are changed on the PC.

On Android, open **New task**, choose a project and agent, and enter the request. For edits, choose a different reviewer. Work runs in a copy. The PC requests the check automatically. If the reviewer cannot run, finish the check on the PC.

Open a task to answer questions, inspect a command or load its change. While an automatic check runs, the phone shows its progress and waits to offer approval. Tap filenames to read patches. **Look closely** flags files that can run things or steer agents. Non-command steps show what they touch and must be decided on the PC. Paths and commands are visible. A shortened or credential-masked patch prevents approval. A complete change needs a good independent check of this revision and no failed test. Approval adds it locally. GitHub, publishing, merges and settings stay on the PC.

Android requires fingerprint, face or screen lock confirmation to allow commands or add changes. Without a screen lock use the PC. Allow notifications for a generic alert when a question, step or review needs attention. Reviews alert after the automatic check ends. Dismissing an alert keeps those items quiet. A new question, step or revision can alert again. The list refreshes every 15 seconds while open. Android schedules background checks about every 15 minutes, including after a restart, and can delay them. The app follows the system light or dark theme.

## Developer

`npm test` runs Node's built-in test runner, including a mock Codex executable that verifies read-only flags, queue behavior, persistence and origin checks. No real AI calls are made by tests.

To use a different port, set FORGE_PORT before startup. FORGE_DATA_DIR may override the local persistence directory. Only one instance may use a given data directory. If the port is occupied, use the existing instance or stop the unrelated application before restarting. A different port still requires a separate data directory if another instance is already running. If the app crashes or its window is closed abruptly, the next start clears the leftover instance.lock by itself once the recorded process is gone.

## Provider diagnostics and development repository
From PowerShell in this folder, run `& '.\Check Providers.ps1'` if local script execution is permitted. The script only checks command discovery and queries the local Ollama model list; it does not read credentials or execute agent tasks. If scripts are restricted, use `Get-Command node,git,codex,claude,agy,copilot,agent,cursor-agent,grok,ollama -ErrorAction SilentlyContinue` directly instead. Do not change your organization's script policy.

Create a new private GitHub repository under your own account, not inside Stone and Embers. Review the source and .gitignore before making an initial commit. AGENTS.md and ROADMAP.md describe the development workflow.
