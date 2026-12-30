import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { findCommand, nativeExecutable } from './providers.mjs';

const exec = promisify(execFile);

export const gameTemplates = Object.freeze([
  {
    id: 'graphics',
    label: 'Graphics & Shaders',
    title: 'Audit rendering & shader pipeline',
    prompt: 'Review rendering, shaders, materials, and draw-call or LOD bottlenecks in the selected repository. Report file paths, exact symbols, and concrete optimization steps.'
  },
  {
    id: 'animation',
    label: 'Animation & Rigging',
    title: 'Review animation state machine',
    prompt: 'Inspect animation trees, blend spaces, bone attachments, and transition timing for visual glitches or stuck states. Cite exact scene/script locations.'
  },
  {
    id: 'progression',
    label: 'Progression & Balance',
    title: 'Audit crafting & progression curve',
    prompt: 'Review crafting recipes, resource costs, unlock gates, and progression pacing. Flag soft-locks, unreachable tiers, or inconsistent data tables.'
  },
  {
    id: 'multiplayer',
    label: 'Multiplayer & Sync',
    title: 'Audit network replication & authority',
    prompt: 'Inspect RPCs, state synchronization, authority checks, and race conditions in multiplayer code. Highlight desync risks and missing validation.'
  },
  {
    id: 'qa',
    label: 'QA & Regression Plan',
    title: 'Build targeted QA checklist',
    prompt: 'Identify high-risk gameplay paths, save/load edge cases, and missing automated tests. Produce a prioritized QA checklist with reproduction steps.'
  }
]);

export async function getGitHubDiscovery(projectPath, { execImpl = exec } = {}) {
  const gh = findCommand(['gh']);
  if (!nativeExecutable(gh)) {
    return { available: false, error: 'GitHub CLI (gh) not found.', prs: [], issues: [] };
  }
  try {
    const [prRes, issueRes] = await Promise.all([
      execImpl(gh, ['pr', 'list', '--state', 'open', '--limit', '10', '--json', 'number,title,headRefName,author,url'], {
        cwd: projectPath,
        timeout: 10000,
        maxBuffer: 512 * 1024,
        windowsHide: true,
        shell: false
      }),
      execImpl(gh, ['issue', 'list', '--state', 'open', '--limit', '10', '--json', 'number,title,labels,url'], {
        cwd: projectPath,
        timeout: 10000,
        maxBuffer: 512 * 1024,
        windowsHide: true,
        shell: false
      })
    ]);
    return {
      available: true,
      prs: JSON.parse(prRes.stdout || '[]'),
      issues: JSON.parse(issueRes.stdout || '[]')
    };
  } catch (e) {
    return {
      available: false,
      error: (e.stderr || e.message || 'Could not query GitHub CLI.').trim(),
      prs: [],
      issues: []
    };
  }
}

export async function getGpuTelemetry({ execImpl = exec } = {}) {
  const smi = findCommand(['nvidia-smi']);
  if (!nativeExecutable(smi)) {
    return { available: false, gpus: [] };
  }
  try {
    const { stdout } = await execImpl(
      smi,
      ['--query-gpu=name,memory.used,memory.total,utilization.gpu,temperature.gpu', '--format=csv,noheader,nounits'],
      { timeout: 4000, maxBuffer: 64 * 1024, windowsHide: true, shell: false }
    );
    const gpus = stdout
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean)
      .map(line => {
        const [name, usedMb, totalMb, utilPct, tempC] = line.split(',').map(s => s.trim());
        return {
          name,
          memoryUsedMb: Number(usedMb) || 0,
          memoryTotalMb: Number(totalMb) || 0,
          utilizationPct: Number(utilPct) || 0,
          temperatureC: Number(tempC) || 0
        };
      });
    return { available: gpus.length > 0, gpus };
  } catch {
    return { available: false, gpus: [] };
  }
}

export async function listVaultNotes(vaultPath, { maxFiles = 60 } = {}) {
  if (!vaultPath) return [];
  const root = await realpath(vaultPath);
  const notes = [];
  async function walk(dir) {
    if (notes.length >= maxFiles) return;
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (notes.length >= maxFiles) return;
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
        notes.push(path.relative(root, full).replaceAll('\\', '/'));
      }
    }
  }
  await walk(root);
  return notes.sort();
}

export async function readScopedVaultNote(vaultPath, relativeNotePath, { maxChars = 6000 } = {}) {
  if (!vaultPath || !relativeNotePath || path.isAbsolute(relativeNotePath) || !/\.md$/i.test(relativeNotePath)) {
    throw Error('Invalid vault note path.');
  }
  const root = await realpath(vaultPath);
  const resolved = await realpath(path.resolve(root, relativeNotePath));
  const rel = path.relative(root, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || !/\.md$/i.test(resolved)) {
    throw Error('Note path must stay inside the configured Obsidian vault.');
  }
  if (!(await stat(resolved)).isFile()) throw Error('Note file not found.');
  const content = await readFile(resolved, 'utf8');
  return {
    path: rel.replaceAll('\\', '/'),
    content: content.slice(0, maxChars),
    truncated: content.length > maxChars
  };
}

export function buildHandoffMarkdown(task, project, diffInfo = null) {
  const lines = [
    `# Agent Handoff: ${task.title}`,
    '',
    `- **Task ID:** \`${task.id}\``,
    `- **Provider:** \`${task.provider}\`${task.profile ? ` (profile: \`${task.profile}\`)` : ''}`,
    `- **Mode:** \`${task.mode || 'review'}\``,
    `- **Status:** \`${task.status}\``,
    `- **Repository:** ${project ? `\`${project.name}\` (\`${project.path}\`)` : 'None'}`,
    task.branch ? `- **Worktree Branch:** \`${task.branch}\`` : null,
    task.startedAt ? `- **Started:** ${task.startedAt}` : null,
    task.finishedAt ? `- **Finished:** ${task.finishedAt}` : null,
    '',
    '## Prompt',
    task.prompt,
    '',
    '## Response & Evidence',
    task.answer || '_No response recorded._'
  ].filter(v => v !== null);

  if (task.testResult) {
    lines.push(
      '',
      '## Worktree Test Verification',
      `- **Result:** \`${task.testResult.status.toUpperCase()}\` (\`${task.testResult.command}\`)`,
      `- **Ran at:** ${task.testResult.ranAt}`,
      '```text',
      task.testResult.output || '(no output)',
      '```'
    );
  }
  if (diffInfo?.available) {
    lines.push(
      '',
      '## Worktree Git Status & Diff',
      '```diff',
      (diffInfo.status ? diffInfo.status + '\n\n' : '') + (diffInfo.diff || '(no diff)'),
      '```'
    );
  }
  return lines.join('\n') + '\n';
}
