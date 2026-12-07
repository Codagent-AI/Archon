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
/** The close of each run's last released hold, until it finishes. */
const closing = new Map<string, Promise<void>>();

const sleep = (ms: number): Promise<void> => new Promise<void>(resolve => setTimeout(resolve, ms));

async function openOwner(runId: string): Promise<RunLiveOwner | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await startRunLiveOwner(runId);
    } catch (error) {
      if (!(error instanceof RunLiveOwnerAlreadyOwnedError)) throw error;
      if (attempt >= HOLD_RETRY_ATTEMPTS) return null;
      await sleep(HOLD_RETRY_INTERVAL_MS);
    }
  }
}

/**
 * The endpoint for a paused parent this process continues after a sub-run finished
 * (`WorkflowDeps.holdRunOwner`). Overlapping continuations of one run in this process share
 * one endpoint, closed when the last of them releases, so a continuation that loses the
 * resume claim cannot close the endpoint under the one that won it. A hold that starts
 * while the previous one is still closing waits for that close, then opens its own.
 *
 * An endpoint this process opened on another path (a dispatch's own owner) cannot be
 * extended from here, and a hold cannot tell from outside whether it outlives the
 * continuation or is about to close. `insideOwner` says which: the parent's own execution
 * is continuing it, so that owner outlives the continuation and is kept. Otherwise (a
 * finishing sub-run) the hold waits briefly for that owner to close and opens its own.
 * When another owner still answers after the wait, the result is null: the caller goes on
 * without an endpoint and lets the resume claim decide, since standing down could strand
 * the run.
 */
export async function holdRunLiveOwner(
  runId: string,
  options: { insideOwner?: boolean } = {}
): Promise<(() => Promise<void>) | null> {
  for (let attempt = 1; ; attempt++) {
    const closed = closing.get(runId);
    if (closed) {
      await closed;
      continue;
    }
    if (holds.has(runId) || !isRunOwnedByThisProcess(runId)) break;
    if (options.insideOwner) return async () => undefined;
    if (attempt >= HOLD_RETRY_ATTEMPTS) return null;
    await sleep(HOLD_RETRY_INTERVAL_MS);
  }
  let hold = holds.get(runId);
  if (!hold) {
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
    const closeOwner = shared.owner.then(owner => owner?.close());
    const tracked = closeOwner
      .catch(() => undefined)
      .finally(() => {
        if (closing.get(runId) === tracked) closing.delete(runId);
      });
    closing.set(runId, tracked);
    await closeOwner;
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
