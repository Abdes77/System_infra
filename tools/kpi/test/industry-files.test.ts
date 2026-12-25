// Every KPI file of `tools/kpi/industry` keeps the contract of `tools/kpi/industry.mjs`; a new
// file joins by itself. Nothing is measured here.
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkExports, checkFolder, FOLDER } from '../industry.mjs';

describe('the files of the industry figures', () => {
  it('files: every file that is there is named and exports as the contract says, no id twice', async () => {
    const { ids, faults } = checkFolder(FOLDER);
    expect(faults).toEqual([]);
    if (ids.length === 0) console.log('no industry figure exists yet: nothing to check');
    const seen: string[] = [];
    for (const name of ids) {
      const exported = await import(pathToFileURL(join(FOLDER, `${name}.mjs`)).href);
      expect(checkExports(exported, name), name).toEqual([]);
      seen.push(exported.id);
    }
    expect(new Set(seen).size).toBe(seen.length);
  });
});
