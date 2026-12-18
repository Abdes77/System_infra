// T10BS01: `records.totals` carries `thenBy` to the store and `key2` back (docs/contracts/
// records.md §6.7, design part 10, 2.22). Without the member in the API schema zod would drop
// `thenBy` silently; without `groupBy` the store answers `needs_groupBy`.
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, type Member, NAME, STAGE, type Workspace } from './support.ts';

interface Group {
  key: unknown;
  key2?: unknown;
  values: unknown[];
}
interface Failure {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}

let ws: Workspace;
const app = testApp();
const as = (m: Member) => app.as(m.session, ws.host);

beforeAll(async () => {
  ws = await crmWorkspace();
  for (const name of ['Then-by alpha', 'Then-by beta', 'Then-by alpha']) {
    const res = await as(ws.members.admin).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead' },
    });
    expect(res.status).toBe(200);
  }
});

describe('records.totals with thenBy', () => {
  it('returns key2 on every group, the pairs in order', async () => {
    const res = await answer<{ groups: Group[]; truncated: boolean }>(
      as(ws.members.admin).call('records.totals', {
        typeId: DEAL,
        filter: {
          v: 1,
          root: { op: 'startsWith', left: { field: NAME }, right: { value: 'Then-by' } },
        },
        groupBy: { field: STAGE },
        thenBy: { field: NAME },
        measures: [{ fn: 'count' }],
      }),
    );
    expect(res.status).toBe(200);
    expect(res.data).toEqual({
      groups: [
        { key: 'lead', key2: 'Then-by alpha', values: [2] },
        { key: 'lead', key2: 'Then-by beta', values: [1] },
      ],
      truncated: false,
    });
  });

  it('answers VALIDATION needs_groupBy for thenBy without groupBy', async () => {
    const res = await answer<Failure>(
      as(ws.members.admin).call('records.totals', {
        typeId: DEAL,
        thenBy: { field: NAME },
        measures: [{ fn: 'count' }],
      }),
    );
    expect(res.status).toBe(422);
    expect(res.data.code).toBe('VALIDATION');
    expect(res.data.data?.issues).toEqual([{ path: 'thenBy', code: 'needs_groupBy' }]);
  });
});
