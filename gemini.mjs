import { spawn as nodeSpawn } from 'node:child_process';

export const reviewArgs = Object.freeze([
  '--mode', 'plan',
  '--sandbox',
  '--input-format', 'text',
  '--output-format', 'stream-json',
  '--no-server'
]);

export const editArgs = Object.freeze([
  '--mode', 'accept-edits',
  '--sandbox',
  '--dangerously-skip-permissions',
  '--input-format', 'text',
  '--output-format', 'stream-json',
  '--disable-slash-commands',
  '--no-server'
]);

const validModelPattern = /^[a-zA-Z0-9._:-]{1,120}$/;

export function buildGeminiArgs(model, mode = 'review') {
  const base = mode === 'edit' ? [...editArgs] : [...reviewArgs];
  if (model !== undefined && model !== null && model !== '') {
    if (typeof model !== 'string' || !validModelPattern.test(model)) {
      throw Error('Invalid Gemini model identifier.');
    }
    return [...base, '--model', model];
  }
  return base;
}

function extractText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter(part => part && part.type === 'text' && typeof part.text === 'string')
      .map(part => part.text)
      .join('');
  }
  return '';
}

export async function runGeminiReview(
  executable,
  cwd,
  prompt,
  signal,
  { progress, answer },
  { model = null, mode = 'review', env = process.env, spawn = nodeSpawn } = {}
) {
  if (signal?.aborted) return;
  const prefix = mode === 'edit'
    ? 'Work only inside this isolated Git worktree. Follow repository instructions. Make only the requested edits and report changed files, checks run, and uncertainties.\n\n'
    : 'Repository review only. Read files within the selected repository. Follow repository instructions, but do not modify any file, execute write commands, read credentials, access unrelated folders, or perform external actions. Report evidence, uncertainty and recommendations.\n\n';
  const args = [...buildGeminiArgs(model, mode), '--print=' + prefix + prompt];
  progress(`Starting Antigravity ${mode === 'edit' ? 'worktree edit' : 'plan-mode review'}.\n`);
  const child = spawn(executable, args, {
    cwd,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false
  });
  const exit = new Promise((resolve, reject) => {
    child.once('error', () => reject(Error('Antigravity CLI could not start.')));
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
    if (event.event === 'step_update' && event.step_update) {
      const step = event.step_update;
      if (step.step_type === 'agent_response' && typeof step.text_delta === 'string') {
        streamedAnswer += step.text_delta;
        answer(streamedAnswer);
      } else if (step.step_type && step.state === 'DONE') {
        progress(`Antigravity: ${step.step_type} done.\n`);
      }
      return;
    }
    if (event.event === 'result' && event.result) {
      if (event.result.status && event.result.status !== 'SUCCESS') {
        errorResult = true;
        errorMessage = event.result.error || event.result.message || `Antigravity finished with status ${event.result.status}`;
        return;
      }
      if (typeof event.result.response === 'string') {
        finalResult = event.result.response.trim();
        answer(finalResult);
      }
      return;
    }
    if (event.event === 'error') {
      errorResult = true;
      errorMessage = event.message || event.error?.message || '';
      return;
    }
    if (event.type === 'assistant') {
      progress('Antigravity response or read-tool event received.\n');
      const chunk = extractText(event.message?.content);
      if (chunk) {
        streamedAnswer = (streamedAnswer ? streamedAnswer + '\n' : '') + chunk;
        answer(streamedAnswer);
      }
      return;
    }
    if (event.type === 'error') {
      errorResult = true;
      if (typeof event.message === 'string') errorMessage = event.message;
      else if (typeof event.error?.message === 'string') errorMessage = event.error.message;
      return;
    }
    if (event.type === 'result') {
      if (event.is_error === true || (event.subtype && event.subtype !== 'success')) {
        errorResult = true;
        if (typeof event.result === 'string') errorMessage = event.result;
        return;
      }
      if (typeof event.result === 'string') {
        finalResult = event.result;
        answer(finalResult);
      }
    }
  }

  try {
    child.stdout.setEncoding('utf8');
    for await (const chunk of child.stdout) {
      buffer += chunk;
      if (buffer.length > 4 * 1024 * 1024) {
        child.kill();
        throw Error('Antigravity output exceeded the supported event size.');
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
        'Antigravity review did not produce a successful result. Check your sign-in, model availability, and supported CLI flags.'
      );
    }
  } finally {
    signal?.removeEventListener('abort', abort);
    if (child.exitCode === null && child.signalCode === null) child.kill();
    await exit.catch(() => { });
  }
}
