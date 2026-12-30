import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { reviewArgs as geminiArgs, editArgs as geminiEditArgs, buildGeminiArgs, runGeminiReview } from '../gemini.mjs';
import { reviewArgs as copilotArgs, editArgs as copilotEditArgs, buildCopilotArgs, runCopilotReview } from '../copilot.mjs';
import { getGeminiModels } from '../providers.mjs';
import { preflightMeshy, runMeshyTextTo3D } from '../meshy.mjs';
import { createTaskWorktree, inspectTaskWorktree, removeTaskWorktree, worktreeBranchName, detectWorktreeTestCommand, runWorktreeTests, detectTaskConflicts } from '../worktrees.mjs';

function createMockSpawn(onSpawn) {
  return (executable, args, options) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.exitCode = null;
    child.signalCode = null;
    child.kill = () => {
      if (child.exitCode === null && child.signalCode === null) {
        child.signalCode = 'SIGTERM';
        child.stdout.end();
        child.stderr.end();
        child.emit('close', null);
      }
      return true;
    };
    queueMicrotask(() => onSpawn({ executable, args, options, child }));
    return child;
  };
}

test('Antigravity review args enforce plan mode, sandbox, and disable dangerous flags', () => {
  assert.equal(geminiArgs[geminiArgs.indexOf('--mode') + 1], 'plan');
  assert.equal(geminiArgs[geminiArgs.indexOf('--output-format') + 1], 'stream-json');
  assert.ok(geminiArgs.includes('--sandbox'));
  assert.ok(!geminiArgs.includes('--dangerously-skip-permissions'));
  assert.deepEqual(buildGeminiArgs('gemini-4-hydrogen-medium').slice(-2), ['--model', 'gemini-4-hydrogen-medium']);
  assert.throws(() => buildGeminiArgs('bad model; rm -rf'), /Invalid Gemini model/);
});

test('Copilot review args enforce plan mode, json output, and deny write/shell tools', () => {
  assert.equal(copilotArgs[copilotArgs.indexOf('--mode') + 1], 'plan');
  assert.equal(copilotArgs[copilotArgs.indexOf('--output-format') + 1], 'json');
  assert.ok(copilotArgs.includes('--no-ask-user'));
  assert.ok(copilotArgs.includes('--disable-builtin-mcps'));
  assert.ok(copilotArgs.includes('--disallow-temp-dir'));
  assert.ok(copilotArgs.includes('--allow-all-tools'));
  assert.ok(!copilotArgs.includes('--allow-all'));
  assert.ok(!copilotArgs.includes('--yolo'));
  assert.ok(copilotArgs.includes('write'));
  assert.ok(copilotArgs.includes('shell'));
  const args = buildCopilotArgs('C:\\repo', 'Check tests');
  assert.equal(args[0], '-C');
  assert.equal(args[1], 'C:\\repo');
  assert.equal(args[args.length - 2], '-p');
  assert.match(args[args.length - 1], /Check tests$/);
});

test('runGeminiReview streams assistant and result events and respects cancellation', async () => {
  const logs = [];
  let finalAnswer = '';
  let seenArgs = null;
  let seenPrompt = '';
  const mockSpawn = createMockSpawn(({ args, options, child }) => {
    seenArgs = args;
    assert.equal(options.shell, false);
    const printArg = args.find(a => a.startsWith('--print=')) || '';
    seenPrompt = printArg.slice('--print='.length);
    child.stdout.write(JSON.stringify({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'Antigravity ' } }) + '\n');
    child.stdout.write(JSON.stringify({ event: 'step_update', step_update: { step_type: 'agent_response', text_delta: 'audit complete.' } }) + '\n');
    child.stdout.write(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: 'Antigravity audit complete.\n' } }) + '\n');
    child.exitCode = 0;
    child.stdout.end();
    child.stderr.end();
    child.emit('close', 0);
  });

  const controller = new AbortController();
  await runGeminiReview(
    'agy.exe',
    process.cwd(),
    'Audit crafting system',
    controller.signal,
    { progress: msg => logs.push(msg), answer: ans => { finalAnswer = ans; } },
    { model: 'gemini-4-hydrogen-medium', spawn: mockSpawn }
  );

  assert.ok(seenArgs.includes('--model'));
  assert.match(seenPrompt, /Audit crafting system/);
  assert.equal(finalAnswer, 'Antigravity audit complete.');
  assert.ok(logs.some(l => l.includes('Starting Antigravity')));

  const abortController = new AbortController();
  const hangingSpawn = createMockSpawn(() => {
    abortController.abort();
  });
  await runGeminiReview(
    'agy.exe',
    process.cwd(),
    'Cancel me',
    abortController.signal,
    { progress: () => { }, answer: () => { } },
    { spawn: hangingSpawn }
  );
  assert.equal(abortController.signal.aborted, true);
});

test('runCopilotReview handles JSONL events, errors, and cancellation', async () => {
  const logs = [];
  let finalAnswer = '';
  const mockSpawn = createMockSpawn(({ args, options, child }) => {
    assert.equal(options.shell, false);
    assert.ok(args.includes('--deny-tool'));
    child.stdout.write(JSON.stringify({ type: 'tool.execution_start' }) + '\n');
    child.stdout.write(JSON.stringify({ type: 'assistant.message', data: { content: 'Copilot audit complete.' } }) + '\n');
    child.exitCode = 0;
    child.stdout.end();
    child.stderr.end();
    child.emit('close', 0);
  });

  await runCopilotReview(
    'copilot.exe',
    process.cwd(),
    'Audit save system',
    new AbortController().signal,
    { progress: msg => logs.push(msg), answer: ans => { finalAnswer = ans; } },
    { spawn: mockSpawn }
  );

  assert.equal(finalAnswer, 'Copilot audit complete.');
  assert.ok(logs.some(l => l.includes('Copilot read-tool event received.')));

  const errorSpawn = createMockSpawn(({ child }) => {
    child.stdout.write(JSON.stringify({ type: 'error', message: 'Copilot policy blocked request.' }) + '\n');
    child.exitCode = 1;
    child.stdout.end();
    child.stderr.end();
    child.emit('close', 1);
  });

  await assert.rejects(
    runCopilotReview(
      'copilot.exe',
      process.cwd(),
      'Audit save system',
      new AbortController().signal,
      { progress: () => { }, answer: () => { } },
      { spawn: errorSpawn }
    ),
    /Copilot policy blocked request/
  );
});

test('getGeminiModels parses tab-separated model IDs and labels without shell', async () => {
  const models = await getGeminiModels('agy.exe', {
    execImpl: async () => ({
      stdout: 'Fetching available models...\ngemini-4-hydrogen-medium\tGemini Hydrogen (Medium)\ninvalid model!\tIgnored\n'
    })
  });
  assert.deepEqual(models, [{ id: 'gemini-4-hydrogen-medium', label: 'Gemini Hydrogen (Medium)' }]);
});

test('edit args enable scoped edits while preserving sandbox and shell restrictions', () => {
  assert.equal(geminiEditArgs[geminiEditArgs.indexOf('--mode') + 1], 'accept-edits');
  assert.ok(geminiEditArgs.includes('--sandbox'));
  assert.ok(copilotEditArgs.includes('--allow-all-tools'));
  assert.equal(copilotEditArgs[copilotEditArgs.indexOf('--deny-tool') + 1], 'shell');
});

test('isolated Git worktree lifecycle creates, inspects diff, and cleans up safely', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'forge-wt-'));
  const repo = path.join(tmp, 'repo');
  const dataDir = path.join(tmp, 'data');
  try {
    execFileSync('git', ['init', '-q', repo]);
    execFileSync('git', ['-C', repo, 'config', 'user.email', 'test@example.com']);
    execFileSync('git', ['-C', repo, 'config', 'user.name', 'Test']);
    await writeFile(path.join(repo, 'README.md'), 'initial\n');
    execFileSync('git', ['-C', repo, 'add', 'README.md']);
    execFileSync('git', ['-C', repo, 'commit', '-q', '-m', 'init']);

    const wt = await createTaskWorktree(repo, dataDir, 'task-1234-5678');
    assert.equal(wt.branch, worktreeBranchName('task-1234-5678'));
    await writeFile(path.join(wt.worktreePath, 'README.md'), 'edited in worktree\n');
    assert.equal(await readFile(path.join(repo, 'README.md'), 'utf8'), 'initial\n');

    const diffInfo = await inspectTaskWorktree(wt.worktreePath);
    assert.equal(diffInfo.available, true);
    assert.match(diffInfo.status, /M README\.md/);
    assert.match(diffInfo.diff, /edited in worktree/);

    await removeTaskWorktree(repo, wt.worktreePath);
    const after = await inspectTaskWorktree(wt.worktreePath);
    assert.equal(after.available, false);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('worktree test runner detects node --test and conflict detector flags overlapping files', async () => {
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'forge-wt-test-'));
  const repo = path.join(tmp, 'repo');
  const dataDir = path.join(tmp, 'data');
  try {
    execFileSync('git', ['init', '-q', repo]);
    execFileSync('git', ['-C', repo, 'config', 'user.email', 'test@example.com']);
    execFileSync('git', ['-C', repo, 'config', 'user.name', 'Test']);
    await writeFile(path.join(repo, 'package.json'), JSON.stringify({ name: 'sample', scripts: { test: 'node --test' } }));
    await writeFile(path.join(repo, 'sample.test.mjs'), "import { test } from 'node:test'; import assert from 'node:assert/strict'; test('ok', () => assert.equal(1, 1));\n");
    execFileSync('git', ['-C', repo, 'add', '.']);
    execFileSync('git', ['-C', repo, 'commit', '-q', '-m', 'init']);

    const wt1 = await createTaskWorktree(repo, dataDir, 'task-a');
    const wt2 = await createTaskWorktree(repo, dataDir, 'task-b');

    const detected = await detectWorktreeTestCommand(wt1.worktreePath);
    assert.equal(detected.label, 'node --test');
    const testRes = await runWorktreeTests(wt1.worktreePath);
    assert.equal(testRes.status, 'passed');

    await writeFile(path.join(wt1.worktreePath, 'sample.test.mjs'), '// edited a\n');
    await writeFile(path.join(wt2.worktreePath, 'sample.test.mjs'), '// edited b\n');
    const tasks = [
      { id: 'task-a', title: 'Edit A', projectId: 'p1', mode: 'edit', status: 'completed', worktreePath: wt1.worktreePath, branch: wt1.branch },
      { id: 'task-b', title: 'Edit B', projectId: 'p1', mode: 'edit', status: 'completed', worktreePath: wt2.worktreePath, branch: wt2.branch }
    ];
    const conflicts = await detectTaskConflicts(tasks, tasks[0]);
    assert.equal(conflicts.conflictingTasks.length, 1);
    assert.match(conflicts.warnings[0], /Overlapping modified files.*sample\.test\.mjs/);

    await removeTaskWorktree(repo, wt1.worktreePath);
    await removeTaskWorktree(repo, wt2.worktreePath);
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});

test('Meshy AI preflight fails closed without key and runMeshyTextTo3D polls mocked API', async () => {
  assert.throws(() => preflightMeshy({}), /MESHY_API_KEY is not set/);

  let calls = 0;
  let answer = '';
  const logs = [];
  await runMeshyTextTo3D(
    'low-poly wooden campfire',
    new AbortController().signal,
    { progress: m => logs.push(m), answer: a => { answer = a; } },
    {
      env: { MESHY_API_KEY: 'mock-key-never-stored' },
      pollIntervalMs: 1,
      fetchImpl: async (url, opts) => {
        calls++;
        assert.equal(opts.headers.Authorization, 'Bearer mock-key-never-stored');
        if (opts.method === 'POST') {
          return { ok: true, json: async () => ({ result: 'meshy-task-123' }) };
        }
        assert.match(url, /meshy-task-123$/);
        return {
          ok: true,
          json: async () => calls === 2
            ? { status: 'IN_PROGRESS', progress: 50 }
            : { status: 'SUCCEEDED', model_urls: { glb: 'https://assets.example/campfire.glb' } }
        };
      }
    }
  );
  assert.equal(calls, 3);
  assert.match(answer, /meshy-task-123/);
  assert.match(answer, /glb: https:\/\/assets\.example\/campfire\.glb/);
  assert.ok(logs.some(l => l.includes('succeeded')));
});
