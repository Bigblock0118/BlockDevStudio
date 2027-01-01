{
const $ = id => document.getElementById(id);
const root = '/api/brainstorm';
const phases = {ideas:'Round 1 · Ideas', review:'Round 2 · Review', brief:'Write the brief', revision:'Review the brief'};
const runStatus = {queued:'Waiting', running:'Working', done:'Finished', failed:'Failed', stopped:'Stopped', interrupted:'Interrupted', skipped:'Skipped'};
const sessionStatus = {running:'The agents are working.', stopping:'Stopping the session.', stopped:'Session stopped. Finished answers are saved.', interrupted:'The app closed during this session. Finished answers are saved.', done:'Brainstorm finished.', failed:'The brainstorm could not finish. Check the answers below.'};
let token = '', session, sessions = [], chats = [], agents = [], owners = [];
let busy = false, creating = false, loading = false, refreshing = false, version = 0, haveVault = false, usualFolder = '', nameBefore = '';
let previewDirty = false, briefDirty = false, sessionsDrawn = '', roundsDrawn = '', previewDrawn;

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(text, click) {
  const node = el('button', text);
  node.type = 'button';
  node.onclick = click;
  return node;
}
function say(message = '') {
  $('notice').textContent = message;
  $('notice').hidden = !message;
}
async function api(route, data) {
  const post = data !== undefined;
  const response = await fetch(route, {
    method:post ? 'POST' : 'GET',
    headers:{'X-Forge-Token':token, ...(post ? {'Content-Type':'application/json'} : {})},
    body:post ? JSON.stringify(data) : undefined
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'The app could not complete that step.');
  return result;
}
const endpoint = action => root + '/' + encodeURIComponent(session.id) + (action ? '/' + action : '');
const active = () => ['running','stopping'].includes(session?.status);
const checked = id => [...$(id).querySelectorAll('input:checked')].filter(input => !input.disabled).map(input => input.value);

function fillChats() {
  const previous = $('chat').value || session?.chatId || '';
  $('chat').replaceChildren(new Option('No saved chat', ''), ...chats.map(chat => new Option(chat.title, chat.id)));
  if (previous && !chats.some(chat => chat.id === previous)) $('chat').append(new Option(session?.chat || 'Saved chat', previous));
  $('chat').value = previous;
  $('chat-note').hidden = !previous;
}

function showSessions() {
  const snapshot = JSON.stringify([session?.id, busy, sessions.map(item => [item.id, item.name])]);
  if (snapshot === sessionsDrawn) return;
  sessionsDrawn = snapshot;
  $('sessions').replaceChildren(...sessions.map(item => {
    const choice = button(item.name, () => act(() => openSession(item.id)));
    if (item.id === session?.id) choice.setAttribute('aria-current', 'true');
    choice.disabled = busy;
    return choice;
  }));
}

function selection(label, value, selected, description, disabled = false) {
  const row = el('label', undefined, 'tick');
  const input = el('input');
  input.type = 'checkbox';
  input.value = value;
  input.checked = selected;
  input.disabled = disabled;
  const words = el('span', label);
  if (description) words.append(el('small', description));
  row.append(input, words);
  return row;
}

function drawAgents(previous) {
  $('agents').replaceChildren(...agents.map(agent =>
    selection(agent.name, agent.id, !agent.reason && (previous?.has(agent.id) ?? true), agent.reason || '', !!agent.reason)
  ));
  if (!agents.length) $('agents').append(el('p', 'No agents were found.', 'note'));
  updateWriter();
}
function updateWriter() {
  const selected = checked('agents');
  const writer = $('writer').value || '';
  $('writer').replaceChildren(new Option('Choose an agent', ''), ...agents.filter(agent => selected.includes(agent.id)).map(agent => new Option(agent.name, agent.id)));
  $('writer').value = selected.includes(writer) ? writer : agents.find(agent => agent.cloud && selected.includes(agent.id))?.id || selected[0] || '';
  drawControls();
}
async function availability() {
  const previous = agents.length ? new Set(checked('agents')) : undefined;
  ({agents} = await api(root + '/agents'));
  drawAgents(previous);
}
// Links and pictures in an answer stay plain words: an agent wrote them.
function written(text) {
  const box = Markdown(text, {embed:(at, name, alt) => at.append(alt || name), link:(at, to, label) => at.append(label === to ? to : label + ' (' + to + ')')});
  box.classList.add('answer-text');
  return box;
}
function drawRounds() {
  const runs = session?.runs || [];
  const snapshot = JSON.stringify(runs);
  if (roundsDrawn === snapshot) return;
  roundsDrawn = snapshot;
  const opened = new Set([...$('rounds').querySelectorAll('details[open]')].map(details => details.dataset.run));
  const groups = [];
  let phase, group;
  for (const run of runs) {
    if (run.phase !== phase) {
      phase = run.phase;
      group = el('section');
      group.append(el('h3', phases[phase] || phase));
      groups.push(group);
    }
    const title = (run.name || run.agent) + ' · ' + (runStatus[run.status] || run.status);
    if (run.answer) {
      const details = el('details', undefined, 'answer');
      details.dataset.run = run.id;
      details.open = opened.has(run.id);
      details.append(el('summary', title), written(run.answer));
      if (run.error) details.append(el('p', run.error, 'bad'));
      group.append(details);
    } else {
      const row = el('p', title, run.error ? 'bad' : 'note');
      if (run.error) row.append(' · ', run.error);
      group.append(row);
    }
  }
  $('rounds').replaceChildren(...groups);
}

function fillJobs(selected, choices = session?.firstJobs || []) {
  const jobs = [...new Set([...choices, ...(selected || [])])];
  $('jobs').replaceChildren(...jobs.map(job => selection(job, job, selected?.includes(job) ?? true)));
  if (!jobs.length) $('jobs').append(el('p', 'No first jobs were suggested.', 'note'));
}
const slug = name => name.normalize('NFKD').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase().slice(0, 100);
function ownerChoices(selected = $('owner').value) {
  const options = owners.map(owner => new Option(owner.login + (owner.type === 'org' ? ' (organization)' : ' (account)'), owner.login));
  if (selected && !owners.some(owner => owner.login === selected)) options.push(new Option(selected, selected));
  $('owner').replaceChildren(new Option('Choose an account or organization', ''), ...options);
  $('owner').value = selected || '';
}
async function checkOwners() {
  $('owner-note').textContent = 'Checking GitHub sign-in.';
  try {
    const data = await api(root + '/owners');
    owners = data.owners;
    ownerChoices($('owner').value || owners[0]?.login);
    $('owner-note').textContent = data.problem || (owners.length ? '' : 'No owners can create repositories. Check your GitHub account.');
  } catch (error) {
    $('owner-note').textContent = error.message;
  }
}
function readSetup() {
  return {
    name:$('project-name').value.trim(),
    parent:$('parent-folder').value.trim(),
    type:$('project-type').value,
    github:$('github').checked,
    owner:$('owner').value,
    repo:$('repo').value.trim(),
    visibility:$('visibility').value,
    jobs:checked('jobs'),
    share:$('share').checked
  };
}
function fillSetup(form = {}) {
  $('project-name').value = form.name ?? (session?.suggestedName || '').slice(0, 80);
  $('parent-folder').value = form.parent ?? usualFolder;
  $('project-type').value = form.type || 'godot';
  $('github').checked = !!form.github;
  ownerChoices(form.owner || '');
  nameBefore = $('project-name').value;
  $('repo').value = form.repo || slug(nameBefore);
  $('visibility').value = form.visibility || 'private';
  $('share').checked = !!form.share;
  fillJobs(form.jobs);
}
function showFolder() {
  const {parent, name} = readSetup();
  const separator = /\\|^[a-z]:/i.test(parent) ? '\\' : '/';
  $('full-folder').textContent = (!previewDirty && session?.preview?.plan?.path) || (parent && name ? parent.replace(/[\\/]+$/, '') + separator + name : 'Enter a project name and parent folder.');
}
function invalidatePreview() {
  previewDirty = true;
  drawControls();
}
function planList(folders = [], files = []) {
  const items = files.map(file => {
    const details = el('details');
    details.append(el('summary', file.path), el('pre', file.content));
    return details;
  });
  const dirs = folders.map(dir => {
    const details = el('details');
    const prefix = dir.replace(/[\\/]+$/, '') + '/';
    const children = [...folders, ...files.map(file => file.path)].filter(path => path.replaceAll('\\','/').startsWith(prefix.replaceAll('\\','/')));
    details.append(el('summary', prefix), children.length ? simpleList(children) : el('p', 'Empty folder', 'note'));
    return details;
  });
  return [...dirs, ...items];
}
function simpleList(values) {
  const list = el('ul');
  list.append(...values.map(value => el('li', value)));
  return list;
}
function drawPreview() {
  const preview = session?.preview, creation = session?.creation;
  const changed = previewDirty || briefDirty;
  const showing = preview?.plan && (!changed || !!creation);
  $('creation').hidden = !showing;
  if (!showing) return;
  const {plan} = preview;
  const snapshot = preview.token || JSON.stringify(plan);
  if (previewDrawn !== snapshot) {
    previewDrawn = snapshot;
    const content = $('preview-content');
    content.replaceChildren(el('p', plan.path));
    if (plan.form.github) {
      content.append(
        el('p', plan.form.owner + '/' + plan.form.repo + ' · ' + plan.form.visibility),
        el('p', 'GitHub creates the initial README on main. The app pushes playtest and records a creation reference for retries.', 'note')
      );
      if (plan.form.visibility === 'public') content.append(el('p', 'The brief and all repository files will be public.', 'bad'));
    } else {
      content.append(el('p', 'Local Git repository with the starter files on playtest.', 'note'));
    }
    if (plan.problems?.length) {
      const problems = simpleList(plan.problems);
      problems.className = 'bad';
      content.append(el('h4', 'Fix these before creating'), problems);
    }
    content.append(el('h4', 'Project files and folders'), ...planList(plan.folders, plan.files));
    content.append(el('h4', 'Board cards'), plan.form.jobs?.length ? simpleList(plan.form.jobs) : el('p', 'No cards selected.', 'note'));
    if (plan.form.share) {
      content.append(el('h4', 'Studio vault'), ...planList(plan.vaultFolders, plan.vaultFiles));
    } else {
      content.append(el('p', 'Project notes stay on this computer.', 'note'));
    }
  }
  const completed = creation?.completed || [];
  $('create-steps').replaceChildren(...completed.map(step => el('li', step + ' · Done')));
  const retry = creation?.status === 'failed';
  const running = creation?.status === 'running';
  const done = creation?.status === 'done';
  const step = creation?.step;
  $('create-status').textContent = running ? (step || 'Creating the project') + '…'
    : creating ? 'Checking and starting project setup…'
    : retry ? [step, creation.error].filter(Boolean).join(' · ')
    : done ? 'Project created on playtest.'
    : session.previewChanged ? 'The preview changed. Review it and press Create again when you are ready.' : '';
  $('create-status').classList.toggle('bad', retry);
  $('create').hidden = !!creation;
  $('create').disabled = busy || changed || !preview.token || !!plan.problems?.length;
  $('retry').hidden = !retry;
  $('retry').disabled = busy || !preview.token;
  $('open-project').hidden = !done;
}

function drawControls() {
  const draft = !session || session.status === 'draft';
  const locked = !!session?.creation;
  const pending = active();
  const canStart = draft || ['failed','interrupted','stopped'].includes(session?.status);
  const selected = checked('agents').length;
  const team = session?.agents?.length || session?.runs?.filter(run => run.phase === 'ideas').length || 0;
  $('new-session').disabled = busy || loading;
  $('idea-fields').disabled = !draft || busy || loading;
  $('agent-fields').disabled = !canStart || locked || busy || loading;
  $('agent-fields').hidden = !canStart || locked;
  $('save-session').hidden = !draft;
  $('save-session').disabled = busy || loading;
  $('start').hidden = !canStart || locked;
  $('start').textContent = draft ? 'Start' : 'Start again';
  $('start').disabled = loading || busy || !selected || !$('writer').value;
  $('write').hidden = locked || !['failed','interrupted','stopped'].includes(session?.status) || !session.runs.some(run => run.batch === session.batch && run.status === 'done' && run.phase === (session.revision ? 'revision' : 'ideas'));
  $('write').disabled = loading || busy || !$('writer').value;
  $('remove').hidden = !session || pending || session.creation?.status === 'running';
  $('remove').disabled = busy || loading;
  $('stop').hidden = !pending;
  $('stop').disabled = busy || session?.status === 'stopping';
  $('chat-note').hidden = !$('chat').value;
  $('run-count').hidden = $('start').hidden;
  $('run-count').textContent = selected ? 'Up to ' + (2 * selected + 1) + ' runs: two rounds and one brief. Cloud agents use their plans.' : 'Choose at least one available agent. Cloud agents use their plans.';
  $('brainstorm-status').textContent = session?.problem || sessionStatus[session?.status] || (session ? 'Session saved.' : '');
  $('brief-section').hidden = !session?.brief && (!session?.runs?.length || pending);
  $('brief').disabled = busy || pending || locked;
  $('comment').disabled = busy || pending || locked;
  $('save-brief').disabled = busy || pending || locked || !briefDirty;
  $('revise').disabled = busy || pending || locked || !team || !$('brief').value.trim() || !$('comment').value.trim();
  $('extra-count').textContent = team ? 'Up to ' + (team + 1) + ' runs with the same team, including an updated brief. Cloud agents use their plans.' : '';
  $('setup').hidden = !session?.brief && !locked;
  $('setup-fields').disabled = busy || pending || locked;
  $('github-fields').hidden = !$('github').checked;
  $('share-note').hidden = haveVault;
  $('preview').hidden = locked;
  $('preview').disabled = busy || pending || !session?.brief || briefDirty;
  $('preview-hint').textContent = briefDirty ? 'Save your brief to update the preview.'
    : session?.preview && previewDirty ? 'Check the preview again after changing the form.' : '';
  $('preview-hint').hidden = !$('preview-hint').textContent || locked;
  showFolder();
  drawPreview();
}

function take(next, initial = false) {
  const previous = session;
  const jobs = checked('jobs');
  session = next;
  if (next) {
    const listed = sessions.findIndex(item => item.id === next.id);
    if (listed < 0) sessions.unshift(next);
    else sessions[listed] = next;
  }
  if (initial) {
    previewDirty = briefDirty = false;
    $('session-name').value = next?.name || '';
    $('idea').value = next?.idea || '';
    $('chat').value = '';
    fillChats();
    $('comment').value = next?.comment || '';
    $('owner-note').textContent = '';
    fillSetup(next?.preview?.plan?.form);
    const team = next?.agents || next?.runs?.filter(run => run.phase === 'ideas').map(run => run.agent);
    if (team?.length) drawAgents(new Set(team));
    else drawAgents();
    $('writer').value = next?.writer || '';
  } else {
    if (next?.preview && next.preview.token !== previous?.preview?.token) {
      previewDirty = false;
      fillSetup(next.preview.plan.form);
    } else if (next?.brief && !previous?.brief) {
      fillSetup();
    } else if (JSON.stringify(next?.firstJobs) !== JSON.stringify(previous?.firstJobs)) {
      fillJobs(next.firstJobs.filter(job => !previous?.firstJobs?.includes(job) || jobs.includes(job)));
    }
  }
  if (!briefDirty) $('brief').value = next?.brief || '';
  showSessions();
  drawRounds();
  drawControls();
}
async function openSession(id) {
  const next = id ? await api(root + '/' + encodeURIComponent(id)) : null;
  history.replaceState(null, '', id ? '#' + id : location.pathname);
  take(next, true);
}
async function act(fn) {
  if (busy || loading) return;
  version++;
  busy = true;
  say();
  showSessions();
  drawControls();
  try {
    await fn();
  } catch (error) {
    say(error.message);
  } finally {
    busy = false;
    showSessions();
    drawControls();
  }
}
async function saveDraft() {
  const name = $('session-name').value.trim();
  if (!name) throw Error('Enter a session name.');
  const data = {name, idea:$('idea').value.trim(), chat:$('chat').value};
  const next = await api(session ? endpoint('edit') : root, data);
  history.replaceState(null, '', '#' + next.id);
  take(next);
}
async function send(action, data) {
  take(await api(endpoint(action), data));
}
async function create() {
  creating = true;
  drawControls();
  try {
    await send('create', {token:session.preview.token});
  } catch (error) {
    const next = await api(endpoint()).catch(() => null);
    if (next) take(next);
    throw error;
  } finally {
    creating = false;
    version++;
  }
}

$('new-session').onclick = async () => {
  await act(async () => {
    const list = await api(root);
    sessions = list.sessions;
    chats = list.chats;
    await openSession('');
  });
  if (!session) $('session-name').focus();
};
$('save-session').onclick = () => act(saveDraft);
$('chat').onchange = drawControls;
$('agents').onchange = updateWriter;
$('writer').onchange = drawControls;
$('refresh-agents').onclick = () => act(availability);
$('brainstorm').onsubmit = event => {
  event.preventDefault();
  const team = checked('agents'), writer = $('writer').value;
  void act(async () => {
    if (!$('idea').value.trim() && !$('chat').value) throw Error('Enter an idea or choose a saved chat.');
    if (!team.includes(writer)) throw Error('Choose who writes the brief.');
    if (!session || session.status === 'draft') await saveDraft();
    await send('start', {agents:team, writer});
  });
};
$('write').onclick = () => act(() => send('write', {writer:$('writer').value}));
$('remove').onclick = () => {
  if (!confirm('Delete “' + session.name + '” with its answers and brief?' + (session.creation ? ' The project it made stays.' : ''))) return;
  void act(async () => {
    const id = session.id;
    await api(endpoint('remove'), {confirm:true});
    sessions = sessions.filter(item => item.id !== id);
    await openSession('');
  });
};
$('stop').onclick = () => act(() => send('stop', {}));
$('brief').oninput = () => {
  briefDirty = $('brief').value !== (session?.brief || '');
  drawControls();
};
$('comment').oninput = drawControls;
$('save-brief').onclick = () => act(async () => {
  await send('edit', {brief:$('brief').value});
  briefDirty = false;
  previewDirty = true;
  take(session);
});
$('brief-form').onsubmit = event => {
  event.preventDefault();
  void act(async () => {
    await send('revise', {brief:$('brief').value, comment:$('comment').value});
    briefDirty = false;
    previewDirty = true;
    take(session);
  });
};
$('setup-fields').oninput = event => {
  // The repository follows the project's name until you give it one of its own.
  if (event.target.id === 'project-name' && $('repo').value === slug(nameBefore)) $('repo').value = slug($('project-name').value);
  nameBefore = $('project-name').value;
  invalidatePreview();
};
$('github').onchange = () => { if ($('github').checked) void act(checkOwners); };
$('check-github').onclick = () => act(checkOwners);
$('browse').onclick = () => act(async () => {
  const {path} = await api('/api/projects/pick', {});
  if (path) {
    $('parent-folder').value = path;
    invalidatePreview();
  }
});
$('setup-form').onsubmit = event => {
  event.preventDefault();
  const form = readSetup();
  void act(async () => {
    await send('preview', form);
    previewDirty = false;
  });
};
$('create').onclick = () => {
  if (!previewDirty && !briefDirty && !$('create').disabled) void act(create);
};
$('retry').onclick = () => act(create);
addEventListener('hashchange', () => {
  const id = location.hash.slice(1);
  if (id !== (session?.id || '')) void act(() => openSession(id));
});

async function refresh() {
  if ((busy && !creating) || loading || refreshing || !session) return;
  const turn = version;
  refreshing = true;
  try {
    const next = await api(endpoint());
    if (turn === version && (!busy || creating)) take(next);
  } catch (error) {
    if (turn === version) say(error.message);
  } finally {
    refreshing = false;
  }
}
addEventListener('panelshow', () => {
  void refresh();
  void fetch('/api/bootstrap').then(response => response.json()).then(bootstrap => {
    haveVault = !!bootstrap.state.hub;
    drawControls();
  }).catch(() => {});
});
setInterval(() => {
  if (!document.hidden && (creating || active() || session?.creation?.status === 'running')) void refresh();
}, 1500);
void (async () => {
  loading = true;
  drawControls();
  try {
    const bootstrap = await (await fetch('/api/bootstrap')).json();
    token = bootstrap.token;
    haveVault = !!bootstrap.state.hub;
    usualFolder = (bootstrap.state.projects.at(-1)?.path || '').replace(/[\\/][^\\/]*$/, '');
    const [list, settings] = await Promise.all([api(root), api('/api/settings')]);
    sessions = list.sessions;
    chats = list.chats;
    $('browse').hidden = !settings.desktop;
    await openSession(location.hash.slice(1));
    if (session?.runs?.length) {
      const next = await api(root + '/agents');
      agents = next.agents;
      take(session, true);
    } else {
      await availability();
    }
  } catch (error) {
    say(error.message);
  } finally {
    loading = false;
    showSessions();
    drawControls();
  }
})();
}
