// @vitest-environment node
// Orders 456 and 510: the task of a TikTok lead file has a source only when its keeper says that a request
// of this very tenant, account and form made it. The keeper (TADI) stands here as a list in memory.
import type { TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjectId, ObjectIdKind } from '../../src/advertising/binding.ts';
import {
  type LeadTaskPort,
  leadTasks,
  registerLeadTasks,
} from '../../src/advertising/core/lead-task-port.ts';
import { unlistedId } from '../../src/advertising/core/named-ids.ts';
import { makeOwned, sourcesOf } from '../../src/advertising/core/owned.ts';
import { checkAccount } from '../../src/advertising/transport/accounts.ts';
import { staysInAccount } from '../../src/advertising/transport/reach.ts';
import type { WireRequest } from '../../src/advertising/transport/wire-types.ts';
import { attackCase } from './attacks/cases.ts';
import { claim, externalId, purgeAll, putAccount, tenant } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});
afterAll(purgeAll);

const FROM = '2026-12-01T00:00:00.000Z';
const CENTER = '7300000000000000009';

const form = (id: string): ObjectId => ({ kind: 'lead_form', id });
const task = (id: string): ObjectId => ({ kind: 'task', id });

/** What the keeper wrote down when a request was answered with a task. */
const kept: { tenantId: string; accountId: string; formId: string; taskId: string }[] = [];
const keeper: LeadTaskPort = {
  holds: async (db, asked) =>
    kept.some(
      (one) =>
        one.tenantId === db.tenantId &&
        one.accountId === asked.accountId &&
        one.formId === asked.formId &&
        one.taskId === asked.taskId,
    ),
};

interface Account {
  db: TenantDb;
  id: string;
  number: string;
}
/** Forms by their route: a lead form of an account that `sourcesOf` knows without a row. */
async function putForm(at: Account, id = externalId()): Promise<string> {
  await claim(at.db, { platform: 'tiktok', kind: 'form', externalId: id }, at.id);
  return id;
}
async function putTikTok(db: TenantDb, origin: 'managed' | 'connected'): Promise<Account> {
  const { id, externalId: number } = await putAccount(db, {
    platform: 'tiktok',
    origin,
    routes: false,
  });
  return { db, id, number };
}
function made(at: Account, formId: string): string {
  const taskId = externalId();
  kept.push({ tenantId: at.db.tenantId, accountId: at.id, formId, taskId });
  return taskId;
}

const known = async (at: Account, ids: ObjectId[], recorded: ObjectId[] = []) =>
  (await sourcesOf(at.db, { accountId: at.id, ids, recorded })).ok;

/** The request for the file, as the wire writes it: it names the account and the task alone. */
const fileOf = (at: Account, taskId: string): WireRequest => ({
  method: 'GET',
  url: `https://business-api.tiktok.com/open_api/v1.3/page/lead/task/download/?advertiser_id=${at.number}&task_id=${taskId}`,
  headers: { 'Access-Token': '{{secret:oauthAccessToken}}' },
  secrets: ['oauthAccessToken'],
});

/** What the door says of that request, given the list a step would hand it. */
async function leaves(at: Account, taskId: string, ids: ObjectId[]): Promise<boolean> {
  const found = await sourcesOf(at.db, { accountId: at.id, ids, recorded: [] });
  const names = found.ok ? found.names : [];
  const owned = found.ok && (await makeOwned(names)(at.db, at.id, names));
  const answer = checkAccount({
    platform: 'tiktok',
    request: fileOf(at, taskId),
    row: { externalId: at.number, parentExternalId: CENTER },
    accountOf: at.number,
    objects: { ids: names, owned },
    ourCenter: CENTER,
  });
  return answer.ok;
}

let t1: TenantDb;
let t2: TenantDb;
beforeAll(async () => {
  [t1, t2] = await Promise.all([tenant(), tenant()]);
});

describe('the port', () => {
  it('answers null, then what was registered last', () => {
    expect(leadTasks()).toBeNull();
    const first = { ...keeper };
    registerLeadTasks(first);
    expect(leadTasks()).toBe(first);
    registerLeadTasks(keeper);
    expect(leadTasks()).toBe(keeper);
  });
});

describe.each(['managed', 'connected'] as const)('a lead task of a %s account', (origin) => {
  let a4: Account;
  let f1: string;
  let k1: string;
  beforeAll(async () => {
    a4 = await putTikTok(t1, origin);
    f1 = await putForm(a4);
    k1 = made(a4, f1);
  });
  beforeEach(() => registerLeadTasks(keeper));

  it('has a source beside its own form, and its file may be fetched', async () => {
    expect(
      await sourcesOf(t1, { accountId: a4.id, ids: [task(k1), form(f1)], recorded: [] }),
    ).toEqual({
      ok: true,
      names: [k1, f1],
    });
    expect(await leaves(a4, k1, [form(f1), task(k1)])).toBe(true);
    // The form twice is one form.
    expect(await known(a4, [form(f1), task(k1), form(f1)])).toBe(true);
    const step = { formId: f1, from: FROM, cursor: `file:us:${k1}` };
    expect(unlistedId('listLeads', step, [form(f1), task(k1)])).toBeNull();
  });

  it(`${attackCase('A2-26').title}, ${origin}`, async () => {
    const b4 = await putTikTok(t2, origin);
    const g1 = await putForm(b4);
    const k2 = made(b4, g1);
    for (const ids of [[form(f1), task(k2)], [form(g1), task(k2)], [task(k2)]]) {
      expect(await known(a4, ids)).toBe(false);
      expect(await leaves(a4, k2, ids)).toBe(false);
      // T1 with the account of T2.
      expect(await known({ ...b4, db: t1 }, ids)).toBe(false);
    }
    // An empty list is no way round: nothing vouches for the task.
    expect(await leaves(a4, k2, [])).toBe(false);
    expect(await leaves(a4, k2, [form(f1)])).toBe(false);
    if (origin === 'managed')
      for (const vouched of [true, false])
        expect(staysInAccount('tiktok', fileOf(a4, k2), vouched)).toBe(vouched);
    expect(await leaves(b4, k2, [form(g1), task(k2)])).toBe(true);
  });

  it(`${attackCase('A2-27').title}, ${origin}`, async () => {
    // A tenant has one managed account at a platform, so its other one is connected.
    const a5 = await putTikTok(t1, 'connected');
    const f5 = await putForm(a5);
    const k5 = made(a5, f5);
    expect(await known(a4, [form(f1), task(k5)])).toBe(false);
    expect(await known(a4, [form(f5), task(k5)])).toBe(false);
    expect(await known(a5, [form(f5), task(k1)])).toBe(false);
    expect(await known(a5, [form(f5), task(k5)])).toBe(true);
    expect(await known(a4, [form(f1), task(k1)])).toBe(true);
  });

  it(`${attackCase('A2-28').title}, ${origin}`, async () => {
    const f2 = await putForm(a4);
    made(a4, f2);
    expect(await known(a4, [form(f2), task(k1)])).toBe(false);
    for (const ids of [
      [form(f1), form(f2), task(k1)],
      [task(k1), form(f2), form(f1)],
      [form(f1), task(k1), form('nobody')],
      [task(k1)],
    ]) {
      expect(await known(a4, ids)).toBe(false);
    }
    // The form as something else than a form is none.
    for (const kind of ['campaign', 'identity', 'report'] as ObjectIdKind[])
      expect(await known(a4, [{ kind, id: f1 }, task(k1)], [{ kind, id: f1 }])).toBe(false);
    // The step says one form and its input another.
    const step = { formId: f2, from: FROM, cursor: `file:us:${k1}` };
    expect(unlistedId('listLeads', step, [form(f1), task(k1)])).toEqual(form(f2));
    expect(await known(a4, [form(f1), task(k1)])).toBe(true);
  });

  it(`${attackCase('A2-29').title}, ${origin}`, async () => {
    expect(await known(a4, [form(f1), task(externalId())])).toBe(false);
    const short = made(a4, f1);
    const ids = [form(f1), task(short)];
    expect(await known(a4, ids)).toBe(true);
    kept.splice(
      kept.findIndex((one) => one.taskId === short),
      1,
    );
    expect(await known(a4, ids)).toBe(false);
    // The port is asked for each request, and for exactly this.
    const holds = vi.fn(async () => true);
    registerLeadTasks({ holds });
    await known(a4, ids);
    await known(a4, ids);
    const asked = [t1, { accountId: a4.id, formId: f1, taskId: short }];
    expect(holds.mock.calls).toEqual([asked, asked]);
    // A form without a source ends it before the port is asked.
    await known(a4, [task(short), form('nobody')]);
    expect(holds).toHaveBeenCalledTimes(2);
  });

  it(`${attackCase('A2-30').title}, ${origin}`, async () => {
    const id = externalId();
    const kinds = ['task', 'report', 'lead', 'lead_form', 'campaign', 'extension'] as const;
    const recorded = kinds.map((kind) => ({ kind, id }));
    expect(await known(a4, [form(f1), task(id)], recorded)).toBe(false);
    expect(await known(a4, [task(id)], [...recorded, form(f1)])).toBe(false);
  });

  it(`${attackCase('A2-31').title}, ${origin}`, async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const ids = [form(f1), task(k1)];
    const answers: (LeadTaskPort | null)[] = [
      null,
      { holds: async () => 1 as never },
      { holds: async () => 'true' as never },
      { holds: async () => undefined as never },
      { holds: () => true as never },
      { holds: async () => Promise.reject(new Error(`no ${k1}`)) },
      {
        holds: () => {
          throw new Error(`no ${k1}`);
        },
      },
    ];
    const seen: boolean[] = [];
    for (const port of answers) {
      registerLeadTasks(port as LeadTaskPort);
      seen.push(await known(a4, ids));
      expect(await known(a4, [form(f1)])).toBe(true);
    }
    // `true` without a promise is the one of them that is a yes.
    expect(seen).toEqual([false, false, false, false, true, false, false]);
    // Staff hear of a port that throws, without what it said.
    expect(said.mock.calls.map(([name]) => name)).toEqual([
      'ads.our_mistake',
      'ads.alarm',
      'ads.our_mistake',
      'ads.alarm',
    ]);
    expect(JSON.stringify(said.mock.calls)).not.toContain(k1);
    said.mockRestore();
  });
});

it('a task exists at TikTok alone', async () => {
  registerLeadTasks({ holds: async () => true });
  const { id } = await putAccount(t1, { platform: 'meta', routes: false });
  const formId = externalId();
  await claim(t1, { platform: 'meta', kind: 'form', externalId: formId }, id);
  const at = { db: t1, id, number: '' };
  expect(await known(at, [form(formId)])).toBe(true);
  expect(await known(at, [form(formId), task('77001')])).toBe(false);
});
