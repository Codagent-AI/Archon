import type { WorkflowHost } from '@archon/core/workflows/host-store';
import { CLI_WORKFLOW_SURFACE } from '@archon/workflows/deps';
import { assertRerunNodeIds } from '@archon/workflows/rerun-nodes';
import type { WorkflowRun } from '@archon/workflows/schemas/workflow-run';
import { resolveDiscoveryCwdForCodebase } from './workflow-shared';

/**
 * Refuse a `--rerun` id the run's workflow does not have, before a detached owner is spawned
 * or anything is claimed. Resolves the workflow the way the resume itself will: the run's
 * frozen source.
 */
export async function assertRerunTargets(
  host: WorkflowHost,
  run: WorkflowRun,
  rerun: readonly string[]
): Promise<void> {
  if (rerun.length === 0) return;
  const discoveryCwd = run.codebase_id
    ? await resolveDiscoveryCwdForCodebase(host, run.id, run.codebase_id)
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
