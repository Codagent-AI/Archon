import {
  MOCK_RUNNING_RUN,
  makeApp,
  makeDashboardWorkflowRun,
  mockListAttentionQueueRows,
  mockAnswerAttentionWait,
  mockGetWorkflowRun,
} from '../test/api-workflow-runs-harness';
import { beforeEach, describe, expect, test } from 'bun:test';
import type { WorkflowRun } from '@archon/workflows/schemas/workflow-run';

// The two run-scoped routes a served review page may reach: the item its run stands for, and
// an answer that names that run and its occurrence. Fork-only (see `api.run-attention.ts`).
// A run id is a UUID: a ref names its run by one.
const ASK = '5b1f0a3e-0000-4000-8000-000000000001';
const CHILDREN = ['5b1f0a3e-0000-4000-8000-0000000000c0', '5b1f0a3e-0000-4000-8000-0000000000c1'];
const NOPE = '5b1f0a3e-0000-4000-8000-0000000000ff';

describe('the run-scoped attention routes a review page uses', () => {
  const askRun = (id = ASK, pauseId = 'pause-1', answered = false): WorkflowRun => ({
    ...MOCK_RUNNING_RUN,
    id,
    status: 'paused',
    metadata: {
      wait: {
        owner: 'node',
        nodeId: 'ask',
        kind: 'attention',
        waitingSince: '2026-10-14T10:00:00.000Z',
        message: 'Review round 1: which base?',
        pauseId,
        form: 'select',
        options: [{ id: 'use-main' }, { id: 'use-dev' }],
        recommendation: { option: 'use-dev', why: 'dev is ahead' },
        ...(answered
          ? {
              answer: { decision: 'use-main', text: '' },
              answeredVia: 'cli',
              answeredAt: '2026-10-14T10:01:00.000Z',
            }
          : {}),
      },
    },
  });
  const request = async (path: string, body?: unknown): Promise<Response> =>
    makeApp().app.request(
      path,
      body === undefined
        ? undefined
        : {
            method: 'POST',
            body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json' },
          }
    );
  // The run reads and the attention queue's rows, which the answer operation resolves a ref in.
  const holds = (...runs: WorkflowRun[]) => {
    mockGetWorkflowRun.mockImplementation(async id => runs.find(run => run.id === id) ?? null);
    mockListAttentionQueueRows.mockImplementation(async () =>
      runs.map(run => makeDashboardWorkflowRun(run))
    );
  };

  beforeEach(() => {
    mockGetWorkflowRun.mockReset();
    mockListAttentionQueueRows.mockReset();
    mockAnswerAttentionWait.mockClear();
  });

  test('reading a paused run gives the item with the run, its occurrence and its message', async () => {
    holds(askRun());
    const response = await request(`/api/runs/${ASK}/attention`);
    expect(response.status).toBe(200);
    const { item } = (await response.json()) as {
      item: { message: string; run: { id: string; occurrence: string } } | null;
    };
    expect(item?.run).toMatchObject({ id: ASK, occurrence: 'pause-1' });
    expect(item?.message).toStartWith('Review round 1:');
  });

  test('reading an unknown run is a 404', async () => {
    holds();
    expect((await request(`/api/runs/${NOPE}/attention`)).status).toBe(404);
  });

  test('answering records a declared option on the api surface', async () => {
    holds(askRun());
    const response = await request(`/api/workflows/runs/${ASK}/answer`, {
      occurrence: 'pause-1',
      choose: ['use-dev'],
      text: 'dev is ahead',
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { success: boolean }).success).toBe(true);
    expect(mockAnswerAttentionWait).toHaveBeenCalledTimes(1);
    expect(mockAnswerAttentionWait.mock.calls[0]?.[1]).toMatchObject({
      pauseId: 'pause-1',
      answer: { decision: 'use-dev', text: 'dev is ahead' },
      answeredVia: 'api',
    });
  });

  test('an occurrence that is not the run is paused at is a 409, and nothing is recorded', async () => {
    holds(askRun());
    const stale = await request(`/api/workflows/runs/${ASK}/answer`, {
      occurrence: 'pause-0',
      choose: ['use-dev'],
    });
    expect(stale.status).toBe(409);
    expect(mockAnswerAttentionWait).not.toHaveBeenCalled();
  });

  test('an undeclared option is refused with a 400, and both choose and recommended with a 400', async () => {
    holds(askRun());
    const undeclared = await request(`/api/workflows/runs/${ASK}/answer`, {
      occurrence: 'pause-1',
      choose: ['use-prod'],
    });
    expect(undeclared.status).toBe(400);
    const both = await request(`/api/workflows/runs/${ASK}/answer`, {
      occurrence: 'pause-1',
      recommended: true,
      choose: ['use-dev'],
    });
    expect(both.status).toBe(400);
    expect(mockAnswerAttentionWait).not.toHaveBeenCalled();
  });

  test('an answered pause and an unknown run are refused: 409 and 404', async () => {
    holds(askRun(ASK, 'pause-1', true));
    expect(
      (
        await request(`/api/workflows/runs/${ASK}/answer`, {
          occurrence: 'pause-1',
          choose: ['use-dev'],
        })
      ).status
    ).toBe(409);
    expect(
      (
        await request(`/api/workflows/runs/${NOPE}/answer`, {
          occurrence: 'pause-1',
          choose: ['use-dev'],
        })
      ).status
    ).toBe(404);
    expect(mockAnswerAttentionWait).not.toHaveBeenCalled();
  });

  test('answers only the named fan-out child, at that child occurrence', async () => {
    const children = [0, 1].map(index => ({
      ...askRun(CHILDREN[index], `pause-${index}`),
      parent_run_id: 'questions-parent',
    }));
    holds(...children);
    const wrongOccurrence = await request(`/api/workflows/runs/${CHILDREN[1]}/answer`, {
      occurrence: 'pause-0',
      choose: ['use-dev'],
    });
    expect(wrongOccurrence.status).toBe(409);
    const answered = await request(`/api/workflows/runs/${CHILDREN[1]}/answer`, {
      occurrence: 'pause-1',
      choose: ['use-dev'],
    });
    expect(answered.status).toBe(200);
    expect(mockAnswerAttentionWait).toHaveBeenCalledTimes(1);
    expect(mockAnswerAttentionWait.mock.calls[0]?.[0]).toBe(CHILDREN[1]);
  });
});
