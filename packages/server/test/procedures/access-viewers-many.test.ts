// `access.viewers` (TUI02S10) in a workspace of more than 100 members, which are read in several
// parts: somebody who leaves between two of them hides nobody else, and the pages hold everybody
// once. Who is no member any more is refused before the list is read.
import { newId } from '@erp/db/id';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  cursorPlace,
  membersNow,
  type ViewerPlace,
  viewersPage,
} from '../../src/access-viewers.ts';
import {
  addOrganizationMember,
  createAuth,
  findOrCreateUser,
  MemberError,
  removeOrganizationMember,
} from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { crmWorkspace, type Workspace } from './support.ts';

const EXTRA = 105;
let ws: Workspace;
const extra: string[] = [];
const adapterOf = async () => (await instanceOf(createAuth()).$context).adapter;
const headersOf = (m: { session: { cookie: string } }) =>
  new Headers({ host: ws.host, cookie: m.session.cookie });
const list = () => membersNow(headersOf(ws.members.admin), ws.tenantId, ws.members.admin.userId);

beforeAll(async () => {
  ws = await crmWorkspace();
  const tag = ws.tenantId.slice(-8);
  for (let i = 0; i < EXTRA; i += 1) {
    const userId = await findOrCreateUser(`viewers-${tag}-${i}@example.test`);
    await addOrganizationMember(ws.tenantId, userId);
    extra.push(userId);
  }
}, 120_000);
afterEach(() => vi.restoreAllMocks());

describe('the members access.viewers reads', () => {
  it('are all who stay, when somebody leaves between two parts of the list', async () => {
    const adapter = await adapterOf();
    const findMany = adapter.findMany.bind(adapter);
    let left: string | undefined;
    vi.spyOn(adapter, 'findMany').mockImplementation((async (query: { model: string }) => {
      const rows = (await findMany(query as never)) as { userId: string }[];
      // The first part of the list is read: one of those on it leaves before the next is asked for.
      if (query.model === 'member' && rows.length === 100 && left === undefined) {
        left = rows.find((r) => extra.includes(r.userId))?.userId as string;
        await removeOrganizationMember(ws.tenantId, left);
      }
      return rows;
    }) as never);
    const members = (await list()).map((m) => m.userId);
    expect(left).toBeDefined();
    const staying = [...Object.values(ws.members), ws.mover].map((m) => m.userId);
    staying.push(...extra.filter((id) => id !== left));
    expect(staying.filter((id) => !members.includes(id))).toEqual([]);
    expect(new Set(members).size).toBe(members.length);
  });

  it('are on the pages once each', async () => {
    const about = { tenantId: ws.tenantId, typeId: newId(), recordId: newId() };
    const seen: string[] = [];
    let after: ViewerPlace | undefined;
    for (;;) {
      const page = await viewersPage({
        about,
        after,
        limit: 20,
        list,
        judge: async () => ({ visible: true, roleIds: [] }),
      });
      seen.push(...(page?.members ?? []).map((m) => m.userId));
      if (!page?.nextCursor) break;
      after = cursorPlace(page.nextCursor, about) as ViewerPlace;
    }
    const now = (await list()).map((m) => m.userId);
    expect(now.length).toBeGreaterThan(100);
    expect(seen).toHaveLength(now.length);
    expect(new Set(seen)).toEqual(new Set(now));
  });

  it('are refused to who is no member any more, before the list is read', async () => {
    const { sales } = ws.members;
    const asSales = () => membersNow(headersOf(sales), ws.tenantId, sales.userId);
    expect((await asSales()).length).toBeGreaterThan(100);
    await removeOrganizationMember(ws.tenantId, sales.userId);
    const refused = await asSales().then(
      () => null,
      (error: unknown) => error,
    );
    expect(refused).toBeInstanceOf(MemberError);
    expect(refused).toMatchObject({ reason: 'forbidden' });
  });
});
