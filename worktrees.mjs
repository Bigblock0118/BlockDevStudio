import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { readFile, rm, stat } from 'node:fs/promises';
import { findCommand, nativeExecutable } from './providers.mjs';

const exec = promisify(execFile);

function requireGit() {
  const git = findCommand(['git']);
  if (!nativeExecutable(git)) throw Error('Native git executable not found.');
  return git;
}

export function worktreeBranchName(taskId) {
  const clean = String(taskId).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 12);
  if (!clean) throw Error('Invalid task ID for worktree branch.');
  return 'bds/' + clean;
}

export async function createTaskWorktree(projectPath, dataDir, taskId, { execImpl = exec } = {}) {
  const git = requireGit();
  const branch = worktreeBranchName(taskId);
  const worktreePath = path.join(dataDir, 'worktrees', String(taskId).replace(/[^a-zA-Z0-9-]/g, ''));
  await execImpl(git, ['-C', projectPath, 'worktree', 'add', '-b', branch, worktreePath, 'HEAD'], {
    timeout: 15000,
    windowsHide: true
  });
  return { branch, worktreePath };
}

export async function inspectTaskWorktree(worktreePath, { execImpl = exec } = {}) {
  if (!worktreePath) return { available: false, status: '', diff: '' };
  const git = requireGit();
  try {
    const { stdout: status } = await execImpl(
      git,
      ['-C', worktreePath, 'status', '--porcelain', '--untracked-files=normal'],
      { timeout: 8000, maxBuffer: 1024 * 1024, windowsHide: true }
    );
    const { stdout: diff } = await execImpl(
      git,
      ['-C', worktreePath, 'diff', 'HEAD'],
      { timeout: 10000, maxBuffer: 2 * 1024 * 1024, windowsHide: true }
    );
    return { available: true, status: status.trim(), diff };
  } catch (e) {
    return { available: false, status: '', diff: '', error: e.message };
  }
}

export async function removeTaskWorktree(projectPath, worktreePath, { execImpl = exec } = {}) {
  if (!worktreePath) return;
  try {
    if (projectPath) {
      const git = requireGit();
      await execImpl(git, ['-C', projectPath, 'worktree', 'remove', '--force', worktreePath], {
        timeout: 10000,
        windowsHide: true
      });
    }
  } catch {
    await rm(worktreePath, { recursive: true, force: true }).catch(() => {});
  }
}

export async function detectWorktreeTestCommand(worktreePath) {
  try {
    const pkgRaw = await readFile(path.join(worktreePath, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw);
    const testScript = pkg?.scripts?.test;
    if (typeof testScript === 'string' && testScript.trim() === 'node --test') {
      return { command: process.execPath, args: ['--test'], label: 'node --test' };
    }
    const npm = findCommand(['npm']);
    if (nativeExecutable(npm) && typeof testScript === 'string' && testScript.trim() && !testScript.includes('no test specified')) {
      return { command: npm, args: ['test'], label: 'npm test' };
    }
  } catch {}
  try {
    await stat(path.join(worktreePath, 'project.godot'));
    const godot = findCommand(['Godot_v4.8-stable_win64_console', 'godot4', 'godot']);
    if (nativeExecutable(godot)) {
      return { command: godot, args: ['--headless', '--quit'], label: 'godot --headless --quit' };
    }
  } catch {}
  return null;
}

export async function runWorktreeTests(worktreePath, { execImpl = exec } = {}) {
  if (!worktreePath) throw Error('Task does not have an isolated worktree.');
  const detected = await detectWorktreeTestCommand(worktreePath);
  if (!detected) {
    throw Error('No allowlisted test runner detected in this worktree (supports node --test, native npm test, or headless Godot).');
  }
  const ranAt = new Date().toISOString();
  try {
    const { stdout, stderr } = await execImpl(detected.command, detected.args, {
      cwd: worktreePath,
      timeout: 60000,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
      shell: false
    });
    return {
      status: 'passed',
      command: detected.label,
      output: ((stdout || '') + (stderr ? '\n' + stderr : '')).trim().slice(-20000),
      ranAt
    };
  } catch (e) {
    const out = ((e.stdout || '') + (e.stderr ? '\n' + e.stderr : '') || e.message).trim().slice(-20000);
    return {
      status: 'failed',
      command: detected.label,
      output: out,
      ranAt
    };
  }
}

export async function changedWorktreeFiles(worktreePath, { execImpl = exec } = {}) {
  if (!worktreePath) return [];
  try {
    const git = requireGit();
    const { stdout } = await execImpl(
      git,
      ['-C', worktreePath, 'status', '--porcelain', '--untracked-files=normal'],
      { timeout: 6000, maxBuffer: 512 * 1024, windowsHide: true }
    );
    return stdout
      .split(/\r?\n/)
      .filter(Boolean)
      .map(line => line.slice(3).trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export async function detectTaskConflicts(tasks, targetTask, { execImpl = exec } = {}) {
  if (!targetTask || targetTask.mode !== 'edit' || !targetTask.projectId) {
    return { warnings: [], conflictingTasks: [] };
  }
  const peers = tasks.filter(
    t => t.id !== targetTask.id &&
      t.projectId === targetTask.projectId &&
      t.mode === 'edit' &&
      (t.status === 'running' || t.status === 'queued' || !!t.worktreePath)
  );
  const warnings = [];
  const conflictingTasks = [];
  const targetFiles = targetTask.worktreePath
    ? new Set(await changedWorktreeFiles(targetTask.worktreePath, { execImpl }))
    : new Set();

  for (const peer of peers) {
    const peerFiles = peer.worktreePath
      ? await changedWorktreeFiles(peer.worktreePath, { execImpl })
      : [];
    const overlap = targetFiles.size > 0
      ? peerFiles.filter(f => targetFiles.has(f))
      : [];
    conflictingTasks.push({
      id: peer.id,
      title: peer.title,
      status: peer.status,
      branch: peer.branch || null,
      overlap
    });
    if (overlap.length > 0) {
      warnings.push(`Overlapping modified files with "${peer.title}" (${peer.branch || peer.status}): ${overlap.join(', ')}`);
    } else {
      warnings.push(`Another edit task exists for this repository: "${peer.title}" (${peer.status}${peer.branch ? ', ' + peer.branch : ''}).`);
    }
  }
  return { warnings, conflictingTasks };
}
