/**
 * Pure env predicates for opt-in web authentication (Better Auth). They live in
 * core so the server's auth code and the bind-address rule share one definition.
 */

/**
 * Web auth is active only when a Postgres connection AND a signing secret are
 * configured. SQLite installs (no DATABASE_URL) are always opted out.
 */
export function isWebAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.DATABASE_URL && env.BETTER_AUTH_SECRET);
}

/**
 * Whether enabling web auth also gates the API server-side: every `/api/*`
 * request must resolve to an identity (except the public allowlist) or get 401.
 * On by default when web auth is enabled; `ARCHON_WEB_AUTH_REQUIRED=false` keeps
 * the login-UI-only posture (e.g. when a reverse proxy already gates access).
 * Always false when web auth is disabled (solo/local installs unaffected).
 */
export function isApiGateEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return isWebAuthEnabled(env) && env.ARCHON_WEB_AUTH_REQUIRED !== 'false';
}
