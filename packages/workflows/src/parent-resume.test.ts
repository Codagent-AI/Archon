// @archon-test-isolated
import { expect, mock, spyOn, test } from 'bun:test';
import { createMockDeps, createMockPlatform, makeWorkflowRun } from './dag/test-utils';
import * as executor from './executor';
import * as source from './run-source';
import * as resume from './run-resume';
import { WorkflowExecutionHandoffError } from './engine-port';
import { resolveWorkflow } from './graph-plan';
import { continueBlockedRun } from './parent-resume';
import { liveSourceRoots } from './workflow-source';

test('auto-resume propagates a published-pause error without failing the successor', async () => {
  const deps = createMockDeps();
  const run = makeWorkflowRun('parent', { working_path: '/project' });
  const workflow = resolveWorkflow({
    name: run.workflow_name,
    description: 'Parent',
    nodes: [
      {
        id: 'review',
        kind: 'gate',
        message: 'Review',
        decisions: [{ id: 'approve' }],
        decisionsAuthored: false,
        captureResponse: false,
      },
    ],
  });
  const cause = new WorkflowExecutionHandoffError(
    run.id,
    new Error('post-publication read failed')
  );
  const resolve = spyOn(source, 'resolveContinuationWorkflow').mockResolvedValue({
    workflow,
    roots: liveSourceRoots('/project'),
    workflows: [],
    errors: [],
  });
  const hydrate = spyOn(resume, 'hydrateResumableRun').mockResolvedValue({
    preCreatedRun: run,
    priorCompletedNodes: new Map(),
    resumeCause: 'continue_after_wait',
    claimedByHand: false,
    priorFailedNodes: new Map(),
    priorUsage: {},
    priorNodeSessions: [],
  });
  const execute = spyOn(executor, 'executeWorkflow').mockRejectedValue(cause);
  try {
    await expect(
      continueBlockedRun(
        deps,
        createMockPlatform(),
        'conversation',
        run,
        mock(async () => {}),
        {}
      )
    ).rejects.toBe(cause);
    expect(deps.store.failWorkflowRun).not.toHaveBeenCalled();
  } finally {
    execute.mockRestore();
    hydrate.mockRestore();
    resolve.mockRestore();
  }
});

test('auto-resume notifies the operator when parent hydration fails', async () => {
  const deps = createMockDeps();
  const run = makeWorkflowRun('parent', { status: 'paused', working_path: '/project' });
  const workflow = resolveWorkflow({
    name: run.workflow_name,
    description: 'Parent',
    nodes: [{ id: 'work', kind: 'agent', source: { kind: 'command', name: 'work' } }],
  });
  const resolve = spyOn(source, 'resolveContinuationWorkflow').mockResolvedValue({
    workflow,
    roots: liveSourceRoots('/project'),
    workflows: [],
    errors: [],
  });
  const hydrate = spyOn(resume, 'hydrateResumableRun').mockRejectedValue(
    new Error('database unavailable')
  );
  const execute = spyOn(executor, 'executeWorkflow');
  const notifyStuck = mock(async (_reason: string) => {});
  try {
    const result = await continueBlockedRun(
      deps,
      createMockPlatform(),
      'conversation',
      run,
      notifyStuck,
      { childRunId: 'child', childStatus: 'completed' }
    );
    expect(result).toBeUndefined();
    // A continuation by itself, so the claim can refuse a parent holding an unknown outcome.
    expect(hydrate).toHaveBeenCalledWith(deps, run, { kind: 'child', childRunId: 'child' });
    expect(notifyStuck).toHaveBeenCalledTimes(1);
    expect(notifyStuck).toHaveBeenCalledWith('preparing the parent for resume failed');
    expect(execute).not.toHaveBeenCalled();
    expect(deps.store.failWorkflowRun).not.toHaveBeenCalled();
    expect(run.status).toBe('paused');
  } finally {
    execute.mockRestore();
    hydrate.mockRestore();
    resolve.mockRestore();
  }
});

function stubParentResume(run: ReturnType<typeof makeWorkflowRun>) {
  const workflow = resolveWorkflow({
    name: run.workflow_name,
    description: 'Parent',
    nodes: [{ id: 'work', kind: 'agent', source: { kind: 'command', name: 'work' } }],
  });
  return {
    resolve: spyOn(source, 'resolveContinuationWorkflow').mockResolvedValue({
      workflow,
      roots: liveSourceRoots('/project'),
      workflows: [],
      errors: [],
    }),
    hydrate: spyOn(resume, 'hydrateResumableRun').mockResolvedValue({
      preCreatedRun: run,
      priorCompletedNodes: new Map(),
      resumeCause: 'continue_after_wait',
      claimedByHand: false,
      priorFailedNodes: new Map(),
      priorUsage: {},
      priorNodeSessions: [],
    }),
    execute: spyOn(executor, 'executeWorkflow'),
  };
}

test('auto-resume publishes the parent live owner before claiming it and keeps it until execution ends', async () => {
  const run = makeWorkflowRun('parent', { status: 'paused', working_path: '/project' });
  const events: string[] = [];
  const deps = createMockDeps();
  deps.holdRunOwner = mock(async (runId: string) => {
    events.push(`hold ${runId}`);
    return async () => {
      events.push('release');
    };
  });
  const { resolve, hydrate, execute } = stubParentResume(run);
  hydrate.mockImplementation(async () => {
    events.push('hydrate');
    return {
      preCreatedRun: run,
      priorCompletedNodes: new Map(),
      resumeCause: 'continue_after_wait',
      claimedByHand: false,
      priorFailedNodes: new Map(),
      priorUsage: {},
      priorNodeSessions: [],
    };
  });
  execute.mockImplementation(async () => {
    events.push('execute');
    return { success: true, paused: true, workflowRunId: run.id };
  });
  try {
    await continueBlockedRun(
      deps,
      createMockPlatform(),
      'conversation',
      run,
      mock(async () => {}),
      { childRunId: 'child', childStatus: 'completed' }
    );
    // The paused to running flip happens in hydrate: a reader of `running` must find the owner.
    expect(events).toEqual([`hold ${run.id}`, 'hydrate', 'execute', 'release']);
  } finally {
    execute.mockRestore();
    hydrate.mockRestore();
    resolve.mockRestore();
  }
});

test('auto-resume still claims the parent when another process holds its endpoint, and releases after a failed claim', async () => {
  const run = makeWorkflowRun('parent', { status: 'paused', working_path: '/project' });
  const deps = createMockDeps();
  const release = mock(async () => {});
  deps.holdRunOwner = mock(async () => null);
  const { resolve, hydrate, execute } = stubParentResume(run);
  execute.mockResolvedValue({ success: true, paused: true, workflowRunId: run.id });
  try {
    // A null hold must not skip the claim: the claim is the arbiter between resumers.
    await continueBlockedRun(deps, createMockPlatform(), 'conversation', run, async () => {}, {});
    expect(hydrate).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledTimes(1);

    deps.holdRunOwner = mock(async () => release);
    hydrate.mockRejectedValue(new Error('database unavailable'));
    await continueBlockedRun(deps, createMockPlatform(), 'conversation', run, async () => {}, {});
    expect(release).toHaveBeenCalledTimes(1);
  } finally {
    execute.mockRestore();
    hydrate.mockRestore();
    resolve.mockRestore();
  }
});

test('auto-resume holds the parent owner as a sub-run continuation unless the parent continues itself', async () => {
  const run = makeWorkflowRun('parent', { status: 'paused', working_path: '/project' });
  const deps = createMockDeps();
  const hold = mock(async (_runId: string, _options?: { insideOwner?: boolean }) => async () => {});
  deps.holdRunOwner = hold;
  const { resolve, hydrate, execute } = stubParentResume(run);
  execute.mockResolvedValue({ success: true, paused: true, workflowRunId: run.id });
  const platform = createMockPlatform();
  try {
    await continueBlockedRun(deps, platform, 'conversation', run, async () => {}, {
      childRunId: 'child',
      childStatus: 'completed',
    });
    // The parent's own execution, re-checking its released fan-out, runs under its owner.
    await continueBlockedRun(deps, platform, 'conversation', run, async () => {}, {});
    expect(hold.mock.calls).toEqual([
      [run.id, { insideOwner: false }],
      [run.id, { insideOwner: true }],
    ]);
  } finally {
    execute.mockRestore();
    hydrate.mockRestore();
    resolve.mockRestore();
  }
});
