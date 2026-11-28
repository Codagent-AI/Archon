import { expect, mock, test } from 'bun:test';
import { renderToString } from 'react-dom/server';
import type { Issue } from '../types';
import { useBuilderActions, type BuilderActions } from './use-builder-actions';

test.each([
  {
    effectiveSource: 'bundled',
    validateQuery: '',
    saveQuery: '?cwd=%2Frepo&source=project',
    renamedInPlace: undefined,
  },
  {
    effectiveSource: 'project',
    validateQuery: '?cwd=%2Frepo&source=project&name=original',
    saveQuery: '?cwd=%2Frepo&source=project&renameFrom=original',
    renamedInPlace: true,
  },
] as const)(
  'renames a $effectiveSource workflow through the builder',
  async ({ effectiveSource, validateQuery, saveQuery, renamedInPlace }) => {
    const originalWindow = globalThis.window;
    const originalFetch = globalThis.fetch;
    const calls: { method: string | undefined; url: string; name?: string }[] = [];
    globalThis.window = { prompt: () => 'new-name' } as Window & typeof globalThis;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      calls.push({ url: String(input), method: init?.method, name: body?.definition.name });
      return Response.json(
        init?.method === 'POST'
          ? { valid: true }
          : { filename: 'new-name.yaml', source: 'project', renamedInPlace }
      );
    }) as typeof fetch;

    const navigate = mock(() => {});
    const setServerIssues = mock((_issues: Issue[]) => {});
    let rename: BuilderActions['doRename'] | undefined;
    function Harness() {
      rename = useBuilderActions({
        name: 'original',
        cwd: '/repo',
        currentWorkflow: {
          name: 'original',
          description: 'Original workflow',
          meta: {},
          nodes: [{ id: 'step', variant: 'prompt', base: {}, data: { prompt: 'Check' } }],
        },
        existingNames: ['original'],
        effectiveSource,
        isCreateMode: false,
        projectQuery: '',
        navigate,
        setServerIssues,
        setDirty: () => {},
        setSourceOverride: () => {},
        setBusy: () => {},
      }).doRename;
      return null;
    }

    try {
      renderToString(<Harness />);
      await rename?.();
      expect(calls).toEqual([
        { url: `/api/workflows/validate${validateQuery}`, method: 'POST', name: 'new-name' },
        { url: `/api/workflows/new-name${saveQuery}`, method: 'PUT', name: 'new-name' },
      ]);
      expect(navigate).toHaveBeenCalledWith('/console/builder/new-name', { state: undefined });
      expect(setServerIssues).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
      globalThis.window = originalWindow;
    }
  }
);
