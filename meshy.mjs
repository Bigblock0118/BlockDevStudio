export const MESHY_TEXT_TO_3D_URL = 'https://api.meshy.ai/openapi/v2/text-to-3d';

export function preflightMeshy(env = process.env) {
  const key = typeof env.MESHY_API_KEY === 'string' ? env.MESHY_API_KEY.trim() : '';
  if (!key) {
    throw Error('MESHY_API_KEY is not set in the environment. Set it before starting BlockDevStudio to use Meshy AI.');
  }
  return key;
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(Error('Cancelled'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(Error('Cancelled'));
    }
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function runMeshyTextTo3D(
  prompt,
  signal,
  { progress, answer },
  {
    env = process.env,
    fetchImpl = fetch,
    endpoint = MESHY_TEXT_TO_3D_URL,
    pollIntervalMs = 3000,
    maxPolls = 120
  } = {}
) {
  const apiKey = preflightMeshy(env);
  if (signal?.aborted) return;

  progress('Submitting Text-to-3D job to Meshy AI.\n');
  const createRes = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      mode: 'preview',
      prompt,
      ai_model: 'latest'
    }),
    signal,
    redirect: 'error'
  });

  if (!createRes.ok) {
    const errBody = await createRes.text().catch(() => '');
    throw Error(`Meshy AI returned ${createRes.status}${errBody ? ': ' + errBody.slice(0, 300) : ''}`);
  }
  const created = await createRes.json();
  const taskId = created?.result;
  if (typeof taskId !== 'string' || !taskId) {
    throw Error('Meshy AI did not return a valid task ID.');
  }
  progress(`Meshy task created: ${taskId}. Polling status...\n`);

  for (let i = 0; i < maxPolls; i++) {
    if (signal?.aborted) return;
    await sleep(pollIntervalMs, signal);

    const statusRes = await fetchImpl(`${endpoint}/${encodeURIComponent(taskId)}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
      signal,
      redirect: 'error'
    });
    if (!statusRes.ok) {
      throw Error(`Meshy AI status check returned ${statusRes.status}`);
    }
    const data = await statusRes.json();
    const status = String(data?.status || '').toUpperCase();
    if (status === 'SUCCEEDED') {
      const urls = data.model_urls || {};
      const lines = [
        `Meshy AI Text-to-3D completed (task ${taskId}).`,
        '',
        'Downloadable formats:'
      ];
      for (const [fmt, url] of Object.entries(urls)) {
        if (typeof url === 'string' && url) lines.push(`- ${fmt}: ${url}`);
      }
      if (typeof data.thumbnail_url === 'string' && data.thumbnail_url) {
        lines.push(`- thumbnail: ${data.thumbnail_url}`);
      }
      answer(lines.join('\n'));
      progress('Meshy AI 3D asset generation succeeded.\n');
      return;
    }
    if (status === 'FAILED' || status === 'CANCELED' || status === 'EXPIRED') {
      throw Error(data?.task_error?.message || `Meshy AI task ${status.toLowerCase()}.`);
    }
    progress(`Meshy status: ${status || 'PENDING'}${typeof data?.progress === 'number' ? ` (${data.progress}%)` : ''}\n`);
  }
  throw Error('Meshy AI generation timed out while polling.');
}
