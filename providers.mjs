import { accessSync, constants, statSync, readFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';

const exec = promisify(execFile);

export const OLLAMA = 'http://127.0.0.1:11434';
export const providers = [
  {
    id: 'claude', name: 'Claude Code', command: 'claude', mode: 'Plan-mode review adapter', description: 'Use your personal subscription or a future Team account; respect managed policies.', runnable: true,
    setup: { install: 'winget install Anthropic.ClaudeCode', verify: 'claude --version', signIn: 'Run claude and use your existing account sign-in. Confirm the account and provider before running tasks.', docs: 'https://code.claude.com/docs/en/setup' }
  },
  {
    id: 'codex', name: 'Codex', command: 'codex', mode: 'Repository review adapter', description: 'Read-only CLI audit using your existing configuration.', runnable: true,
    setup: { install: 'Install with npm.cmd install -g @openai/codex or the official Windows release.', verify: 'codex --version', signIn: 'For npm on Windows use codex.cmd instead. Run codex login if needed and choose ChatGPT sign-in. Check the configured provider before use.', docs: 'https://github.com/openai/codex/releases' }
  },
  {
    id: 'gemini', name: 'Gemini · Antigravity', command: 'agy', mode: 'Plan-mode review adapter', description: 'Read-only plan-mode review using your existing Antigravity account; available models depend on your plan.', runnable: true,
    setup: { install: 'Install the Windows CLI using the official Antigravity CLI setup guide.', verify: 'agy --version', signIn: 'Run agy and follow its sign-in prompts. Confirm model availability before enabling a dashboard profile.', docs: 'https://antigravity.google/docs/getting-started/?app=antigravity&tab=cli' }
  },
  {
    id: 'copilot', name: 'GitHub Copilot', command: 'copilot', mode: 'Plan-mode review adapter', description: 'Read-only plan-mode review using an eligible Copilot account, subject to organization CLI policy.', runnable: true,
    setup: { install: 'winget install GitHub.Copilot', verify: 'copilot --version', signIn: 'Run copilot and enter /login if required. Use your existing GitHub account.', docs: 'https://docs.github.com/en/copilot/get-started/cli-quickstart' }
  },
  { id: 'ollama', name: 'Ollama', mode: 'Local chat', description: 'Prompt-only chat with locally listed models; no repository tools.', runnable: true },
  {
    id: 'meshy', name: 'Meshy AI', mode: 'Paid 3D asset API', description: 'Text-to-3D asset generation via MESHY_API_KEY (consumes Meshy credits; no repository access).', runnable: true,
    setup: { install: 'Create an account at meshy.ai and generate an API key.', verify: 'Check MESHY_API_KEY in your environment (never print secrets in shared logs)', signIn: 'Set MESHY_API_KEY in your terminal environment before starting BlockDevStudio. Keys are never stored on disk.', docs: 'https://docs.meshy.ai/api/v2/text-to-3d' }
  },
  { id: 'cursor', name: 'Cursor Agent', command: 'cursor-agent', mode: 'Adapter pending', description: 'Cursor subscription and available models.', runnable: false },
  { id: 'grok', name: 'Grok Build', command: 'grok', mode: 'Adapter pending', description: 'CLI detection only; mobile session sync is not implemented.', runnable: false }
];
export function findCommand(names, env = process.env, win = process.platform === 'win32') {
  const suffixes = win ? ['.exe', '.com', '.cmd', '.bat'] : [''];
  for (const name of names) for (const dir of (env.PATH || env.Path || '').split(path.delimiter)) {
    if (!dir) continue;
    for (const suffix of suffixes) {
      const candidate = path.resolve(dir.replace(/^"|"$/g, ''), name + suffix);
      if (executableFile(candidate)) return candidate;
    }
  }
  return null;
}
function executableFile(file) {
  try { if (statSync(file).isFile()) { accessSync(file, constants.X_OK); return true; } } catch { }
  return false;
}
export function nativeExecutable(file) {
  return !!file && !/\.(cmd|bat|ps1)$/i.test(file);
}
export async function getGeminiModels(executable, { execImpl = exec } = {}) {
  if (!nativeExecutable(executable)) throw Error('Native Antigravity CLI not found.');
  const { stdout } = await execImpl(executable, ['models'], {
    timeout: 8000,
    maxBuffer: 256 * 1024,
    windowsHide: true,
    shell: false
  });
  const models = [];
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('Fetching ')) continue;
    const [id, ...rest] = line.split(/\t+/);
    if (id && /^[a-zA-Z0-9._:-]{1,120}$/.test(id)) {
      models.push({ id, label: rest.join(' ').trim() || id });
    }
  }
  return models;
}
export async function getModels() {
  const res = await fetch(OLLAMA + '/api/tags', { signal: AbortSignal.timeout(1800), redirect: 'error' });
  if (!res.ok) throw Error('Ollama returned ' + res.status);
  const data = await res.json();
  return (data.models || []).filter(m => typeof m.name === 'string' && !/cloud|remote/i.test(m.name) && !m.remote_host && !m.remote_model).map(m => ({ name: m.name, size: m.size }));
}
// The generic "agent" executable can belong to Grok Build or another application.
// Do not classify an ambiguous binary as Cursor.
export function findProviderExecutable(provider, env = process.env, win = process.platform === 'win32') {
  if (!provider.command) return null;
  if (win) {
    const known = {
      claude: [env.USERPROFILE, '.local', 'bin', 'claude.exe'],
      gemini: [env.LOCALAPPDATA, 'agy', 'bin', 'agy.exe'],
      copilot: [env.LOCALAPPDATA, 'GitHubCopilotCLI', 'copilot.exe'],
      codex: [env.LOCALAPPDATA, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe']
    }[provider.id];
    // Prefer these fixed, per-user installation locations over shims on PATH.
    if (known?.[0] && path.isAbsolute(known[0])) {
      const candidate = path.join(...known);
      if (executableFile(candidate)) return candidate;
    }
  }
  const found = findCommand([provider.command, ...(provider.aliases || [])], env, win);
  if (found) return found;
  if (win && provider.id === 'codex' && env.APPDATA && path.isAbsolute(env.APPDATA)) {
    const candidate = path.join(env.APPDATA, 'npm', 'codex.cmd');
    if (executableFile(candidate)) return candidate;
  }
  return null;
}
// Resolve only the known official npm entrypoint next to the Codex npm shim.
// Never execute the shim itself, a shell command, or a user-supplied JS file.
export function resolveCodexLaunch(env = process.env, win = process.platform === 'win32') {
  const file = findProviderExecutable(providers.find(p => p.id === 'codex'), env, win);
  if (nativeExecutable(file)) return { command: file, prefix: [], kind: 'native' };
  if (!win || !file || path.basename(file).toLowerCase() !== 'codex.cmd') return null;
  const pkg = path.join(path.dirname(file), 'node_modules', '@openai', 'codex');
  const entry = path.join(pkg, 'bin', 'codex.js');
  try {
    const manifest = JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8'));
    if (manifest.name !== '@openai/codex' || !['bin/codex.js', './bin/codex.js'].includes(manifest.bin?.codex) || !statSync(entry).isFile()) return null;
    return { command: process.execPath, prefix: [entry], kind: 'npm' };
  } catch { return null; }
}
export async function detect() {
  let models = [], online = false;
  try { models = await getModels(); online = true; } catch { }
  return providers.map(p => {
    const executable = findProviderExecutable(p);
    const hasMeshyKey = p.id === 'meshy' && Boolean(process.env.MESHY_API_KEY?.trim());
    const detected = p.id === 'ollama' ? online : p.id === 'meshy' ? hasMeshyKey : !!executable;
    const ready = p.id === 'ollama' && online && models.length > 0;
    const launch = p.id === 'codex' ? resolveCodexLaunch() : null;
    const wrapper = !!executable && !nativeExecutable(executable) && !launch;
    const status = ready ? 'Ready' : p.id === 'meshy' ? (hasMeshyKey ? 'API key set' : 'Key not set') : !detected ? 'Not detected' : p.id === 'ollama' ? 'No models' : wrapper ? 'Wrapper only' : 'CLI found';
    // CLI discovery does not establish account identity, authentication or billing.
    return { ...p, detected, ready, models: p.id === 'ollama' ? models : undefined, status, wrapper, launcher: launch?.kind, authentication: p.id === 'ollama' ? 'not required' : 'unverified' };
  });
}
