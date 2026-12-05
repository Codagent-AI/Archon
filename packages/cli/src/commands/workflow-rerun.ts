import type { WorkflowHost } from '@archon/core/workflows/host-store';
import { ResumeRefusedError } from '@archon/core/operations/workflow-operations';
import { assertRerunNodeIds } from '@archon/workflows/rerun-nodes';
import type { WorkflowRun } from '@archon/workflows/schemas/workflow-run';
import { CLI_WORKFLOW_SURFACE } from '../utils/workflow-surface';
import { resolveDiscoveryCwdForCodebase } from './workflow-shared';

/**
 * Refuse a `--rerun` id the run's workflow does not have, before anything is claimed or
 * spawned. Resolves the workflow the way the resume itself will: the run's frozen source.
 */
async function assertRerunTargets(
  host: WorkflowHost,
  run: WorkflowRun,
  rerun: readonly string[]
): Promise<void> {
  if (rerun.length === 0) return;
  const discoveryCwd = run.codebase_id
    ? await resolveDiscoveryCwdForCodebase(host, run.id, run.codebase_id, 'resume')
    : run.working_path;
  if (!discoveryCwd) {
    throw new Error(
      `Cannot check --rerun: workflow run '${run.id}' records no codebase or working path to load its workflow from.`
    );
  }
  // Loaded only here: resume without --rerun reads no definition, so it must not load discovery.
  const { resolveRunWorkflow } = await import('@archon/core/workflows/resolve-run-workflow');
  const resolved = await resolveRunWorkflow(host.deps, run, discoveryCwd, CLI_WORKFLOW_SURFACE);
  if (!resolved.ok) throw new Error(`Cannot check --rerun: ${resolved.message}`);
  assertRerunNodeIds(resolved.workflow, rerun);
}

/** Check the run is resumable and every `--rerun` id names a node of its workflow. */
export async function resumeChecked(
  host: WorkflowHost,
  runId: string,
  rerun: readonly string[]
): Promise<WorkflowRun> {
  // A run whose owner still answers is the one refusal with a CLI next step to name.
  // Cancel is not that step: it records the run `cancelled`, which resume refuses.
  const run = await host.operations
    .resumeWorkflow(runId, { kind: 'operator' })
    .catch((error: unknown) => {
      if (!(error instanceof ResumeRefusedError) || error.reason !== 'live_owner') throw error;
      const hint = 'Resume it once that process is gone; cancel would end the run for good.';
      throw new Error(`${error.message}\n${hint}`, { cause: error });
    });
  await assertRerunTargets(host, run, rerun);
  return run;
}
