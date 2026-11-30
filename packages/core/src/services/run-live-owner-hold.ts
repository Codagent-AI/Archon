import {
  RunLiveOwnerAlreadyOwnedError,
  isRunOwnedByThisProcess,
  startRunLiveOwner,
  type RunLiveOwner,
} from './run-live-owner';

/**
 * How long a hold waits for another process's endpoint on the run to close before it gives
 * up. The usual holder is the original owner, which closes right after it settles.
 */
export const HOLD_RETRY_INTERVAL_MS = 100;
export const HOLD_RETRY_ATTEMPTS = 10;

interface Hold {
  count: number;
  /** The endpoint this process opened, or null when another process kept answering. */
  owner: Promise<RunLiveOwner | null>;
}
const holds = new Map<string, Hold>();

async function openOwner(runId: string): Promise<RunLiveOwner | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await startRunLiveOwner(runId);
    } catch (error) {
      if (!(error instanceof RunLiveOwnerAlreadyOwnedError)) throw error;
      if (attempt >= HOLD_RETRY_ATTEMPTS) return null;
      await new Promise<void>(resolve => setTimeout(resolve, HOLD_RETRY_INTERVAL_MS));
    }
  }
}

/**
 * The endpoint for a paused parent this process continues after a sub-run finished
 * (`WorkflowDeps.holdRunOwner`). Overlapping continuations of one run in this process share
 * one endpoint, closed when the last of them releases, so a continuation that loses the
 * resume claim cannot close the endpoint under the one that won it. An endpoint another
 * code path of this process opened keeps its own lifetime. When another process still
 * answers after a short wait, the result is null: the caller continues without an endpoint
 * and lets the resume claim decide, since standing down could strand the run.
 */
export async function holdRunLiveOwner(runId: string): Promise<(() => Promise<void>) | null> {
  let hold = holds.get(runId);
  if (!hold) {
    if (isRunOwnedByThisProcess(runId)) return async () => undefined;
    hold = { count: 0, owner: openOwner(runId) };
    holds.set(runId, hold);
  }
  const shared = hold;
  shared.count++;
  let released = false;
  const release = async (): Promise<void> => {
    if (released) return;
    released = true;
    if (--shared.count > 0) return;
    if (holds.get(runId) === shared) holds.delete(runId);
    await (await shared.owner)?.close();
  };
  let owner: RunLiveOwner | null;
  try {
    owner = await shared.owner;
  } catch (error) {
    await release().catch(() => undefined);
    throw error;
  }
  if (!owner) {
    await release();
    return null;
  }
  return release;
}
