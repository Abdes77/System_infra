// The report permission matrix of part 10B (docs/design/part-10.md section 5, T10B, "K2 cases";
// 2.22, 2.25; KPI K2 beside the frozen `../contract/matrix.test.ts`). Every case of
// `part-10b-oracle.ts` runs on both storage settings for one person of a real tenant: the
// reported type of each storage, the persons' roles (the oracle's `RoleDef`s) and one report page
// per block and storage are published as the tenant's own objects, each person holds one role
// and is signed in. What a case sees must be what the reference model expects:
// - screen: the block's needs from `@erp/print/report` (the named needs and `needs` of its
//   definition), sent to `records.totals` and `records.list` with the person's session through
//   the client API (`testApp().as(...)`), so the zod schema with `thenBy` and the person's store
//   answer, refusals as the API answers them;
// - spreadsheet: `exportReport` on a stored `report` output of the person, the bytes unzipped
//   with `fflate` and the sheet read back (`readXlsx`). The pages have a `report.export`, as a page
//   with export buttons does, so a page whose one block is gone for the person is still a report.
// Records are made through a `systemPolicy()` store (tests may). Every case asserts the absence
// of the markers only a forbidden row, the deleted record, the other storage or a hidden field
// holds. How a case runs is in `part-10b-run.ts`.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { STORAGES } from '../contract/support.ts';
import {
  BLOCK_FIELDS,
  BLOCKS,
  FIELD_MODES,
  PATHS,
  part10bCases,
  READ_RULES,
  typeIn,
} from './part-10b-oracle.ts';
import { expectScreen, expectSheet, SCHEMA, seedPart10b, sheetOf } from './part-10b-run.ts';

it('the matrix of part 10B has at least 80 cases on each storage setting (design part 10, section 5)', () => {
  const fields = BLOCKS.reduce((n, b) => n + BLOCK_FIELDS[b].length, 0);
  const product = READ_RULES.length * fields * FIELD_MODES.length * PATHS.length;
  let total = 0;
  for (const storage of STORAGES) {
    const n = part10bCases(typeIn(SCHEMA, storage), storage).length;
    expect(n).toBe(product);
    expect(n).toBeGreaterThanOrEqual(80);
    total += n;
  }
  expect(total).toBe(352);
});

beforeAll(async () => {
  await seedPart10b(STORAGES);
}, 600_000);
afterAll(() => {
  vi.unstubAllEnvs();
});

describe.each(STORAGES)('report permission matrix of part 10B on %s storage', (storage) => {
  for (const c of part10bCases(typeIn(SCHEMA, storage), storage)) {
    it(c.title, async () => {
      expect.hasAssertions();
      if (c.path === 'screen') {
        await expectScreen(c);
        return;
      }
      expectSheet(c, await sheetOf(c));
    }, 60_000);
  }
});
