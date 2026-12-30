const $ = id => document.getElementById(id);
let token = '', state = { projects: [], tasks: [] }, active = null, connections = [], geminiModels = [], templates = [], vault = { path: null, allowedProviders: ['ollama'], notes: [] }, projectId = '', selectedTask = '', timer, pollBusy = false;
const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
function notify(message) { $('notice').textContent = message; $('notice').hidden = false; clearTimeout(timer); timer = setTimeout(() => $('notice').hidden = true, 9000); }
async function api(url, method = 'GET', payload) {
  const res = await fetch(url, { method, headers: { 'X-Forge-Token': token, ...(payload ? { 'Content-Type': 'application/json' } : {}) }, body: payload ? JSON.stringify(payload) : undefined });
  const data = await res.json(); if (!res.ok) throw Error(data.error || 'Request failed'); return data;
}
function label(id) { return connections.find(p => p.id === id)?.name || id; }
function badge(status) { return el('span', 'status ' + status.toLowerCase(), status); }
function renderProviders() {
  const grid = $('provider-grid');
  const expanded = new Set([...grid.querySelectorAll('details[open]')].map(d => d.dataset.provider)); grid.replaceChildren();
  for (const p of connections) {
    const card = el('article'), head = el('div', 'provider-top');
    head.append(el('span', 'provider-icon', p.name.slice(0, 1)), el('strong', '', p.name), badge(p.status));
    card.append(head, el('p', '', p.description), el('div', 'provider-mode', p.wrapper ? 'Wrapper detected; native executable needed' : p.mode + (p.launcher === 'npm' ? ' · npm launcher' : '') + (p.models?.length ? ' · ' + p.models.length + ' local models' : '')));
    if (p.setup) {
      const details = el('details', 'provider-setup'); details.dataset.provider = p.id; details.open = expanded.has(p.id);
      details.append(el('summary', '', 'Connection setup'), el('p', '', p.detected ? 'CLI found. Account and billing route are not verified.' : 'Install the CLI, then restart BlockDevStudio to refresh PATH.'), el('code', 'setup-command', p.setup.install), el('code', 'setup-command', p.setup.verify), el('p', '', p.setup.signIn));
      const docs = el('a', '', 'Official setup instructions'); docs.href = p.setup.docs; docs.target = '_blank'; docs.rel = 'noopener noreferrer'; details.append(docs); card.append(details);
    }
    grid.append(card);
  }
  $('ready-count').textContent = connections.filter(p => p.ready).length;
  updateModelOptions();
}
function updateModelOptions() {
  const p = $('provider').value, prof = $('profile').value;
  const saved = $('model').value;
  $('model').replaceChildren();
  if (p === 'gemini') {
    $('model').append(new Option('Account default', ''));
    for (const m of geminiModels) $('model').append(new Option(m.label + ' (' + m.id + ')', m.id));
  } else if (p === 'ollama' || (p === 'claude' && prof === 'ollama')) {
    for (const m of connections.find(c => c.id === 'ollama')?.models || []) $('model').append(new Option(m.name, m.name));
  }
  if ([...$('model').options].some(o => o.value === saved)) $('model').value = saved;
}
async function refreshConnections() { try { connections = await api('/api/providers'); renderProviders(); } catch (e) { notify(e.message); } }
function renderProjects() {
  if (!state.projects.some(p => p.id === projectId)) projectId = state.projects[0]?.id || '';
  const sel = $('project-select'); sel.replaceChildren(new Option('No project selected', '')); for (const p of state.projects) sel.add(new Option(p.name, p.id)); sel.value = projectId;
}
async function gitStatus() {
  if (!projectId) { $('git-status').textContent = 'Register a local repository to begin.'; return; }
  const id = projectId;
  try { const s = await api('/api/project-status?id=' + encodeURIComponent(id)); if (id === projectId) $('git-status').textContent = s.available ? s.branch + ' · ' + (s.dirty ? s.changed + ' changed entries' : 'clean working tree') : 'Git repository not detected'; } catch (e) { if (id === projectId) $('git-status').textContent = e.message; }
}
function setAgent() {
  const p = $('provider').value, prof = $('profile').value, local = p === 'ollama', meshy = p === 'meshy';
  $('profile-field').hidden = p !== 'claude';
  $('mode-field').hidden = local || meshy;
  if (local || meshy) $('task-mode').value = 'review';
  const mode = $('task-mode').value;
  $('mode-chip').textContent = meshy ? '3D asset API' : mode === 'edit' ? 'Worktree edit' : 'Review only';
  const showModel = local || (p === 'claude' && prof === 'ollama') || p === 'gemini';
  $('model-field').hidden = !showModel;
  $('load-gemini-models').hidden = p !== 'gemini';
  updateModelOptions();
  $('agent-note').textContent = local
    ? 'Local chat only. Paste any code or context you want the model to inspect. No files are read automatically.'
    : meshy
      ? 'Paid Meshy AI Text-to-3D API (requires MESHY_API_KEY in environment). No repository files are sent.'
      : p === 'claude' && prof === 'ollama'
      ? 'Claude Code routed to your local Ollama server (127.0.0.1:11434) with no cloud API fallback.' + (mode === 'edit' ? ' Edits run in an isolated Git worktree.' : '')
      : p === 'claude'
        ? 'Claude uses subscription preflight.' + (mode === 'edit' ? ' Edits run in an isolated Git worktree with Edit/Write tools.' : ' Plan mode and read tools only.')
        : p === 'gemini'
          ? 'Antigravity uses --sandbox.' + (mode === 'edit' ? ' Edits run in an isolated Git worktree.' : ' Plan mode only. Cloud execution may send repository context.')
          : p === 'copilot'
            ? 'GitHub Copilot.' + (mode === 'edit' ? ' Edits run in an isolated Git worktree with shell denied.' : ' Plan mode with write and shell denied.')
            : 'Codex requires a local Git repository.' + (mode === 'edit' ? ' Edits run in an isolated Git worktree.' : ' Read-only sandbox.');
}
function render() {
  $('queued-count').textContent = state.tasks.filter(t => t.status === 'queued').length;
  $('running-count').textContent = active ? 1 : 0;
  $('completed-count').textContent = state.tasks.filter(t => t.status === 'completed').length;
  $('queue-label').textContent = state.tasks.length + ' assignments';
  const list = $('tasks'); list.replaceChildren();
  if (!state.tasks.length) list.append(el('div', 'empty', 'No tasks yet. Add your first assignment.'));
  for (const task of state.tasks) {
    const item = el('article', 'task' + (selectedTask === task.id ? ' selected' : '')); const title = el('div', 'task-title'); const open = el('button', '', task.title); open.onclick = () => { selectedTask = task.id; render(); }; title.append(open, badge(task.status));
    const meta = el('div', 'task-meta', label(task.provider) + (task.profile === 'ollama' ? ' (Ollama)' : '') + (task.mode === 'edit' ? ' · Edit worktree' : ' · Review') + (task.model ? ' · ' + task.model : '') + ' · ' + (state.projects.find(p => p.id === task.projectId)?.name || 'No project'));
    const actions = el('div', 'task-actions');
    if (task.status === 'queued') { const run = el('button', 'primary', 'Run'); run.disabled = !!active; run.onclick = async () => { const isEdit = task.mode === 'edit'; let conflictNote = ''; if (isEdit) { try { const c = await api('/api/tasks/' + task.id + '/conflicts'); if (c.warnings?.length) conflictNote = '\n\nConflict warnings:\n- ' + c.warnings.join('\n- '); } catch {} } const msg = isEdit ? `Run ${label(task.provider)} in an isolated Git worktree? Changes will be written to a new branch, never auto-pushed or merged.${conflictNote}` : task.provider === 'meshy' ? 'Submit this prompt to the paid Meshy AI Text-to-3D API? This will consume Meshy AI credits using MESHY_API_KEY.' : task.provider === 'codex' ? 'Run Codex in read-only mode? Your configured provider may receive project context. This may consume your existing allowance.' : task.provider === 'claude' && task.profile === 'ollama' ? 'Run Claude Code against your local Ollama model?' : task.provider === 'claude' ? 'Run Claude in plan mode with read tools? Claude may receive repository context. Check subscription limits and extra-usage settings; this is not an OS sandbox.' : task.provider === 'gemini' ? 'Run Antigravity in plan mode with --sandbox? Your signed-in account may receive repository context and consume quota.' : task.provider === 'copilot' ? 'Run GitHub Copilot in plan mode with write and shell tools denied? GitHub Copilot may receive repository context and consume quota.' : 'Run this local Ollama prompt?'; if (!confirm(msg)) return; await action(task, 'run', { confirm: true, confirmEdit: isEdit, confirmPaid: task.provider === 'meshy' }); }; actions.append(run); }
    if (active === task.id) { const cancel = el('button', 'secondary', 'Cancel'); cancel.disabled = task.status === 'cancelling'; cancel.onclick = () => action(task, 'cancel'); actions.append(cancel); }
    else { const del = el('button', 'secondary', 'Delete'); del.onclick = () => { if (confirm('Delete this task and its saved response?')) action(task, 'delete'); }; actions.append(del); }
    item.append(title, meta, actions); list.append(item);
  }
  const t = state.tasks.find(t => t.id === selectedTask); $('activity-status').textContent = t ? t.status : 'Select a task';
  const activity = $('activity-body'); activity.replaceChildren();
  if (!t) { activity.append(el('p', 'muted', 'Agent responses and execution events appear here.')); return; }
  activity.append(el('h3', '', t.title), el('div', 'muted', label(t.provider) + (t.branch ? ' · branch ' + t.branch : '') + ' · ' + (t.startedAt ? new Date(t.startedAt).toLocaleString() : 'Not started')), el('h4', '', 'Response'), el('pre', 'output', t.answer || 'No response yet.'), el('h4', '', 'Execution events'), el('pre', 'output log', t.log || 'No events yet.'));
  if (t.worktreePath) {
    const row = el('div', 'task-actions');
    const diffBtn = el('button', 'secondary', 'Inspect worktree diff');
    const testBtn = el('button', 'secondary', 'Run worktree tests');
    const conflictBtn = el('button', 'secondary', 'Check conflicts');
    const diffPre = el('pre', 'output log', 'Click "Inspect worktree diff" to load Git changes.');
    diffBtn.onclick = async () => { try { const d = await api('/api/tasks/' + t.id + '/diff'); diffPre.textContent = d.available ? ((d.status || 'Clean working tree') + '\n\n' + (d.diff || 'No diff.')) : d.error || 'Worktree unavailable'; } catch (e) { notify(e.message); } };
    testBtn.disabled = active === t.id;
    testBtn.onclick = async () => { if (!confirm('Run the project\'s allowlisted test command inside this isolated worktree?')) return; try { await api('/api/tasks/' + t.id + '/test', 'POST', { confirm: true }); await poll(); render(); } catch (e) { notify(e.message); } };
    conflictBtn.onclick = async () => { try { const c = await api('/api/tasks/' + t.id + '/conflicts'); diffPre.textContent = c.warnings?.length ? 'Conflict warnings:\n- ' + c.warnings.join('\n- ') : 'No overlapping edit tasks or modified files detected.'; } catch (e) { notify(e.message); } };
    row.append(diffBtn, testBtn, conflictBtn);
    activity.append(el('h4', '', 'Isolated worktree'), row, diffPre);
    if (t.testResult) {
      activity.append(el('h4', '', 'Worktree test result (' + t.testResult.status.toUpperCase() + ' · ' + t.testResult.command + ')'), el('pre', 'output log', t.testResult.output || 'No output.'));
    }
  }
  const handoffBtn = el('button', 'secondary', 'Generate handoff markdown');
  const handoffPre = el('pre', 'output log', '');
  handoffPre.hidden = true;
  handoffBtn.onclick = async () => { try { const h = await api('/api/tasks/' + t.id + '/handoff'); handoffPre.textContent = h.markdown; handoffPre.hidden = false; } catch (e) { notify(e.message); } };
  activity.append(el('h4', '', 'Handoff'), handoffBtn, handoffPre);
}
async function action(t, a, body = {}) { try { await api('/api/tasks/' + t.id + '/' + a, 'POST', body); selectedTask = a === 'delete' ? '' : t.id; await poll(); render(); } catch (e) { notify(e.message); } }
async function poll() { if (pollBusy) return; pollBusy = true; try { const result = await api('/api/state'); const changed = JSON.stringify(state) !== JSON.stringify(result.state) || active !== result.active; state = result.state; active = result.active; if (changed) render(); } catch (e) { notify(e.message); } finally { pollBusy = false; } }
$('new-project').onclick = () => $('project-dialog').showModal();
$('close-dialog').onclick = () => $('project-dialog').close();
$('project-form').onsubmit = async e => { e.preventDefault(); try { const p = await api('/api/projects', 'POST', { name: $('project-name').value, path: $('project-path').value }); projectId = p.id; const result = await api('/api/state'); state = result.state; renderProjects(); await gitStatus(); $('project-dialog').close(); e.target.reset(); } catch (err) { notify(err.message); } };
$('task-form').onsubmit = async e => { e.preventDefault(); try { const t = await api('/api/tasks', 'POST', { title: $('task-title').value, prompt: $('prompt').value, projectId, provider: $('provider').value, profile: $('profile').value, mode: $('task-mode').value, model: $('model').value, vaultNote: $('vault-note').value }); selectedTask = t.id; $('task-title').value = ''; $('prompt').value = ''; $('vault-note').value = ''; $('template-select').value = ''; await poll(); notify('Task added. Use Run when you are ready.'); } catch (err) { notify(err.message); } };
$('template-select').onchange = () => { const tpl = templates.find(t => t.id === $('template-select').value); if (tpl) { $('task-title').value = tpl.title; $('prompt').value = tpl.prompt; } };
$('close-github').onclick = () => { $('github-panel').hidden = true; };
$('load-github').onclick = async () => {
  if (!projectId) { notify('Select a project first.'); return; }
  try {
    const gh = await api('/api/project-github?id=' + encodeURIComponent(projectId));
    const body = $('github-body'); body.replaceChildren(); $('github-panel').hidden = false;
    if (!gh.available) { body.textContent = gh.error || 'GitHub CLI unavailable.'; return; }
    const addList = (heading, items, fmt) => {
      body.append(el('h4', '', heading));
      if (!items.length) { body.append(el('p', 'muted', 'None open.')); return; }
      for (const item of items) {
        const row = el('div', 'task-actions');
        const btn = el('button', 'secondary', 'Use as task');
        btn.onclick = () => { $('task-title').value = fmt(item); $('prompt').value = `Review ${heading.slice(0, -1)} #${item.number}: ${item.title}\n${item.url}`; $('github-panel').hidden = true; };
        row.append(el('span', '', `#${item.number} ${item.title}`), btn);
        body.append(row);
      }
    };
    addList('Open Pull Requests', gh.prs || [], pr => `Review PR #${pr.number}: ${pr.title}`);
    addList('Open Issues', gh.issues || [], iss => `Investigate issue #${iss.number}: ${iss.title}`);
  } catch (e) { notify(e.message); }
};
function renderVaultUI() {
  const show = !!vault.path && (vault.allowedProviders || []).includes($('provider').value);
  $('vault-field').hidden = !show;
  const sel = $('vault-note'); const saved = sel.value; sel.replaceChildren(new Option('None', ''));
  for (const n of vault.notes || []) sel.add(new Option(n, n));
  if ([...sel.options].some(o => o.value === saved)) sel.value = saved;
}
$('config-vault').onclick = () => {
  $('vault-path').value = vault.path || '';
  const box = $('vault-providers'); box.replaceChildren();
  for (const id of ['ollama', 'claude', 'codex', 'gemini', 'copilot']) {
    const lbl = el('label', '', ''); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = id; cb.checked = (vault.allowedProviders || []).includes(id);
    lbl.append(cb, document.createTextNode(' ' + id)); box.append(lbl);
  }
  $('vault-dialog').showModal();
};
$('close-vault-dialog').onclick = () => $('vault-dialog').close();
$('vault-form').onsubmit = async e => {
  e.preventDefault();
  try {
    const allowedProviders = [...$('vault-providers').querySelectorAll('input:checked')].map(c => c.value);
    vault = await api('/api/vault', 'POST', { path: $('vault-path').value, allowedProviders });
    renderVaultUI(); $('vault-dialog').close(); notify('Obsidian vault settings saved.');
  } catch (err) { notify(err.message); }
};
async function refreshTelemetry() {
  try {
    const g = await api('/api/telemetry/gpu');
    $('gpu-status').textContent = g.available && g.gpus[0] ? `${g.gpus[0].name} · ${g.gpus[0].memoryUsedMb}/${g.gpus[0].memoryTotalMb} MB (${g.gpus[0].utilizationPct}%)` : 'GPU telemetry unavailable';
  } catch {}
}
$('project-select').onchange = () => { projectId = $('project-select').value; gitStatus(); };
$('provider').onchange = () => { setAgent(); renderVaultUI(); };
$('profile').onchange = setAgent;
$('task-mode').onchange = setAgent;
$('load-gemini-models').onclick = async () => { try { const data = await api('/api/providers/gemini/models'); geminiModels = data.models || []; updateModelOptions(); notify(`Loaded ${geminiModels.length} Antigravity models.`); } catch (e) { notify(e.message); } };
$('refresh').onclick = () => { refreshConnections(); gitStatus(); refreshTelemetry(); };
document.querySelectorAll('.nav').forEach(a => a.onclick = () => { document.querySelectorAll('.nav').forEach(n => n.classList.remove('active')); a.classList.add('active'); });
(async () => { try { const data = await api('/api/bootstrap'); token = data.token; state = data.state; active = data.active; renderProjects(); setAgent(); render(); const [tpls, v] = await Promise.all([api('/api/templates'), api('/api/vault'), refreshConnections(), gitStatus(), refreshTelemetry()]); templates = tpls || []; for (const tpl of templates) $('template-select').add(new Option(tpl.label, tpl.id)); vault = v || vault; renderVaultUI(); setInterval(poll, 1500); } catch (e) { notify(e.message); } })();
