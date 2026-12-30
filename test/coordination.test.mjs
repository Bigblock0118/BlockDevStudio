import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  gameTemplates,
  getGitHubDiscovery,
  getGpuTelemetry,
  listVaultNotes,
  readScopedVaultNote,
  buildHandoffMarkdown
} from '../coordination.mjs';

test('gameTemplates covers graphics, animation, progression, multiplayer, and qa', () => {
  assert.deepEqual(
    gameTemplates.map(t => t.id),
    ['graphics', 'animation', 'progression', 'multiplayer', 'qa']
  );
});

test('getGitHubDiscovery parses read-only PR and issue lists', async () => {
  const gh = await getGitHubDiscovery(process.cwd(), {
    execImpl: async (_cmd, args) => {
      if (args[0] === 'pr') return { stdout: JSON.stringify([{ number: 12, title: 'Fix crafting', url: 'https://github.com/org/repo/pull/12' }]) };
      return { stdout: JSON.stringify([{ number: 34, title: 'Desync bug', url: 'https://github.com/org/repo/issues/34' }]) };
    }
  });
  if (gh.available) {
    assert.equal(gh.prs[0].number, 12);
    assert.equal(gh.issues[0].number, 34);
  }
});

test('getGpuTelemetry parses nvidia-smi csv output when available', async () => {
  const gpu = await getGpuTelemetry({
    execImpl: async () => ({ stdout: 'NVIDIA GeForce RTX 4070, 2048, 12288, 15, 48\n' })
  });
  if (gpu.available) {
    assert.equal(gpu.gpus[0].name, 'NVIDIA GeForce RTX 4070');
    assert.equal(gpu.gpus[0].memoryUsedMb, 2048);
    assert.equal(gpu.gpus[0].memoryTotalMb, 12288);
  }
});

test('Obsidian vault listing and scoped note reading block path traversal', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'forge-vault-'));
  const vault = path.join(tmp, 'vault');
  try {
    await mkdir(path.join(vault, 'notes'), { recursive: true });
    await writeFile(path.join(tmp, 'secret.md'), 'outside');
    await writeFile(path.join(vault, 'notes', 'design.md'), '# Design\nCrafting rules');

    const notes = await listVaultNotes(vault);
    assert.deepEqual(notes, ['notes/design.md']);

    const read = await readScopedVaultNote(vault, 'notes/design.md');
    assert.match(read.content, /Crafting rules/);

    await assert.rejects(readScopedVaultNote(vault, '../secret.md'), /inside the configured Obsidian vault/);
    await assert.rejects(readScopedVaultNote(vault, 'notes/design.txt'), /Invalid vault note path/);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('buildHandoffMarkdown includes prompt, response, test result, and diff', () => {
  const md = buildHandoffMarkdown(
    {
      id: 't1',
      title: 'Fix save path',
      provider: 'claude',
      mode: 'edit',
      status: 'completed',
      branch: 'bds/t1',
      prompt: 'Fix it',
      answer: 'Fixed.',
      testResult: { status: 'passed', command: 'node --test', ranAt: '2026-12-30T00:00:00Z', output: 'ok' }
    },
    { name: 'Stone and Embers', path: 'C:\\repo' },
    { available: true, status: 'M save.gd', diff: '+fixed' }
  );
  assert.match(md, /# Agent Handoff: Fix save path/);
  assert.match(md, /`PASSED` \(`node --test`\)/);
  assert.match(md, /\+fixed/);
});
