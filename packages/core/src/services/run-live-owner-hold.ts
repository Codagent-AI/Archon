import {
  RunLiveOwnerAlreadyOwnedError,
  isRunOwnedByThisProcess,
  startRunLiveOwner,
} from './run-live-owner';

/**
 * The endpoint for a paused parent this process continues after a sub-run finished
 * (`WorkflowDeps.holdRunOwner`). A run this process already owns keeps its endpoint, and
 * one another process owns is not ours to continue (null).
 */
export async function holdRunLiveOwner(runId: string): Promise<(() => Promise<void>) | null> {
  if (isRunOwnedByThisProcess(runId)) return async () => undefined;
  try {
    const owner = await startRunLiveOwner(runId);
    return () => owner.close();
  } catch (error) {
    if (error instanceof RunLiveOwnerAlreadyOwnedError) return null;
    throw error;
  }
}
