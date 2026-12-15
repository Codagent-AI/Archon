// @archon-test-isolated
import { describe, expect, mock, test } from 'bun:test';

mock.module('@archon/paths/bundled-build', async () => ({
  ...(await import('@archon/paths/bundled-build')),
  BUNDLED_IS_BINARY: true,
}));

const { scriptRuntimeOnHostPath } = await import('./script-runtime');

describe('scriptRuntimeOnHostPath in a compiled Archon', () => {
  // The binary runs bun scripts on its own Bun, so a missing `bun` on PATH is no problem.
  test('finds bun without one on PATH, and still looks for uv', () => {
    const host = { cwd: process.cwd(), envVars: { PATH: '' } };
    expect(scriptRuntimeOnHostPath('bun', host)).toBe(true);
    expect(scriptRuntimeOnHostPath('uv', host)).toBe(false);
  });
});
