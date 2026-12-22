// @vitest-environment node
// Every fixture has the form `fixtures.ts` reads, names a page of Google and the day it was read,
// asks Google only for names it knows, and holds invented values only. Folders and files added
// later are covered as they are. That each rule catches a wrong file is proven in `tools.test.ts`.
import { describe, expect, it } from 'vitest';
import { CONTEXT, fixtureFolders, fixtureProblems, fixturesOf, rawFixturesOf } from './fixtures.ts';

describe('the fixtures', () => {
  it('are none for an operation without a folder', () => {
    expect(fixturesOf('noSuchOperation')).toEqual([]);
  });

  it('are read for the account and manager of the context', () => {
    expect([CONTEXT.accountId, CONTEXT.managerId]).toEqual(['1234567890', '9876543210']);
  });

  for (const folder of fixtureFolders()) {
    it(`of ${folder} are right`, () => {
      const files = rawFixturesOf(folder);
      expect(files.length, 'an empty folder').toBeGreaterThan(0);
      const problems = files.flatMap(({ file, raw }) =>
        fixtureProblems(file, raw).map((problem) => `${file}: ${problem}`),
      );
      expect(problems).toEqual([]);
    });
  }
});
