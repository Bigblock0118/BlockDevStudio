import http from 'node:http';
import { readFile, writeFile, mkdir, rename, realpath, stat, open } from 'node:fs/promises';
import path from 'node:path';
import { unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { runClaudeReview } from './claude.mjs';
import { runGeminiReview } from './gemini.mjs';
import { runCopilotReview } from './copilot.mjs';
import { runMeshyTextTo3D, preflightMeshy } from './meshy.mjs';
import { detect, findCommand, nativeExecutable, getModels, getGeminiModels, OLLAMA, resolveCodexLaunch, findProviderExecutable, providers } from './providers.mjs';
import { createTaskWorktree, inspectTaskWorktree, removeTaskWorktree, runWorktreeTests, detectTaskConflicts } from './worktrees.mjs';
import { gameTemplates, getGitHubDiscovery, getGpuTelemetry, listVaultNotes, readScopedVaultNote, buildHandoffMarkdown } from './coordination.mjs';
const exec = promisify(execFile);
const base = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.FORGE_DATA_DIR || path.join(base, '.forge-data');
const dataFile = path.join(dataDir, 'state.json');
const lockFile = path.join(dataDir, 'instance.lock');
const port = Number(process.env.FORGE_PORT || 4317);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('FORGE_PORT must be an integer from 1024 to 65535');
const host = '127.0.0.1';
const origin = 'http://' + host + ':' + port;
const token = randomBytes(32).toString('hex');
const MAX_LOG = 180000;
let state = { projects: [], tasks: [], vault: { path: null, allowedProviders: ['ollama'] } }, active = null, writeQueue = Promise.resolve(), ready = false, ownsLock = false;
function save() {
  const snapshot = JSON.stringify(state, null, 2);
  writeQueue = writeQueue.catch(() => { }).then(async () => { const tmp = dataFile + '.tmp'; await writeFile(tmp, snapshot, { mode: 0o600 }); await rename(tmp, dataFile); });
  return writeQueue;
}
async function initialize() {
  await mkdir(dataDir, { recursive: true });
  let handle;
  try { handle = await open(lockFile, 'wx', 0o600); }
  catch (e) {
    if (e.code === 'EEXIST') throw Error('Data directory is already locked. Close the other BlockDevStudio instance. If it crashed, verify it is no longer running before removing ' + lockFile + '.');
    throw e;
  }
  ownsLock = true;
  try { await handle.writeFile(JSON.stringify({ pid: process.pid, port })); } finally { await handle.close(); }
  try { state = JSON.parse(await readFile(dataFile, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (!state.vault) state.vault = { path: null, allowedProviders: ['ollama'] };
  for (const task of state.tasks) if (['running', 'cancelling'].includes(task.status)) { task.status = 'interrupted'; task.finishedAt = new Date().toISOString(); }
  await save();
}
process.on('exit', () => { if (ownsLock) { try { unlinkSync(lockFile); } catch (e) { if (e.code !== 'ENOENT') console.error('Could not clear instance lock:', e.message); } } });
const now = () => new Date().toISOString();
function error(message, status = 400) { return Object.assign(new Error(message), { status }); }
function json(res, status, data) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); }
async function body(req) {
  let chunks = [], size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > 128000) throw error('Request is too large', 413); chunks.push(chunk); }
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { throw error('Invalid JSON'); }
}
function textField(v, max = 10000) { if (typeof v !== 'string' || !v.trim() || v.length > max) throw error('Invalid text field'); return v.trim(); }
async function gitInfo(dir) {
  const git = findCommand(['git']);
  if (!nativeExecutable(git)) return { available: false, branch: null, dirty: null };
  try {
    const { stdout: root } = await exec(git, ['-C', dir, 'rev-parse', '--show-toplevel'], { timeout: 4000, windowsHide: true });
    const { stdout: branch } = await exec(git, ['-C', dir, 'branch', '--show-current'], { timeout: 4000, windowsHide: true });
    const { stdout: changes } = await exec(git, ['-C', dir, 'status', '--porcelain', '--untracked-files=normal'], { timeout: 5000, maxBuffer: 1024 * 1024, windowsHide: true });
    return { available: true, root: root.trim(), branch: branch.trim() || '(detached HEAD)', dirty: !!changes.trim(), changed: changes.trim().split('\n').filter(Boolean).length };
  } catch { return { available: false, branch: null, dirty: null }; }
}
function append(task, chunk) { task.log = (task.log + chunk).slice(-MAX_LOG); }
async function startTask(task) {
  if (active) throw error('One agent is already running. Wait or cancel it.', 409);
  if (task.status !== 'queued') throw error('Only queued tasks can run', 409);
  const project = state.projects.find(p => p.id === task.projectId);
  if (!['codex', 'claude', 'gemini', 'copilot', 'ollama', 'meshy'].includes(task.provider)) throw error('This provider is not enabled yet');
  let exe = null;
  if (task.provider === 'codex') {
    if (!project) throw error('Choose a repository for Codex.');
    if (!(exe = resolveCodexLaunch())) throw error('Supported Codex CLI not found. Install the official native or npm CLI and check Connections.');
    if (!(await gitInfo(project.path)).available) throw error('Project is not a readable Git repository.');
  } else if (task.provider === 'claude') {
    if (!project) throw error('Choose a repository for Claude.');
    if (!nativeExecutable(exe = findProviderExecutable(providers.find(p => p.id === 'claude')))) throw error('Native Claude CLI not found. Check Connections.');
    if (!(await gitInfo(project.path)).available) throw error('Project is not a readable Git repository.');
  } else if (task.provider === 'gemini') {
    if (!project) throw error('Choose a repository for Antigravity.');
    if (!nativeExecutable(exe = findProviderExecutable(providers.find(p => p.id === 'gemini')))) throw error('Native Antigravity CLI not found. Check Connections.');
    if (!(await gitInfo(project.path)).available) throw error('Project is not a readable Git repository.');
  } else if (task.provider === 'copilot') {
    if (!project) throw error('Choose a repository for GitHub Copilot.');
    if (!nativeExecutable(exe = findProviderExecutable(providers.find(p => p.id === 'copilot')))) throw error('Native GitHub Copilot CLI not found. Check Connections.');
    if (!(await gitInfo(project.path)).available) throw error('Project is not a readable Git repository.');
  } else if (task.provider === 'meshy') {
    preflightMeshy(process.env);
  } else {
    const models = await getModels().catch(() => { throw error('Ollama is not responding at localhost:11434'); });
    if (!models.some(m => m.name === task.model)) throw error('Choose a locally listed model.');
  }
  if (task.provider === 'claude' && task.profile === 'ollama') {
    const models = await getModels().catch(() => { throw error('Ollama is not responding at localhost:11434'); });
    if (!models.some(m => m.name === task.model)) throw error('Choose a locally listed Ollama model for the Claude + Ollama profile.');
  }
  if (active || task.status !== 'queued' || !state.tasks.includes(task)) throw error('Task state changed; try again.', 409);
  if (task.mode === 'edit') {
    if (!project) throw error('Editing tasks require a registered Git repository.');
    if (task.worktreePath) throw error('Task already has an isolated worktree.', 409);
    const wt = await createTaskWorktree(project.path, dataDir, task.id);
    task.worktreePath = wt.worktreePath;
    task.branch = wt.branch;
  }
  const controller = new AbortController();
  active = { id: task.id, controller, child: null };
  task.status = 'running'; task.startedAt = now(); task.log = ''; task.answer = ''; task.finishedAt = null;
  await save();
  void executeTask(task, project, exe, controller);
}
async function executeTask(task, project, exe, controller) {
  const workDir = task.worktreePath || project?.path;
  const mode = task.mode === 'edit' ? 'edit' : 'review';
  try {
    if (task.provider === 'codex') {
      const sandbox = mode === 'edit' ? 'workspace-write' : 'read-only';
      const instruction = (mode === 'edit'
        ? 'Work only inside this isolated Git worktree. Follow repository instructions. Make only the requested edits and report changed files, checks run, and uncertainties.\n\n'
        : 'Review only. Do not modify files, commit, push, install dependencies, contact external services, or execute write operations. Follow repository instructions. Report evidence and uncertainties.\n\n') + task.prompt;
      const child = spawn(exe.command, [...exe.prefix, '--ask-for-approval', 'never', 'exec', '--sandbox', sandbox, '--json', '-'], { cwd: workDir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], shell: false });
      active.child = child;
      child.stdin.on('error', () => { }); child.stdin.end(instruction);
      let buffer = '';
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', s => {
        buffer += s;
        let i; while ((i = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
          try {
            const e = JSON.parse(line); if (e.type === 'item.completed' && e.item?.type === 'agent_message') { task.answer = (task.answer + '\n' + e.item.text).trim().slice(-MAX_LOG); append(task, 'Assistant response received.\n'); }
            else if (e.type === 'item.started' || e.type === 'item.completed') { append(task, e.type + ' · ' + (e.item?.type || 'event') + '\n'); }
            else if (e.type === 'error' || e.type === 'turn.failed') { append(task, JSON.stringify(e) + '\n'); }
            else append(task, e.type + '\n');
          } catch { append(task, line + '\n'); }
        }
      });
      child.stderr.setEncoding('utf8'); child.stderr.on('data', s => append(task, s));
      controller.signal.addEventListener('abort', () => child.kill(), { once: true });
      if (controller.signal.aborted) child.kill();
      const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
      if (buffer.trim()) append(task, buffer + '\n');
      if (code !== 0 && !controller.signal.aborted) throw Error('Codex exited with code ' + code);
    } else if (task.provider === 'claude') {
      await runClaudeReview(exe, workDir, task.prompt, controller.signal, {
        progress: message => append(task, message), answer: message => { task.answer = message.slice(-MAX_LOG); }
      }, process.env, { mode, profile: task.profile || 'subscription', model: task.model });
    } else if (task.provider === 'gemini') {
      await runGeminiReview(exe, workDir, task.prompt, controller.signal, {
        progress: message => append(task, message), answer: message => { task.answer = message.slice(-MAX_LOG); }
      }, { model: task.model, mode });
    } else if (task.provider === 'copilot') {
      await runCopilotReview(exe, workDir, task.prompt, controller.signal, {
        progress: message => append(task, message), answer: message => { task.answer = message.slice(-MAX_LOG); }
      }, { mode });
    } else if (task.provider === 'meshy') {
      await runMeshyTextTo3D(task.prompt, controller.signal, {
        progress: message => append(task, message), answer: message => { task.answer = message.slice(-MAX_LOG); }
      });
    } else {
      const response = await fetch(OLLAMA + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: task.model, messages: [{ role: 'system', content: 'Answer the supplied text only. You do not have file or terminal access. Be explicit about uncertainties.' }, { role: 'user', content: task.prompt }], stream: true, options: { num_ctx: 32768 } }), signal: controller.signal, redirect: 'error' });
      if (!response.ok) throw Error('Ollama returned ' + response.status);
      let buffer = ''; const decoder = new TextDecoder();
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let i; while ((i = buffer.indexOf('\n')) >= 0) { const line = buffer.slice(0, i).trim(); buffer = buffer.slice(i + 1); if (!line) continue; const event = JSON.parse(line); if (event.error) throw Error(event.error); task.answer = (task.answer + (event.message?.content || '')).slice(-MAX_LOG); if (event.done) append(task, 'Model completed.\n'); }
      }
      buffer += decoder.decode(); if (buffer.trim()) { const event = JSON.parse(buffer); if (event.error) throw Error(event.error); task.answer = (task.answer + (event.message?.content || '')).slice(-MAX_LOG); }
    }
    task.status = controller.signal.aborted ? 'cancelled' : 'completed';
  } catch (e) { task.status = controller.signal.aborted ? 'cancelled' : 'failed'; append(task, e.message + '\n'); }
  finally { task.finishedAt = now(); active = null; await save().catch(e => console.error('Failed to save task', e)); }
}
const staticRoutes = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'");
  try {
    if (req.headers.host !== host + ':' + port) throw error('Invalid host', 403);
    if (req.headers.origin && req.headers.origin !== origin) throw error('Invalid origin', 403);
    if (!ready) throw error('BlockDevStudio is starting. Try again shortly.', 503);
    const url = new URL(req.url, origin), route = url.pathname;
    if (req.method === 'GET' && staticRoutes[route]) { const [name, mime] = staticRoutes[route]; res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-store' }); return res.end(await readFile(path.join(base, 'public', name))); }
    if (req.method === 'GET' && route === '/api/bootstrap') return json(res, 200, { token, state, active: active?.id || null });
    if (!route.startsWith('/api/') || req.headers['x-forge-token'] !== token) throw error('Unauthorized', 403);
    if (req.method === 'GET' && route === '/api/state') return json(res, 200, { state, active: active?.id || null });
    if (req.method === 'GET' && route === '/api/providers') return json(res, 200, await detect());
    if (req.method === 'GET' && route === '/api/providers/gemini/models') {
      const exe = findProviderExecutable(providers.find(p => p.id === 'gemini'));
      if (!nativeExecutable(exe)) throw error('Native Antigravity CLI not found.', 404);
      return json(res, 200, { models: await getGeminiModels(exe) });
    }
    if (req.method === 'GET' && route === '/api/project-status') { const p = state.projects.find(p => p.id === url.searchParams.get('id')); if (!p) throw error('Project not found', 404); return json(res, 200, await gitInfo(p.path)); }
    if (req.method === 'GET' && route === '/api/project-github') { const p = state.projects.find(p => p.id === url.searchParams.get('id')); if (!p) throw error('Project not found', 404); return json(res, 200, await getGitHubDiscovery(p.path)); }
    if (req.method === 'GET' && route === '/api/templates') return json(res, 200, gameTemplates);
    if (req.method === 'GET' && route === '/api/telemetry/gpu') return json(res, 200, await getGpuTelemetry());
    if (req.method === 'GET' && route === '/api/vault') {
      let notes = [];
      if (state.vault?.path) { try { notes = await listVaultNotes(state.vault.path); } catch {} }
      return json(res, 200, { path: state.vault?.path || null, allowedProviders: state.vault?.allowedProviders || ['ollama'], notes });
    }
    if (req.method === 'POST' && route === '/api/vault') {
      const b = await body(req);
      let vaultPath = null;
      if (typeof b.path === 'string' && b.path.trim()) {
        const raw = textField(b.path, 2000);
        if (!path.isAbsolute(raw)) throw error('Use an absolute Obsidian vault directory path.');
        try { vaultPath = await realpath(raw); if (!(await stat(vaultPath)).isDirectory()) throw Error(); } catch { throw error('Obsidian vault directory not found.'); }
      }
      const allowed = Array.isArray(b.allowedProviders)
        ? b.allowedProviders.filter(id => ['codex', 'claude', 'gemini', 'copilot', 'ollama'].includes(id))
        : ['ollama'];
      state.vault = { path: vaultPath, allowedProviders: allowed };
      await save();
      let notes = [];
      if (vaultPath) { try { notes = await listVaultNotes(vaultPath); } catch {} }
      return json(res, 200, { ...state.vault, notes });
    }
    if (req.method === 'POST' && route === '/api/projects') {
      const b = await body(req), name = textField(b.name, 120), raw = textField(b.path, 2000);
      if (!path.isAbsolute(raw)) throw error('Use an absolute directory path.');
      let dir; try { dir = await realpath(raw); if (!(await stat(dir)).isDirectory()) throw Error(); } catch { throw error('Directory not found on this computer.'); }
      if (state.projects.some(p => p.path === dir)) throw error('Project already registered', 409);
      const p = { id: randomUUID(), name, path: dir, createdAt: now() }; state.projects.push(p); await save(); return json(res, 201, p);
    }
    if (req.method === 'POST' && route === '/api/tasks') {
      const b = await body(req); if (!['codex', 'claude', 'gemini', 'copilot', 'ollama', 'meshy'].includes(b.provider)) throw error('Provider is not enabled.');
      if (['codex', 'claude', 'gemini', 'copilot'].includes(b.provider) && !state.projects.some(p => p.id === b.projectId)) throw error('Select a project.');
      const mode = b.mode === 'edit' ? 'edit' : 'review';
      if (mode === 'edit' && ['ollama', 'meshy'].includes(b.provider)) throw error('This provider does not support repository editing.');
      const profile = b.provider === 'claude' ? (b.profile === 'ollama' ? 'ollama' : 'subscription') : null;
      let model = null;
      if (b.provider === 'ollama' || (b.provider === 'claude' && profile === 'ollama')) model = textField(b.model, 200);
      else if (b.provider === 'gemini' && typeof b.model === 'string' && b.model.trim()) {
        model = textField(b.model, 120);
        if (!/^[a-zA-Z0-9._:-]+$/.test(model)) throw error('Invalid Gemini model identifier.');
      }
      let prompt = textField(b.prompt, 24000);
      let vaultNote = null;
      if (typeof b.vaultNote === 'string' && b.vaultNote.trim()) {
        if (!state.vault?.path) throw error('Configure an Obsidian vault path first.');
        if (!(state.vault.allowedProviders || []).includes(b.provider)) {
          throw error('Obsidian vault sharing is disabled for this provider.', 403);
        }
        const note = await readScopedVaultNote(state.vault.path, b.vaultNote.trim());
        vaultNote = note.path;
        prompt = `Scoped Obsidian reference (${note.path}${note.truncated ? ', truncated' : ''}):\n---\n${note.content}\n---\n\n${prompt}`;
      }
      const task = { id: randomUUID(), title: textField(b.title, 120), prompt, projectId: b.projectId || null, provider: b.provider, mode, profile, model, vaultNote, worktreePath: null, branch: null, status: 'queued', createdAt: now(), log: '', answer: '' };
      state.tasks.unshift(task); await save(); return json(res, 201, task);
    }
    if (req.method === 'GET' && /^\/api\/tasks\/[^/]+\/handoff$/.test(route)) {
      const id = route.split('/')[3], task = state.tasks.find(t => t.id === id); if (!task) throw error('Task not found', 404);
      const proj = state.projects.find(p => p.id === task.projectId) || null;
      const diffInfo = task.worktreePath ? await inspectTaskWorktree(task.worktreePath) : null;
      return json(res, 200, { markdown: buildHandoffMarkdown(task, proj, diffInfo) });
    }
    if (req.method === 'GET' && /^\/api\/tasks\/[^/]+\/diff$/.test(route)) {
      const id = route.split('/')[3], task = state.tasks.find(t => t.id === id); if (!task) throw error('Task not found', 404);
      const info = await inspectTaskWorktree(task.worktreePath);
      return json(res, 200, { ...info, branch: task.branch, worktreePath: task.worktreePath });
    }
    if (req.method === 'GET' && /^\/api\/tasks\/[^/]+\/conflicts$/.test(route)) {
      const id = route.split('/')[3], task = state.tasks.find(t => t.id === id); if (!task) throw error('Task not found', 404);
      return json(res, 200, await detectTaskConflicts(state.tasks, task));
    }
    if (req.method === 'POST' && /^\/api\/tasks\/[^/]+\/test$/.test(route)) {
      const id = route.split('/')[3], task = state.tasks.find(t => t.id === id); if (!task) throw error('Task not found', 404);
      if (active?.id === id) throw error('Wait for the active task to finish before running worktree tests.', 409);
      const b = await body(req); if (b.confirm !== true) throw error('Confirm test execution first.');
      const result = await runWorktreeTests(task.worktreePath);
      task.testResult = result; await save();
      return json(res, 200, result);
    }
    if (req.method === 'POST' && /^\/api\/tasks\/[^/]+\/(run|cancel|delete)$/.test(route)) {
      const [, , , id, action] = route.split('/'), task = state.tasks.find(t => t.id === id); if (!task) throw error('Task not found', 404);
      if (action === 'run') { const b = await body(req); if (b.confirm !== true) throw error('Confirm execution first.'); if (task.mode === 'edit' && b.confirmEdit !== true) throw error('Confirm isolated worktree editing first.'); if (task.provider === 'meshy' && b.confirmPaid !== true) throw error('Confirm paid Meshy AI API credit usage first.'); await startTask(task); }
      if (action === 'cancel') { if (active?.id !== id) throw error('Task is not running', 409); task.status = 'cancelling'; active.controller.abort(); await save(); }
      if (action === 'delete') { if (active?.id === id) throw error('Cancel the active task first.', 409); if (task.worktreePath) { const proj = state.projects.find(p => p.id === task.projectId); await removeTaskWorktree(proj?.path, task.worktreePath); } state.tasks = state.tasks.filter(t => t.id !== id); await save(); }
      return json(res, 200, { ok: true });
    }
    throw error('Not found', 404);
  } catch (e) { json(res, e.status || 500, { error: e.status ? e.message : 'Internal error: ' + e.message }); }
});
server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error('Port ' + port + ' is already in use. If BlockDevStudio is open, use ' + origin + ' instead. Otherwise close the application using that port or set FORGE_PORT to a free port.');
  else console.error('Server error:', e.message);
  process.exitCode = 1;
  if (server.listening) server.close();
});
server.listen(port, host, async () => {
  try { await initialize(); ready = true; }
  catch (e) { console.error('BlockDevStudio could not start: ' + e.message); process.exitCode = 1; server.close(); return; }
  console.log('BlockDevStudio: ' + origin + '\nKeep this terminal open. Press Ctrl+C to stop.');
  if (process.platform === 'win32' && process.argv.includes('--open')) { const browser = spawn('explorer.exe', [origin], { detached: true, stdio: 'ignore', windowsHide: true }); browser.on('error', () => { }); browser.unref(); }
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { active?.controller.abort(); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 2500).unref(); });
