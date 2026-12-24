// `REGIONS` of `src/regions.ts` and the rows of `platform.regions` (migration 3110) are the same
// regions, and `servingRegion` answers what `platform.serving_region` answers: a change of one
// side alone fails here. Read only; whether a region is open is the table's alone.
import { describe, expect, it } from 'vitest';
import { REGIONS, servedDatabaseRegions, servingRegion } from '../../src/regions.ts';
import { withConn } from '../../src/testing.ts';

const rows = <T>(text: string, params: unknown[] = []): Promise<T[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params)) as Promise<T[]>;

describe('the regions in code and in platform.regions', () => {
  it('are the same rows: id, serving region, hosting region', async () => {
    const table = await rows<{ id: string; serving_region: string; hosting_region: string | null }>(
      'select id, serving_region, hosting_region from platform.regions',
    );
    expect(table.length).toBeGreaterThan(0);
    expect(
      Object.fromEntries(
        table.map((r) => [
          r.id,
          { servingRegion: r.serving_region, hostingRegion: r.hosting_region },
        ]),
      ),
    ).toEqual(REGIONS);
  });

  it('have the same serving region for every row, every region in code and an unknown id', async () => {
    const answers = await rows<{ id: string; serving: string }>(
      `select k.id, platform.serving_region(k.id) as serving
         from (select r.id from platform.regions r union select unnest($1::text[])) k`,
      [`{${[...Object.keys(REGIONS), 'zz', 'constructor'].join(',')}}`],
    );
    expect(answers.map((a) => a.id)).toEqual(expect.arrayContaining(['eu', 'zz', 'constructor']));
    for (const { id, serving } of answers) expect(servingRegion(id), id).toBe(serving);
    for (const region of answers.map((a) => a.id)) {
      expect(servedDatabaseRegions(region), region).toEqual(
        answers
          .filter((a) => a.serving === region)
          .map((a) => a.id)
          .sort(),
      );
    }
  });
});
