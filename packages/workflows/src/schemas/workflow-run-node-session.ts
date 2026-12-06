/** Private provider session handles produced by nodes within one workflow run. */
import { z } from 'zod';

/** Fork-only: one point of a session, keyed by the row that recorded it. */
export const sessionPathPointSchema = z.object({
  key: z.string().min(1),
  sessionId: z.string().min(1),
  checkpoint: z.string().min(1).optional(),
});
export type SessionPathPoint = z.infer<typeof sessionPathPointSchema>;

export const workflowRunNodeSessionSchema = z.object({
  workflow_run_id: z.string(),
  node_id: z.string(),
  provider: z.string(),
  provider_session_id: z.string(),
  /**
   * Fork-only: the points leading to this row's session, ending with its own, which carries
   * the provider's checkpoint (`checkpointOfRow`). Null when the provider reported none, and
   * for rows written before the column existed. An older fork build wrote the whole lineage.
   */
  session_path: z.array(sessionPathPointSchema).nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export type WorkflowRunNodeSession = z.infer<typeof workflowRunNodeSessionSchema>;

/** The checkpoint a row recorded for its own session, if any. */
export function checkpointOfRow(
  row: Pick<WorkflowRunNodeSession, 'provider_session_id' | 'session_path'>
): string | undefined {
  const own = row.session_path?.at(-1);
  return own?.sessionId === row.provider_session_id ? own.checkpoint : undefined;
}
