import { spawn as nodeSpawn } from 'node:child_process';

export const reviewArgs = Object.freeze([
  '--mode', 'plan',
  '--output-format', 'json',
  '--no-ask-user',
  '--disable-builtin-mcps',
  '--disallow-temp-dir',
  '--allow-all-tools',
  '--deny-tool', 'write',
  '--deny-tool', 'shell'
]);

export const editArgs = Object.freeze([
  '--mode', 'autopilot',
  '--output-format', 'json',
  '--no-ask-user',
  '--disable-builtin-mcps',
  '--disallow-temp-dir',
  '--allow-all-tools',
  '--deny-tool', 'shell'
]);

export function buildCopilotArgs(cwd, prompt, mode = 'review') {
  const base = mode === 'edit' ? editArgs : reviewArgs;
  const instruction = (mode === 'edit'
    ? 'Work only inside this isolated Git worktree. Follow repository instructions. Make only the requested edits and report changed files and uncertainties.\n\n'
    : 'Repository review only. Read files within the selected repository. Follow repository instructions, but do not modify any file, execute write or shell commands, read credentials, access unrelated folders, or perform external actions. Report evidence, uncertainty and recommendations.\n\n') +
    prompt;
  return ['-C', cwd, ...base, '-p', instruction];
}

function extractText(event) {
  if (typeof event?.data?.content === 'string') return event.data.content;
  if (typeof event?.content === 'string') return event.content;
  if (typeof event?.message?.content === 'string') return event.message.content;
  if (Array.isArray(event?.message?.content)) {
    return event.message.content
      .filter(part => part && part.type === 'text' && typeof part.text === 'string')
      .map(part => part.text)
      .join('');
  }
  if (typeof event?.text === 'string') return event.text;
  return '';
}

export async function runCopilotReview(
  executable,
  cwd,
  prompt,
  signal,
  { progress, answer },
  { mode = 'review', env = process.env, spawn = nodeSpawn } = {}
) {
  if (signal?.aborted) return;
  const args = buildCopilotArgs(cwd, prompt, mode);
  progress(`Starting GitHub Copilot ${mode === 'edit' ? 'worktree edit' : 'plan-mode review'}.\n`);
  const child = spawn(executable, args, {
    cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false
  });
  const exit = new Promise((resolve, reject) => {
    child.once('error', () => reject(Error('GitHub Copilot CLI could not start.')));
    child.once('close', resolve);
  });
  void exit.catch(() => { });
  let stderrTail = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', chunk => {
    stderrTail = (stderrTail + chunk).slice(-2000);
  });

  const abort = () => child.kill();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();

  let buffer = '';
  let finalResult = null;
  let streamedAnswer = '';
  let errorResult = false;
  let errorMessage = '';

  function handle(line) {
    if (!line.trim()) return;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return;
    }
    if (event.type === 'tool.execution_start' || event.type === 'tool.execution_complete') {
      progress('Copilot read-tool event received.\n');
      return;
    }
    if (event.type === 'error') {
      errorResult = true;
      if (typeof event.message === 'string') errorMessage = event.message;
      else if (typeof event.data?.message === 'string') errorMessage = event.data.message;
      return;
    }
    if (event.type === 'result') {
      if (event.is_error === true || (typeof event.exitCode === 'number' && event.exitCode !== 0)) {
        errorResult = true;
        if (typeof event.result === 'string') errorMessage = event.result;
        return;
      }
      if (typeof event.result === 'string') {
        finalResult = event.result;
        answer(finalResult);
      }
      return;
    }
    if (event.type === 'assistant.message' || event.type === 'message' || event.type === 'assistant') {
      const text = extractText(event);
      if (text) {
        progress('Copilot response received.\n');
        streamedAnswer = (streamedAnswer ? streamedAnswer + '\n' : '') + text;
        answer(streamedAnswer);
      }
    }
  }

  try {
    child.stdout.setEncoding('utf8');
    for await (const chunk of child.stdout) {
      buffer += chunk;
      if (buffer.length > 4 * 1024 * 1024) {
        child.kill();
        throw Error('GitHub Copilot output exceeded the supported event size.');
      }
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        handle(buffer.slice(0, i));
        buffer = buffer.slice(i + 1);
      }
    }
    handle(buffer);
    const code = await exit;
    const hasAnswer = finalResult !== null || streamedAnswer.length > 0;
    if (!signal?.aborted && (code !== 0 || errorResult || !hasAnswer)) {
      throw Error(
        errorMessage ||
        stderrTail.trim() ||
        'GitHub Copilot review did not produce a successful result. Check your GitHub sign-in, organization policy, and supported CLI flags.'
      );
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exit.catch(() => { });
  }
}
