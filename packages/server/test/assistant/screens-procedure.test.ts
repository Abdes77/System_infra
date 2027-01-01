// The procedure `screens.check` through the whole request path, as signed-in members of a CRM
// workspace: who may call it, that a screen comes back cut to what the caller may see at that
// moment, that a hidden and an unknown id are answered the same, and that a refusal repeats
// nothing the caller wrote. The rules of the cut are proven in `screens.test.ts`.

import {
  FEATURE_KEYS,
  SCREEN_LIMITS,
  type ScreenDoc,
  type ScreenShapeCode,
} from '@erp/api-contract';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { seedTenant, signInAs, testApp } from '../../src/testing.ts';
import { grant } from '../ai/support.ts';
import {
  AMOUNT,
  type Answer,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { OWN_JOBS, versionOf } from './screens-support.ts';

type Settings = Record<string, unknown>;
type Node = ScreenDoc['root'];
interface Checked {
  screen: ScreenDoc | null;
  removed: number;
}

const OWN_ROLE = newId();
/** Reads only the deals the member owns, which are those the member made. */
const ownRole = {
  id: OWN_ROLE,
  kind: 'role',
  key: 'x_own_deals',
  rev: 1,
  body: {
    name: { en: 'Own deals' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true, when: OWN_JOBS }, create: { allow: true } } },
  },
} as unknown as ConfigObject;

/** A role that is changed counts at the next call, not after the time of the cache. */
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [ownRole]);
  await grant(ws.tenantId, { 'assistant.screens': true });
}, 60_000);

const check = (m: Member, screen: unknown, on: Workspace = ws): Promise<Answer<Checked>> =>
  answer(app.as(m.session, on.host).call('screens.check', { screen }));
const hold = (m: Member, roleId: string) =>
  setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'screens-procedure-test' },
    m.userId,
    [roleId],
  );

const block = (type: string, settings: Settings): Node => ({
  id: newId(),
  type,
  v: versionOf(type),
  settings,
});
const screenOf = (...children: Node[]): ScreenDoc => ({
  format: 1,
  title: 'My deals',
  root: { ...block('text', { text: { en: 'Overview' } }), children },
});
const list = (fields: string[], settings: Settings = {}) =>
  block('list', { typeId: DEAL, columns: fields.map((field) => ({ field })), ...settings });
const detail = (typeId: string, id: string, field: string) =>
  block('detail', { typeId, recordId: { value: id }, sections: [{ fields: [field] }] });

/** Four blocks, three of which use `field`: as a column, as a sum and as the order of a list. */
const dealsBy = (field: string) =>
  screenOf(
    list([NAME, field, STAGE]),
    block('figure', { typeId: DEAL, measure: { fn: 'sum', field } }),
    list([NAME], { sort: [{ field, dir: 'desc' }] }),
    block('figure', { typeId: DEAL, measure: { fn: 'count' } }),
  );

/** A node without the ids the server makes. */
const bare = ({ id: _, children, ...node }: Node): unknown => ({
  ...node,
  ...(children && { children: children.map(bare) }),
});
/** An answer without the ids the server makes. */
const plain = ({ status, data }: Answer<Checked>) => ({
  status,
  removed: data.removed,
  screen: data.screen && { ...data.screen, root: bare(data.screen.root) },
});
const whole = (screen: ScreenDoc, removed = 0) => plain({ status: 200, data: { screen, removed } });

const newRecord = async (m: Member, typeId: string, values: Settings) => {
  const made = await answer<{ id: string }>(
    app.as(m.session, ws.host).call('records.create', { typeId, values }),
  );
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return made.data.id;
};
const newDeal = (m: Member) => newRecord(m, DEAL, { [NAME]: 'Screen deal', [STAGE]: 'lead' });

describe('screens.check', () => {
  it('answers NOT_FOUND while the feature is off, which it is unless granted', async () => {
    expect(FEATURE_KEYS).toContain('assistant.screens');
    const other = await crmWorkspace();
    const off = await check(other.members.admin, dealsBy(AMOUNT), other);
    expect(off).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    // Also for a screen that would be refused: the feature is asked for first.
    const refused = await check(other.members.admin, { nonsense: true }, other);
    expect(refused).toEqual(off);
  }, 60_000);

  it('answers a caller without a session and one of another tenant as other procedures do', async () => {
    const email = `${unique('outsider')}@example.test`;
    const elsewhere = await seedTenant({
      subdomain: unique('other'),
      plan: 'standard',
      users: [email],
    });
    const callers: [{ cookie: string } | null, number][] = [
      [null, 401],
      [await signInAs(email, elsewhere.host), 401],
      [await signInAs(email, ws.host), 403],
    ];
    for (const [session, status] of callers) {
      const client = app.as(session, ws.host);
      const refused = await client.call('screens.check', { screen: dealsBy(AMOUNT) });
      expect(refused.status).toBe(status);
      expect(refused).toEqual(await client.call('records.list', { typeId: DEAL }));
    }
  });

  it('gives a member who sees everything the whole screen', async () => {
    const screen = dealsBy(AMOUNT);
    expect(plain(await check(ws.members.admin, screen))).toEqual(whole(screen));
  });

  it.each([
    ['board', { columnFieldId: STAGE, titleFieldId: NAME }],
    ['chart', { groupBy: { field: STAGE }, measure: { fn: 'count' } }],
    ['figure', { measure: { fn: 'count' } }],
  ])('keeps a stored %s of version 1 whole, and drops one with a saved view', async (type, own) => {
    const old = { ...block(type, { typeId: DEAL, ...own }), v: 1 };
    const screen = { format: 1, title: 'Deals', root: old } as ScreenDoc;
    const { status, data } = await check(ws.members.admin, screen);
    expect([status, data.removed]).toEqual([200, 0]);
    expect(bare((data.screen as ScreenDoc).root)).toEqual(bare(old));
    const refused = [
      { ...old, settings: { ...old.settings, viewId: newId() } },
      { ...old, v: versionOf(type) + 1 },
    ];
    for (const root of refused) {
      const got = await check(ws.members.admin, { ...screen, root });
      expect(got).toEqual({ status: 200, data: { screen: null, removed: 1 } });
    }
  });

  it('keeps a stored list of version 1 whole, alone and inside tabs, and cuts it as any other', async () => {
    const old = { ...list([NAME, AMOUNT], { sort: [{ field: NAME, dir: 'asc' }] }), v: 1 };
    const alone: ScreenDoc = { format: 1, title: 'Deals', root: old };
    const tabs = block('tabs', {
      tabs: [{ id: 'tab1', label: { en: 'Deals' } }],
      variable: 'tab',
    });
    const inTabs: ScreenDoc = { ...alone, root: { ...tabs, slots: { tab1: [old] } } };
    const listOf = ({ root }: ScreenDoc) => root.slots?.tab1?.[0] ?? root;
    for (const screen of [alone, inTabs]) {
      const { status, data } = await check(ws.members.admin, screen);
      expect([status, data.removed]).toEqual([200, 0]);
      expect(data.screen?.root.type).toBe(screen.root.type);
      expect(bare(listOf(data.screen as ScreenDoc))).toEqual(bare(old));
      // What the browser keeps is that answer, still of version 1: it stays as it is.
      const again = await check(ws.members.admin, data.screen);
      expect(again.data.removed).toBe(0);
      expect(bare(listOf(again.data.screen as ScreenDoc))).toEqual(bare(old));

      const cut = await check(ws.members.limited, screen);
      expect(cut.data.removed).toBe(1);
      expect(listOf(cut.data.screen as ScreenDoc).settings.columns).toEqual([{ field: NAME }]);
      expect(JSON.stringify(cut)).not.toContain(AMOUNT);
    }
    const refused = [
      { ...old, settings: { ...old.settings, viewId: newId() } },
      { ...old, settings: { ...old.settings, columns: [] } },
      { ...old, v: versionOf('list') + 1 },
    ];
    for (const root of refused) {
      const got = await check(ws.members.admin, { ...alone, root });
      expect(got).toEqual({ status: 200, data: { screen: null, removed: 1 } });
    }
    for (const v of [0, 1.5]) {
      expect((await check(ws.members.admin, { ...alone, root: { ...old, v } })).status).toBe(400);
    }
  });

  it('takes out what uses a hidden field: the column, the sum and the list in its order', async () => {
    const got = await check(ws.members.limited, dealsBy(AMOUNT));
    const left = screenOf(
      list([NAME, STAGE]),
      block('figure', { typeId: DEAL, measure: { fn: 'count' } }),
    );
    expect(plain(got)).toEqual(whole(left, 3));
    expect(JSON.stringify(got)).not.toContain(AMOUNT);
  });

  it('answers a hidden and an invented field the same', async () => {
    const hidden = await check(ws.members.limited, dealsBy(AMOUNT));
    const invented = await check(ws.members.limited, dealsBy(newId()));
    expect(hidden.status).toBe(200);
    expect(plain(invented)).toEqual(plain(hidden));
  });

  it('answers null when nothing is left, for a hidden and an invented type', async () => {
    const only = (typeId: string): ScreenDoc => ({
      format: 1,
      title: 'Companies',
      root: block('figure', { typeId, measure: { fn: 'count' } }),
    });
    for (const typeId of [COMPANY, newId()]) {
      const got = await check(ws.members.limited, only(typeId));
      expect(got).toEqual({ status: 200, data: { screen: null, removed: 1 } });
    }
    expect((await check(ws.members.admin, only(COMPANY))).data.removed).toBe(0);
  });

  it('goes by the rights of the moment: a member whose role changed gets less', async () => {
    const screen = dealsBy(AMOUNT);
    await hold(ws.mover, ROLE_IDS.admin);
    const first = await check(ws.mover, screen);
    expect(plain(first)).toEqual(whole(screen));
    await hold(ws.mover, LIMITED_ROLE);
    // What the browser kept is the screen of the first answer.
    const second = await check(ws.mover, first.data.screen);
    expect(second.data.removed).toBe(3);
    expect(plain(second)).toEqual(plain(await check(ws.members.limited, screen)));
  });

  it('takes out a detail and a filter naming a record the caller may not read, as for an invented one', async () => {
    await hold(ws.mover, OWN_ROLE);
    const own = await newDeal(ws.mover);
    const other = await newDeal(ws.members.admin);
    const naming = (id: string) =>
      screenOf(
        detail(DEAL, id, NAME),
        block('figure', {
          typeId: DEAL,
          measure: { fn: 'count' },
          filter: { v: 1, root: { op: 'eq', left: { field: 'id' }, right: { value: id } } },
        }),
        list([NAME]),
      );
    expect(plain(await check(ws.mover, naming(own)))).toEqual(whole(naming(own)));
    expect(plain(await check(ws.members.admin, naming(other)))).toEqual(whole(naming(other)));

    const unread = await check(ws.mover, naming(other));
    const invented = await check(ws.mover, naming(newId()));
    expect(plain(unread)).toEqual(whole(screenOf(list([NAME])), 2));
    expect(plain(invented)).toEqual(plain(unread));
    expect(JSON.stringify(unread)).not.toContain(other);

    // A record that is there, of a type the caller may not read at all.
    const field = objectOf('field', 'name', COMPANY).id;
    const company = await newRecord(ws.members.admin, COMPANY, { [field]: 'Screen company' });
    const showing = (id: string) => screenOf(detail(COMPANY, id, field), list([NAME]));
    expect(plain(await check(ws.members.admin, showing(company)))).toEqual(whole(showing(company)));
    const closed = await check(ws.mover, showing(company));
    expect(plain(closed)).toEqual(whole(screenOf(list([NAME])), 1));
    expect(plain(await check(ws.mover, showing(newId())))).toEqual(plain(closed));
    expect(JSON.stringify(closed)).not.toContain(company);
  });

  it('refuses a wrong shape without a word of what the caller wrote', async () => {
    const MARK = 'zebrafish';
    const good = screenOf(list([NAME]));
    const { root } = good;
    const issue = (path: (string | number)[], message: ScreenShapeCode) => ({
      path: ['screen', ...path],
      message,
    });
    const refused: [string, unknown, object[]][] = [
      ['an unknown member', { ...good, [MARK]: MARK }, [issue([], 'shape')]],
      [
        'an unknown member of a node',
        { ...good, root: { ...root, [MARK]: { [MARK]: MARK } } },
        [issue(['root'], 'shape')],
      ],
      [
        'actions',
        { ...good, root: { ...root, on: { click: [{ do: MARK }] } } },
        [issue(['root'], 'shape')],
      ],
      [
        'a slot',
        { ...good, root: { ...root, slots: { [`${MARK} !`]: [], [MARK]: [{ [MARK]: 1 }] } } },
        [issue(['root', 'slots'], 'shape')],
      ],
      [
        '13 blocks',
        screenOf(...Array.from({ length: SCREEN_LIMITS.blocks }, () => block(MARK, {}))),
        [issue([], 'too_many_blocks')],
      ],
      ['40 kB', { ...good, title: MARK.repeat(40_000 / MARK.length) }, [issue([], 'too_large')]],
    ];
    for (const [what, screen, issues] of refused) {
      const res = await app.fetch(
        new Request(`https://${ws.host}/api/rpc/screens/check`, {
          method: 'POST',
          headers: {
            origin: `https://${ws.host}`,
            cookie: ws.members.admin.session.cookie,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ json: { screen } }),
        }),
      );
      const body = await res.text();
      expect(res.status, what).toBe(400);
      expect(body, what).not.toContain(MARK);
      const { json } = JSON.parse(body) as { json: { code: string; data: { issues: object[] } } };
      expect(json.code, what).toBe('BAD_REQUEST');
      expect(json.data.issues, what).toHaveLength(issues.length);
      expect(json.data.issues, what).toMatchObject(issues);
    }
  });

  it('drops a member beside the screen without a word', async () => {
    const screen = screenOf(list([NAME]));
    const got = await answer<Checked>(
      app
        .as(ws.members.admin.session, ws.host)
        .call('screens.check', { screen, zebrafish: 'zebrafish' }),
    );
    expect(plain(got)).toEqual(whole(screen));
    expect(JSON.stringify(got)).not.toContain('zebrafish');
  });
});
