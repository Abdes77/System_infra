// @vitest-environment node
// Contract section 15, "Registering": only the shared ground of the bindings, `advertising/platforms/`,
// registers one or says that it is wrapped. The binding itself refuses a bare one (`binding.test.ts`);
// here nobody else in the server so much as names the two functions.
import { describe, expect, it } from 'vitest';
import { ADVERTISING, filesNaming, type Source, serverSources } from './binding-setup.ts';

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
});
