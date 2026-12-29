// @vitest-environment node
// Contract section 15, "Registering": only the shared ground of the bindings, `advertising/platforms/`,
// registers one or says that it is wrapped. The binding itself refuses a bare one (`binding.test.ts`);
// here nobody else in the server so much as names the two functions.
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  ADVERTISING,
  filesNaming,
  type Source,
  serverSources,
  withoutComments,
} from './binding-setup.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const problems = (sources: readonly Source[]): string[] =>
  filesNaming(
    sources,
    ['markWrapped', 'registerAdsBinding'],
    (file) => file === `${ADVERTISING}binding.ts` || file.startsWith(`${ADVERTISING}platforms/`),
  );

describe('who registers a binding', () => {
  it('nobody outside platforms/', () => {
    const sources = serverSources();
    expect(sources.length).toBeGreaterThan(500);
    expect(sources.map(({ file }) => file)).toContain(`${ADVERTISING}binding.ts`);
    expect(problems(sources)).toEqual([]);
  });

  it.each([
    ['a call', `import { registerAdsBinding } from './binding.ts';\nregisterAdsBinding(google);`],
    ['another name', `import { registerAdsBinding as add } from './binding.ts';\nadd(google);`],
    ['a namespace', `import * as ads from './binding.ts';\nads.registerAdsBinding(google);`],
    ['a re-export', `export { registerAdsBinding } from './advertising/binding.ts';`],
    ['a mark', `import { markWrapped } from './binding.ts';\nmarkWrapped({ ...bare }, bare);`],
  ])('finds %s, planted outside platforms/', (_, code) => {
    for (const file of [
      `${ADVERTISING}core/planted.ts`,
      // Neither the folder's name elsewhere nor a file beside it is the folder.
      `${ADVERTISING}transport/platforms/planted.ts`,
      `${ADVERTISING}platforms.ts`,
      'packages/server/src/index.ts',
    ]) {
      expect(problems([{ file, code }])).toEqual([file]);
    }
    expect(problems([{ file: `${ADVERTISING}platforms/index.ts`, code }])).toEqual([]);
  });

  it('sees a call behind a comment, and no comment as a call', () => {
    const planted = (text: string): string[] =>
      problems([{ file: `${ADVERTISING}core/planted.ts`, code: withoutComments(text) }]);
    for (const text of [
      '/* once */ registerAdsBinding(google);',
      '/** once */\nregisterAdsBinding(google);',
      '/*\n * once\n */ registerAdsBinding(google);',
      'registerAdsBinding(google); // once',
    ]) {
      expect(planted(text)).toHaveLength(1);
    }
    for (const text of [
      '// registerAdsBinding(google);',
      '/** `registerAdsBinding` is called by platforms/. */\nconst a = 1;',
      '/**\n * See\n * registerAdsBinding.\n */\nconst a = 1;',
    ]) {
      expect(planted(text)).toEqual([]);
    }
  });
});
