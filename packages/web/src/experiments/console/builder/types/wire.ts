/**
 * The single type-only touch point for the generated OpenAPI spec.
 *
 * The console isolation guard blocks named imports from `@/lib/api` but allows
 * type-only imports from `@/lib/api.generated`. Every builder module reaches the
 * wire shapes through these two aliases so that generated-spec drift is isolated
 * to this one file. No runtime code lives here.
 */
import type { components } from '@/lib/api.generated';

type ResolvedDagNode = components['schemas']['DagNode'];

/** The authored node can name a pack schema that the engine resolves before parsing. */
export type WireDagNode = Omit<ResolvedDagNode, 'output_format'> & {
  output_format?: ResolvedDagNode['output_format'] | string;
};

/** The authored workflow definition carried by the builder. */
export type WireWorkflowDefinition = Omit<components['schemas']['WorkflowDefinition'], 'nodes'> & {
  nodes: WireDagNode[];
};
