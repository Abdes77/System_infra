// The app compiled before the first test of a file that loads it inside its tests. The first import
// compiles it, which takes most of a test's time limit when nothing is cached (a new checkout, an
// emptied `node_modules/.vitest-cache`): that test then ran out of time, and the ones after it
// failed in its wake. A hook has a limit of its own for it.
import { beforeAll, vi } from 'vitest';

/**
 * Compiles the app, then what the file's tests load late beside it (`chunks`: a page that is a
 * chunk, the code of a block), each through the test's own `import` or `vi.importActual`. Call it
 * once, at the top level of the test file; a test still loads its modules afresh after
 * `vi.resetModules`.
 */
export function compileAppFirst(...chunks: (() => Promise<unknown>)[]): void {
  beforeAll(() => {
    vi.stubGlobal('__BUILD_ID__', 'test');
    vi.stubGlobal('__APP_ENV__', 'test');
  });
  // One hook for each part, the packages under the app first, so that each is held to the limit
  // of a hook on its own.
  const app = [
    () => import('react-dom/client'),
    () => import('@erp/i18n'),
    () => import('@erp/ui'),
    () => import('@erp/runtime'),
    () => import('../src/router.tsx'),
  ];
  for (const part of [...app, ...chunks]) {
    beforeAll(async () => {
      await part();
    });
  }
  beforeAll(() => {
    vi.unstubAllGlobals();
  });
}
