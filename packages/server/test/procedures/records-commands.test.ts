// Repeat-safe saves over the API (step T03S05; docs/contracts/records.md §6.14; design part 03,
// D6 and 4.4): `records.create`, `records.update` and `records.remove` take `commandId`, and the
// handlers pass it to the store, so a save sent twice is applied once. Another user's
// `commandId` is VALIDATION `key_reused` with nothing of the first save; a `commandId` that is
// no UUID is refused by the input schema.
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, type Member, NAME, STAGE, type Workspace } from './support.ts';

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Failure {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}

const app = testApp();
let ws: Workspace;
const as = (m: Member) => app.as(m.session, ws.host);

beforeAll(async () => {
  ws = await crmWorkspace();
});

const create = <T>(m: Member, name: string, commandId?: string) =>
  answer<T>(
    as(m).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead' },
      ...(commandId ? { commandId } : {}),
    }),
  );
const listByName = async (name: string) => {
  const res = await answer<{ rows: Row[] }>(
    as(ws.members.admin).call('records.list', {
      typeId: DEAL,
      filter: { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: name } } },
    }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data.rows;
};

describe('commandId on records.create, records.update and records.remove', () => {
  it('create sent twice with one commandId makes one record and answers it twice', async () => {
    const name = `Once ${newId().slice(-8)}`;
    const commandId = newId();
    const first = await create<Row>(ws.members.admin, name, commandId);
    const second = await create<Row>(ws.members.admin, name, commandId);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    expect(second.status).toBe(200);
    expect(second.data).toEqual(first.data);
    expect((await listByName(name)).map((r) => r.id)).toEqual([first.data.id]);
    // Without a commandId the same save is a second record.
    await create<Row>(ws.members.admin, name);
    expect(await listByName(name)).toHaveLength(2);
  });

  it('update and remove sent twice with one commandId are applied once', async () => {
    const row = (await create<Row>(ws.members.admin, `Edit ${newId().slice(-8)}`)).data;
    const commandId = newId();
    const update = () =>
      answer<Row>(
        as(ws.members.admin).call('records.update', {
          typeId: DEAL,
          id: row.id,
          expectedVersion: 1,
          values: { [NAME]: 'Edited once' },
          commandId,
        }),
      );
    const u1 = await update();
    const u2 = await update();
    expect(u1.status, JSON.stringify(u1.data)).toBe(200);
    expect(u2.status).toBe(200);
    expect(u2.data).toEqual(u1.data);
    expect(u1.data.version).toBe(2);

    const removeId = newId();
    const remove = () =>
      answer<{ id: string }>(
        as(ws.members.admin).call('records.remove', {
          typeId: DEAL,
          id: row.id,
          expectedVersion: 2,
          commandId: removeId,
        }),
      );
    expect(await remove()).toMatchObject({ status: 200, data: { id: row.id } });
    expect(await remove()).toMatchObject({ status: 200, data: { id: row.id } });
    // Without the commandId a second remove finds nothing.
    const again = await answer<Failure>(
      as(ws.members.admin).call('records.remove', {
        typeId: DEAL,
        id: row.id,
        expectedVersion: 3,
      }),
    );
    expect(again.status).toBe(404);
  });

  it("another user's commandId is VALIDATION key_reused with nothing of the first save", async () => {
    const name = `Private ${newId().slice(-8)}`;
    const commandId = newId();
    const first = await create<Row>(ws.members.admin, name, commandId);
    expect(first.status).toBe(200);
    const reused = await create<Failure>(ws.members.sales, 'Mine', commandId);
    expect(reused.status).toBe(422);
    expect(reused.data.code).toBe('VALIDATION');
    expect(reused.data.data?.issues).toEqual([{ path: 'commandId', code: 'key_reused' }]);
    expect(JSON.stringify(reused.data)).not.toContain(first.data.id);
    expect(JSON.stringify(reused.data)).not.toContain(name);
  });

  it('a commandId that is not a UUID is refused before the store', async () => {
    const res = await create<Failure>(ws.members.admin, 'Bad key', 'not-a-uuid');
    expect(res.status).toBe(400);
    expect(await listByName('Bad key')).toEqual([]);
  });
});
