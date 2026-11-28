import { type OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import type { Context } from 'hono';
import { readFile, readdir, realpath, stat } from 'fs/promises';
import { extname, normalize, join } from 'path';
import {
  getRunArtifactsDirForRoot,
  isRunArtifactsEngineEntry,
  resolveRunStorageRoot,
  isInsideArchonHome,
  isPathInside,
  getArchonHome,
} from '@archon/paths';
import * as codebaseDb from '@archon/core/db/codebases';
import * as workflowDb from '@archon/core/db/workflows';
import { pausedAttentionWait, type WorkflowRun } from '@archon/workflows/schemas/workflow-run';
import { normalizeAttentionPage } from '@archon/workflows/schemas/wait-node';
import { isApiGateEnabled } from '../auth';
import { apiError, getLog, jsonError, openApiRouteRegistrar } from './api-route-kit';
import { listArtifactsResponseSchema } from './schemas/workflow.schemas';

/**
 * Resolve the on-disk artifact directory for a run, for EVERY project kind
 * (#2200).
 *
 * Both artifact routes previously did `parseOwnerRepo(codebase.name)` alone,
 * which returns null for a folder project (display name, no slash) and for a
 * no-remote local repo (bare basename) — so artifact browsing was silently dead
 * for two of the three project kinds Archon can register.
 *
 * The shared root resolver owns trusted persisted-root precedence and
 * relocation fallback; this route only composes the artifact directory.
 */
function resolveRunArtifactDir(
  run: { output_root?: string | null },
  codebase: { kind?: string | null; name: string; default_cwd: string } | null,
  runId: string
): string | null {
  const root = resolveRunStorageRoot(run, codebase);
  return root ? getRunArtifactsDirForRoot(root, runId) : null;
}

const listRunArtifactsRoute = createRoute({
  method: 'get',
  path: '/api/runs/{runId}/artifacts',
  tags: ['Workflows'],
  summary: "List a run's artifact files",
  description:
    "Walks the run's artifact directory and returns relative file paths with size + " +
    "mtime. Drives the console Artifacts tab. Leaves out only the engine's own " +
    '`.archon` child at the root, the same rule `archon workflow get` applies; a ' +
    "workflow's own dotfiles are listed. Resolves for every project kind — " +
    "`owner/repo`, `_local/<basename>`, and `_folder/<slug>` — preferring the run's " +
    'persisted `output_root` and re-deriving from the codebase when it is absent or ' +
    'no longer inside ARCHON_HOME. Returns `{ files: [] }` only when the location ' +
    'resolved and the run genuinely wrote nothing; returns 404 when the output ' +
    'location cannot be resolved at all.',
  request: {
    params: z.object({ runId: z.string() }),
  },
  responses: {
    200: {
      content: { 'application/json': { schema: listArtifactsResponseSchema } },
      description: 'OK',
    },
    400: jsonError('Bad request'),
    404: jsonError('Not found'),
    500: jsonError('Server error'),
  },
});

// Raster images an HTML artifact can show. SVG is left out because it can carry script.
const IMAGE_CONTENT_TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};
const IMAGE_RESPONSES = Object.fromEntries(
  [...new Set(Object.values(IMAGE_CONTENT_TYPES))].map(type => [
    type,
    { schema: z.string().openapi({ format: 'binary' }) },
  ])
);

const getArtifactContentRoute = createRoute({
  method: 'get',
  path: '/api/artifacts/{runId}/{filename}',
  tags: ['Workflows'],
  summary: 'Read a workflow artifact file',
  request: {
    params: z.object({
      runId: z.string(),
      filename: z.string().openapi({
        description:
          'The complete relative filename encoded as one path value, including slash characters.',
      }),
    }),
  },
  responses: {
    200: {
      description: 'Artifact file contents',
      content: {
        'text/plain': { schema: z.string() },
        'text/markdown': { schema: z.string() },
        'text/html': { schema: z.string() },
        ...IMAGE_RESPONSES,
      },
    },
    400: jsonError('Invalid artifact path or filename'),
    404: jsonError('Run or artifact not found'),
    500: jsonError('Server error'),
  },
});

type FileEntry = z.infer<typeof listArtifactsResponseSchema>['files'][number];
async function readArtifactFileEntry(child: string, path: string): Promise<FileEntry | undefined> {
  try {
    const s = await stat(child);
    return { path, size: s.size, modifiedAt: s.mtime.toISOString() };
  } catch (err) {
    // Race with deletion / permission flips: skip ENOENT / EACCES,
    // but surface other failures rather than returning a half-list.
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EACCES') return undefined;
    throw err;
  }
}

export function registerArtifactRoutes(app: OpenAPIHono): void {
  const registerOpenApiRoute = openApiRouteRegistrar(app);

  // GET /api/runs/:runId/artifacts - List artifact files for a run.
  // Walks the run's artifact directory and returns relative file paths with
  // size + mtime. Used by the console's Artifacts tab; the existing
  // `workflow_artifact` event stream is too sparse (bash/script nodes write
  // straight to $ARTIFACTS_DIR without emitting an event) to drive a file
  // browser on its own.
  registerOpenApiRoute(listRunArtifactsRoute, async c => {
    const runId = c.req.param('runId') ?? '';
    if (!/^[A-Za-z0-9_-]+$/.test(runId)) {
      return apiError(c, 400, 'Invalid run id');
    }

    let run: Awaited<ReturnType<typeof workflowDb.getWorkflowRun>>;
    try {
      run = await workflowDb.getWorkflowRun(runId);
    } catch (error) {
      getLog().error({ err: error, runId }, 'artifacts.run_lookup_failed');
      return apiError(c, 500, 'Failed to look up workflow run');
    }
    if (!run) return apiError(c, 404, 'Workflow run not found');

    let codebase: Awaited<ReturnType<typeof codebaseDb.getCodebase>> | null = null;
    if (run.codebase_id) {
      try {
        codebase = await codebaseDb.getCodebase(run.codebase_id);
      } catch (error) {
        getLog().error(
          { err: error, runId, codebaseId: run.codebase_id },
          'artifacts.codebase_lookup_failed'
        );
        return apiError(c, 500, 'Failed to look up codebase');
      }
    }
    // An empty 200 here is indistinguishable from "the run produced nothing",
    // so an unresolvable output location is an explicit 404 (Fail Fast).
    const artifactDir = resolveRunArtifactDir(run, codebase, runId);
    if (!artifactDir) {
      getLog().warn({ runId, codebaseId: run.codebase_id }, 'artifacts.output_location_unresolved');
      return apiError(
        c,
        404,
        'Artifacts not available: could not resolve this run’s output location'
      );
    }
    if (!isInsideArchonHome(artifactDir)) {
      getLog().warn(
        { runId, artifactDir, archonHome: getArchonHome() },
        'artifacts.path_escape_blocked'
      );
      return apiError(c, 400, 'Invalid artifact path');
    }

    const files: FileEntry[] = [];

    async function walk(dir: string, rel: string): Promise<void> {
      let entries: { name: string; isDirectory: () => boolean; isFile: () => boolean }[];
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw err;
      }
      for (const entry of entries) {
        // The engine's own store is left out by the rule the CLI's listing shares;
        // a workflow's own dotfiles are its output and stay listed.
        if (isRunArtifactsEngineEntry(rel, entry.name)) continue;
        const child = join(dir, entry.name);
        const childRel = rel === '' ? entry.name : `${rel}/${entry.name}`;
        if (entry.isDirectory()) {
          await walk(child, childRel);
        } else if (entry.isFile()) {
          const file = await readArtifactFileEntry(child, childRel);
          if (file) files.push(file);
        }
      }
    }

    try {
      await walk(artifactDir, '');
    } catch (error) {
      getLog().error({ err: error, runId, artifactDir }, 'artifacts.walk_failed');
      return apiError(c, 500, 'Failed to list artifacts');
    }

    files.sort((a, b) => a.path.localeCompare(b.path));
    return c.json({ files });
  });

  // GET /api/artifacts/:runId/* - Serve workflow artifact file contents
  // The wildcard captures the filename (e.g. "plan.md", "subdir/report.md").
  // Path traversal is blocked: any segment containing ".." is rejected.
  // Publish encoded filenames separately so existing unencoded nested URLs
  // continue to use the wildcard handler without OpenAPI parameter validation.
  app.openAPIRegistry.registerPath(getArtifactContentRoute);
  app.get('/api/artifacts/:runId/*', async c => {
    const runId = c.req.param('runId');
    // Hono wildcards match but don't capture — extract filename from the URL path.
    // c.req.path is NOT percent-decoded, so we decode it manually.
    const prefix = `/api/artifacts/${runId}/`;
    const rawEncoded = c.req.path.startsWith(prefix) ? c.req.path.slice(prefix.length) : '';
    let rawFilename: string;
    try {
      rawFilename = decodeURIComponent(rawEncoded);
    } catch {
      return apiError(c, 400, 'Invalid filename');
    }

    // Block path traversal: reject if any segment is "..", or the name holds a null byte
    // or a backslash. Names use '/' only, so the file read and the check of an attention
    // wait's `pages` always name the same file.
    if (
      !rawFilename ||
      rawFilename.includes('\0') ||
      rawFilename.includes('\\') ||
      rawFilename.split('/').some(s => s === '..')
    ) {
      return apiError(c, 400, 'Invalid filename');
    }

    // Normalize and ensure relative (no leading slash). On Windows `normalize` turns '/' into
    // '\\'; put '/' back so the name is the same run-relative name on every platform.
    const filename = normalize(rawFilename).replaceAll('\\', '/').replace(/^\/+/, '');
    if (!filename) {
      return apiError(c, 400, 'Invalid filename');
    }

    let run: Awaited<ReturnType<typeof workflowDb.getWorkflowRun>>;
    try {
      run = await workflowDb.getWorkflowRun(runId);
    } catch (error) {
      getLog().error({ err: error, runId }, 'artifacts.run_lookup_failed');
      return apiError(c, 500, 'Failed to look up workflow run');
    }

    if (!run) {
      return apiError(c, 404, 'Workflow run not found');
    }

    // Resolve the run's output tree for every project kind — a persisted
    // output_root first, else the shared identity→paths resolver (#2200).
    const codebase = run.codebase_id ? await codebaseDb.getCodebase(run.codebase_id) : null;
    const artifactDir = resolveRunArtifactDir(run, codebase, runId);
    if (!artifactDir) {
      getLog().error(
        { runId, codebaseId: run.codebase_id },
        'artifacts.output_location_unresolved'
      );
      return apiError(
        c,
        404,
        'Artifact not available: could not resolve this run’s output location'
      );
    }
    if (!isInsideArchonHome(artifactDir)) {
      getLog().warn(
        { runId, artifactDir, archonHome: getArchonHome() },
        'artifacts.path_escape_blocked'
      );
      return apiError(c, 400, 'Invalid artifact path');
    }
    return serveArtifactFile(c, run, runId, artifactDir, filename);
  });
}

async function serveArtifactFile(
  c: Context,
  run: Pick<WorkflowRun, 'status' | 'metadata'>,
  runId: string,
  artifactDir: string,
  filename: string
): Promise<Response> {
  const filePath = join(artifactDir, filename);

  // Final safety check: ensure resolved path stays within artifact directory
  if (!isPathInside(artifactDir, filePath, { includeRoot: true, lexical: true })) {
    getLog().warn({ runId, filename, filePath, artifactDir }, 'artifacts.path_escape_blocked');
    return apiError(c, 400, 'Invalid filename');
  }

  // readFile follows symlinks, so contain the resolved target within the
  // resolved artifact directory and read that checked path (#3160).
  let realArtifactDir: string;
  try {
    realArtifactDir = await realpath(artifactDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return apiError(c, 404, 'Artifact file not found');
    }
    getLog().error({ err, runId, artifactDir }, 'artifacts.read_failed');
    return apiError(c, 500, 'Failed to read artifact file');
  }
  let realFilePath: string;
  try {
    realFilePath = await realpath(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return apiError(c, 404, 'Artifact file not found');
    }
    getLog().error({ err, runId, filename }, 'artifacts.read_failed');
    return apiError(c, 500, 'Failed to read artifact file');
  }
  if (!isPathInside(realArtifactDir, realFilePath, { includeRoot: true, lexical: true })) {
    getLog().warn(
      { runId, filename, realFilePath, realArtifactDir },
      'artifacts.symlink_escape_blocked'
    );
    return apiError(c, 404, 'Artifact file not found');
  }

  let bytes: Buffer;
  try {
    bytes = await readFile(realFilePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return apiError(c, 404, 'Artifact file not found');
    }
    getLog().error({ err, runId, filename }, 'artifacts.read_failed');
    return apiError(c, 500, 'Failed to read artifact file');
  }

  const lower = filename.toLowerCase();
  const imageType = IMAGE_CONTENT_TYPES[extname(lower)];
  if (imageType) {
    return new Response(bytes, {
      status: 200,
      headers: { 'Content-Type': imageType, 'X-Content-Type-Options': 'nosniff' },
    });
  }

  const content = bytes.toString('utf-8');
  if (lower.endsWith('.html') || lower.endsWith('.htm')) {
    return htmlPage(c, runId, content, answersWait(run, runId, filename));
  }

  const contentType = filename.endsWith('.md')
    ? 'text/markdown; charset=utf-8'
    : 'text/plain; charset=utf-8';
  return new Response(content, {
    status: 200,
    headers: { 'Content-Type': contentType },
  });
}

/** Whether this page may answer the run's wait, warning when the API settings will refuse it. */
function answersWait(
  run: Pick<WorkflowRun, 'status' | 'metadata'>,
  runId: string,
  filename: string
): boolean {
  const named = namesPage(run, filename);
  if (named && (process.env.WEB_UI_ORIGIN || isApiGateEnabled())) {
    // The page has an opaque origin and no credential, so a restricted CORS origin or
    // the API access gate refuses its calls. Answer from the CLI or Web UI instead.
    getLog().warn(
      { runId, filename, webUiOrigin: Boolean(process.env.WEB_UI_ORIGIN) },
      'artifacts.answer_page_blocked_by_api_settings'
    );
  }
  return named;
}

/**
 * Whether the run is now paused at an unanswered attention wait whose `pages` name this
 * file. Read from the run row on each request, so a copy served after the wait is answered,
 * resumed past, cancelled or finished gets no reach. A browser keeps the policy a document
 * loaded with, so a tab opened while the wait was open can still call this run's attention
 * and answer addresses, including at a later wait that does not name it.
 */
function namesPage(run: Pick<WorkflowRun, 'status' | 'metadata'>, filename: string): boolean {
  const wait = pausedAttentionWait(run);
  if (wait === undefined || wait.answer !== undefined) return false;
  // The route refuses '\' in requests; on Windows `normalize` turns '/' into '\'.
  return wait.pages?.includes(normalizeAttentionPage(filename.replaceAll('\\', '/'))) ?? false;
}

// The origin the browser loaded the page from. A proxy in front of the server,
// such as the Vite dev server or one that handles HTTPS, reports it in
// X-Forwarded-Host and X-Forwarded-Proto. A browser can't set those headers on
// a page load, so a sender can only change the policy of the page it gets back.
function pageOrigin(c: Context): string | null {
  const forwarded = (name: string): string | undefined =>
    c.req.header(name)?.split(',')[0]?.trim() || undefined;
  let url: URL;
  try {
    url = new URL(c.req.url);
  } catch {
    return null;
  }
  const proto = forwarded('x-forwarded-proto') ?? url.protocol.slice(0, -1);
  const host = forwarded('x-forwarded-host') ?? url.host;
  if (!/^https?$/.test(proto) || !/^(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(:\d+)?$/.test(host)) {
    return null;
  }
  return `${proto}://${host}`;
}

// Agent-written page: sandbox it into an opaque origin (no allow-same-origin)
// so it cannot read Archon's cookies or same-origin state. It may not call
// Archon's API or submit forms: default-src covers connect-src, and
// form-action is 'none'. It may load Google Fonts, and images from its own
// run's artifacts, named by full URL because 'self' is unreliable for an
// opaque origin. Links may open new tabs, which leave the sandbox.
// Exception: a page the run's current attention wait names in `pages` may read that
// wait and answer it, and nothing else, so it can be the wait's answer form.
function htmlPage(c: Context, runId: string, content: string, answersWait: boolean): Response {
  const origin = pageOrigin(c);
  if (!origin) return apiError(c, 400, 'Invalid Host header');
  const run = encodeURIComponent(runId);
  const csp = [
    'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox',
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    'font-src https://fonts.gstatic.com',
    `img-src data: ${origin}/api/artifacts/${run}/`,
    "form-action 'none'",
    ...(answersWait
      ? [
          `connect-src ${origin}/api/runs/${run}/attention ${origin}/api/workflows/runs/${run}/answer`,
        ]
      : []),
  ].join('; ');
  return new Response(content, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': csp,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
