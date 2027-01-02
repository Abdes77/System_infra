// `sites.entries.*` at the API level (track TWS8, step S04n; autobuild/SPEC.md Q45.804, Q45.806): who
// reads what of an entry, decided by the caller's own record store; who may accept and discard, in
// which stage of an unpaid account, and what each does; the module's operations and the assistant's
// cards. Who wins at the same moment is in ../sites/entries/decide.test.ts. Workspaces of this file only.
import { contract, eachProcedure } from '@erp/api-contract';
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { cardOf, runAction } from '../../src/assistant/index.ts';
import { offeredAction } from '../../src/assistant/run.ts';
import { registerServerJobs } from '../../src/index.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { contextOf } from '../assistant/support.ts';
import { supportSession } from '../device/support.ts';
import { onKinds, putOn } from '../offers/support.ts';
import { unique } from '../request-path/support.ts';
import { plant } from '../sites/entries/erase-support.ts';
import {
  actor,
  entriesOf,
  homeZero,
  leadStore,
  leadsOf,
  send,
  sendAs,
  someone,
  spaced,
  staffLead,
  work,
} from '../sites/entries/lead-support.ts';
import {
  alter,
  type Caller,
  caller,
  type EntriesWorkspace,
  entriesWorkspace,
  given,
  LEAD,
  NUMBERLESS,
  refused,
  type View,
} from '../sites/entries/workspace-support.ts';
import { rowsOf } from '../sites/store-support.ts';
import { makeSite, setFeatures, setOverdue, tenantSql } from '../sites/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { DEAL, NAME, ROLE_IDS, STAGE } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let a: EntriesWorkspace;
let b: EntriesWorkspace;
let app: ReturnType<typeof testApp>;
let as: Caller;
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  [a, b] = [await entriesWorkspace(), await entriesWorkspace()];
  app = testApp();
  as = caller(() => app, a.ws);
}, 120_000);
afterAll(removeSupportStaff);
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  for (const one of [a, b]) if (one) await purgeTenant(one.ws.tenantId);
}, 30_000);

interface Listed {
  entries: View[];
  nextCursor: string | null;
}
const list = (member = a.people.admin, input: object = {}) =>
  given(as<Listed>(member, 'sites.entries.list', { limit: 50, ...input }));
const get = (entryId: string, member = a.people.admin) =>
  given(as<View>(member, 'sites.entries.get', { entryId }));
const MISSING = [404, 'NOT_FOUND'];
const PROCEDURES = ['list', 'get', 'forRecord', 'accept', 'discard'] as const;
const inputOf = (name: (typeof PROCEDURES)[number], entryId: string, recordId = newId()) =>
  name === 'list' ? {} : name === 'forRecord' ? { typeId: LEAD, recordId } : { entryId };

/** What somebody sent, with the lead it became. */
async function joined(who = someone()): Promise<{ id: string; recordId: string }> {
  const id = await send(a.side, { person: who, answers: [message('Our roof leaks.')] });
  await work(a.side);
  const entry = (await entriesOf(a.side)).find((one) => one.id === id);
  return { id, recordId: entry?.record_id as string };
}
const message = (value: string) => ({ label: 'Message', kind: 'message' as const, value });

describe('reading', () => {
  it('a booking by its time alone: what stands behind it, the hash of a token, is in no answer', async () => {
    const hash = 'c0ffee'.padEnd(64, '9');
    const slot = '2031-03-04T14:00Z';
    const who = someone();
    const of = { kind: 'booking', person: who } as const;
    const held = await send(a.side, { ...of, hold: true, reference: `${slot} ${hash}` });
    // One that took no time has nothing behind it, and an order is called what it is called.
    const tried = await send(a.side, { ...of, suspect: true, reference: slot });
    const order = await send(a.side, { ...of, kind: 'order', hold: true, reference: 'order 17 b' });
    const joinedTo = (await joined()).recordId;
    await tenantSql(a.side.t, 'migrator', [
      [
        `update tenant.site_entries set type_id = $3::uuid, record_id = $4::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [a.ws.tenantId, held, LEAD, joinedTo],
      ],
    ]);
    const answers: Record<(typeof PROCEDURES)[number], unknown> = {
      list: await list(),
      get: [await get(held), await get(tried), await get(order)],
      forRecord: await given(
        as(a.people.admin, 'sites.entries.forRecord', { typeId: LEAD, recordId: joinedTo }),
      ),
      accept: await given(as(a.people.admin, 'sites.entries.accept', { entryId: tried })),
      discard: await as(a.people.admin, 'sites.entries.discard', { entryId: held }),
    };
    // Each procedure of the contract that answers entries is asked above.
    expect(Object.keys(contract.sites.entries).toSorted()).toEqual(Object.keys(answers).toSorted());
    for (const [name, answer] of Object.entries(answers)) {
      expect(JSON.stringify(answer), name).not.toContain('c0ffee');
    }
    const references = (entries: View[]) =>
      entries
        .filter(({ id }) => [held, tried, order].includes(id))
        .map(({ reference }) => reference);
    expect(references((answers.list as Listed).entries)).toEqual(['order 17 b', slot, slot]);
    expect(references(answers.get as View[])).toEqual([slot, slot, 'order 17 b']);
    expect(references((answers.forRecord as Listed).entries)).toEqual([slot]);
  });

  it('an entry with its lead, as the admin sees it, and nothing that is not for him', async () => {
    const who = someone();
    const { id, recordId } = await joined(who);
    const entry = await get(id);
    expect(entry).toEqual({
      id,
      siteId: a.side.site.siteId,
      page: 'home',
      kind: 'form',
      reference: null,
      state: 'done',
      suspect: false,
      errorCode: null,
      at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      lead: { typeId: LEAD, recordId },
      person: who,
      answers: [message('Our roof leaks.')],
    });
    expect((await list()).entries.find((one) => one.id === id)).toEqual(entry);
    const { entries } = await given(
      as<Listed>(a.people.viewer, 'sites.entries.forRecord', { typeId: LEAD, recordId }),
    );
    expect(entries).toEqual([entry]);
  });

  it('this file knows every procedure of the group, and nobody signed in reaches one', async () => {
    const paths: string[] = [];
    eachProcedure(contract, (path) => {
      const name = path.join('.');
      if (name.startsWith('sites.entries.')) paths.push(name);
    });
    expect(paths.sort()).toEqual(PROCEDURES.map((name) => `sites.entries.${name}`).sort());
    const id = await send(a.side, { suspect: true });
    for (const name of PROCEDURES) {
      const got = await app.as(null, a.ws.host).call(`sites.entries.${name}`, inputOf(name, id));
      expect([name, got.status]).toEqual([name, 401]);
    }
  });

  it('a member without the grant reads what was sent for a record, and no list', async () => {
    const { id, recordId } = await joined();
    const { viewer } = a.people;
    for (const name of PROCEDURES.filter((one) => one !== 'forRecord')) {
      expect([name, await refused(as(viewer, `sites.entries.${name}`, inputOf(name, id)))]).toEqual(
        [name, [403, 'FORBIDDEN']],
      );
    }
    expect((await as(viewer, 'sites.entries.forRecord', { typeId: LEAD, recordId })).status).toBe(
      200,
    );
  });

  it('a lead the reader may not read: the row stays, without the lead, the person and the answers', async () => {
    const { id, recordId } = await joined();
    const { blind } = a.people;
    const whole = await get(id);
    const { person: _p, answers: _a, ...head } = whole;
    const shown = { ...head, lead: null, hidden: true };
    expect(await get(id, blind)).toEqual(shown);
    expect((await list(blind)).entries.find((one) => one.id === id)).toEqual(shown);
    // The same answer, to the last sign, as for a record nobody has, and for one of a type nobody has.
    const bodies = new Set<string>();
    for (const input of [
      { typeId: LEAD, recordId },
      { typeId: LEAD, recordId: newId() },
      { typeId: newId(), recordId },
      { typeId: DEAL, recordId },
    ]) {
      expect(await refused(as(blind, 'sites.entries.forRecord', input))).toEqual(MISSING);
      bodies.add(JSON.stringify((await as(blind, 'sites.entries.forRecord', input)).data));
    }
    expect([...bodies]).toHaveLength(1);
    // A deleted one is nobody's to read.
    await (await leadStore(a.side)).remove(LEAD, recordId, { expectedVersion: 1 });
    expect(await get(id)).toMatchObject({ lead: null, hidden: true });
    expect(
      await refused(as(a.people.admin, 'sites.entries.forRecord', { typeId: LEAD, recordId })),
    ).toEqual(MISSING);
  });

  it('a hidden e-mail field takes what was typed for it out, also where there is no lead yet', async () => {
    const [one, two] = [someone(), someone()];
    const { id, recordId } = await joined(one);
    const waits = await send(a.side, { person: two, suspect: true });
    const { hider } = a.people;
    expect((await get(id, hider)).person).toEqual({ name: one.name, phone: one.phone });
    expect((await get(waits, hider)).person).toEqual({ name: two.name, phone: two.phone });
    const all = JSON.stringify([
      await list(hider),
      await given(as(hider, 'sites.entries.forRecord', { typeId: LEAD, recordId })),
    ]);
    expect(all).not.toContain(one.email);
    expect(all).not.toContain(two.email);
    expect(all).toContain(one.phone);
  });

  it('an emptied entry has neither person nor answers', async () => {
    const id = await send(a.side, { suspect: true });
    await alter(a.side, id, { answers: null });
    const shown = await get(id);
    expect(shown).toMatchObject({ person: null, answers: null });
    expect(shown.hidden).toBeUndefined();
  });

  it('visitor, landing address, consent, keys and command are in no answer', async () => {
    const visitorId = newId();
    const id = await send(a.side, {
      suspect: true,
      visitorId,
      landingUrl: 'https://www.example.test/offer?utm_source=paper',
      consent: 'granted',
    });
    const entry = (await entriesOf(a.side)).find((one) => one.id === id) as unknown as Record<
      string,
      string | string[]
    >;
    const answers = JSON.stringify([await get(id), await list()]);
    for (const word of [
      visitorId,
      'utm_source',
      'granted',
      entry.command_id as string,
      ...(entry.person_keys as string[]),
    ]) {
      expect(word).toBeTruthy();
      expect(answers).not.toContain(word);
    }
  });

  it('pages, the newest first and each once, also when many came at one moment; and each filter', async () => {
    const own = await entriesWorkspace();
    try {
      const asked = caller(() => app, own.ws);
      const page = (input: object) =>
        given(asked<Listed>(own.people.admin, 'sites.entries.list', input));
      const other = await makeSite(own.side.t);
      const at = '2026-03-01T10:00:00.123456Z';
      const ids = await plant(
        own.side,
        Array.from({ length: 7 }, (_, i) => ({
          at: i < 5 ? at : `2026-03-02T10:00:0${i}Z`,
          suspect: i % 2 === 0,
          state: i === 6 ? ('failed' as const) : ('received' as const),
        })),
      );
      const wanted = [...ids.slice(5).reverse(), ...ids.slice(0, 5).sort().reverse()];
      const got: string[] = [];
      let cursor: string | null = null;
      do {
        const answer: Listed = await page({ limit: 2, ...(cursor === null ? {} : { cursor }) });
        got.push(...answer.entries.map(({ id }) => id));
        cursor = answer.nextCursor;
      } while (cursor !== null);
      expect(got).toEqual(wanted);
      const idsBy = async (input: object) => (await page(input)).entries.map(({ id }) => id);
      expect(await idsBy({ state: 'failed' })).toEqual([ids[6]]);
      expect((await idsBy({ suspect: true })).sort()).toEqual(
        [ids[0], ids[2], ids[4], ids[6]].sort(),
      );
      expect(await idsBy({ siteId: other.siteId })).toEqual([]);
      expect(await idsBy({ siteId: own.side.site.siteId })).toHaveLength(7);
      for (const wrong of [
        'x',
        'e30',
        Buffer.from('["2026-02-30T00:00:00.000000Z","x"]').toString('base64url'),
        Buffer.from(JSON.stringify(['2026-02-30T00:00:00.000000Z', ids[0]])).toString('base64url'),
      ]) {
        const answer = await asked(own.people.admin, 'sites.entries.list', { cursor: wrong });
        expect([wrong, answer.status, answer.data.data?.issues]).toEqual([
          wrong,
          422,
          [{ path: 'cursor', code: 'invalid_cursor' }],
        ]);
      }
      expect((await asked(own.people.admin, 'sites.entries.list', { limit: 51 })).status).not.toBe(
        200,
      );
    } finally {
      await purgeTenant(own.ws.tenantId);
    }
  }, 60_000);

  it('`samePhone` only where the reader sees another lead with the number', async () => {
    for (const byMember of [homeZero, (p: string) => homeZero(p).replace('+', '00')]) {
      const [one, two] = [someone(), someone()];
      await staffLead(a.side, { ...one, phone: byMember(one.phone) });
      const { id } = await joined({ ...two, phone: one.phone });
      expect(await get(id), byMember(one.phone)).toMatchObject({ samePhone: true });
    }
    const [one, two] = [someone(), someone()];
    const lead = await staffLead(a.side, { ...one, phone: spaced(one.phone) });
    const { id } = await joined({ ...two, phone: homeZero(one.phone) });
    expect(await get(id)).toMatchObject({ samePhone: true });
    expect(await get(id, a.people.hider)).toMatchObject({ samePhone: true });
    expect(Object.keys(await get(id, a.people.blind))).not.toContain('samePhone');
    expect(JSON.stringify(await list())).not.toContain('samePhone');
    // Its own lead is none of the others, and a deleted one is none.
    await (await leadStore(a.side)).remove(LEAD, lead.id, { expectedVersion: lead.version });
    expect(Object.keys(await get(id))).not.toContain('samePhone');
  });

  it('an entry of a type bound before says nothing of a number that is hidden at the leads', async () => {
    const one = someone();
    await staffLead(a.side, one);
    const deal = await (await leadStore(a.side)).create(DEAL, {
      id: newId(),
      values: { [NAME]: 'Roof', [STAGE]: 'lead' },
    });
    const ids = { ...a.side.ids, typeId: DEAL };
    const [id] = (await plant({ ...a.side, ids }, [
      { state: 'done', recordId: deal.id, person: { phone: one.phone } },
    ])) as [string];
    expect(await get(id)).toMatchObject({ person: { phone: one.phone }, samePhone: true });
    const { sales } = a.ws.members;
    await setUserRoles(a.ws.db, actor, sales.userId, [NUMBERLESS.id]);
    app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
    const shown = await get(id, sales);
    expect(shown).toMatchObject({ lead: { recordId: deal.id }, person: { phone: one.phone } });
    expect(Object.keys(shown)).not.toContain('samePhone');
  });
});

describe('what is not there', () => {
  it('an entry, a site and a record of another workspace, and one of nobody', async () => {
    const theirs = await send(b.side, { suspect: true });
    const lead = await staffLead(b.side, someone());
    for (const entryId of [theirs, newId()]) {
      for (const name of ['get', 'accept', 'discard'] as const) {
        expect([
          name,
          await refused(as(a.people.admin, `sites.entries.${name}`, { entryId })),
        ]).toEqual([name, MISSING]);
      }
    }
    const { admin } = a.people;
    for (const siteId of [b.side.site.siteId, newId()]) {
      expect(await refused(as(admin, 'sites.entries.list', { siteId }))).toEqual(MISSING);
    }
    expect(
      await refused(as(admin, 'sites.entries.forRecord', { typeId: LEAD, recordId: lead.id })),
    ).toEqual(MISSING);
    expect((await entriesOf(b.side)).map(({ id }) => id)).toContain(theirs);
  });

  it('everything without the feature `sites.forms`', async () => {
    const id = await send(a.side, { suspect: true });
    await setFeatures(a.ws.tenantId, { 'sites.forms': false });
    try {
      app = testApp();
      for (const name of PROCEDURES) {
        expect([
          name,
          await refused(as(a.people.admin, `sites.entries.${name}`, inputOf(name, id))),
        ]).toEqual([name, MISSING]);
      }
    } finally {
      await setFeatures(a.ws.tenantId, { 'sites.forms': true });
      app = testApp();
    }
  });
});

const decide = (name: 'accept' | 'discard', entryId: string, member = a.people.admin) =>
  as<{ queued?: boolean; ok?: boolean }>(member, `sites.entries.${name}`, { entryId });
/** What the audit and the events say of one entry. */
const said = async (entryId: string) => ({
  audit: await rowsOf<{ action: string; who: string | null; staff: string | null }>(
    a.side.t,
    `select action, actor_user_id::text as who, actor_staff_id::text as staff, detail
       from ${AUDIT_LOG_SOURCE} x where tenant_id = $1::uuid and object_id = $2::text order by id`,
    [a.ws.tenantId, entryId],
  ),
  events: await rowsOf<{ topic: string; payload: unknown }>(
    a.side.t,
    `select topic, payload from ${OUTBOX_SOURCE} o
      where tenant_id = $1::uuid and payload->>'id' = $2::text order by id`,
    [a.ws.tenantId, entryId],
  ),
});

describe('deciding', () => {
  it('a suspect one that is accepted becomes a lead; what is done is left as it is', async () => {
    const who = someone();
    const id = await send(a.side, { person: who, suspect: true });
    await work(a.side);
    expect(await get(id)).toMatchObject({ state: 'received', suspect: true, lead: null });
    expect((await decide('accept', id)).data).toEqual({ queued: true });
    expect((await decide('accept', id)).data).toEqual({ queued: false });
    await work(a.side);
    const done = await get(id);
    expect(done).toMatchObject({ state: 'done', suspect: false, person: who });
    expect((await decide('accept', id)).data).toEqual({ queued: false });
    expect(await refused(as(a.people.admin, 'sites.entries.discard', { entryId: id }))).toEqual([
      409,
      'site_entry_done',
    ]);
    expect(await get(id)).toEqual(done);

    const { audit, events } = await said(id);
    const accepted = audit.filter(({ action }) => action === 'site.entry.accepted');
    expect(accepted).toMatchObject([{ who: a.people.admin.userId, staff: null, detail: {} }]);
    expect(events.filter(({ topic }) => topic === 'site.entry.accepted')).toHaveLength(1);
    expect(JSON.stringify([audit, events])).not.toMatch(/Anna|example\.test|roof/);
  });

  it('one that waits with a code is tried again, and the code stays until it was', async () => {
    const id = await sendAs(a.side, someone());
    await alter(a.side, id, { code: 'lead_search' });
    expect((await decide('accept', id)).data).toEqual({ queued: true });
    expect(await get(id)).toMatchObject({ errorCode: 'lead_search', state: 'received' });
    await work(a.side);
    expect(await get(id)).toMatchObject({ errorCode: null, state: 'done' });
  });

  it('accepted while the offer leaves the kind of record out: queued, and it waits with its reason', async () => {
    const id = await send(a.side, { person: someone(), suspect: true });
    await onKinds(a.ws.tenantId, ['project']);
    try {
      expect(await decide('accept', id)).toMatchObject({ status: 200, data: { queued: true } });
      await work(a.side);
      expect(await get(id)).toMatchObject({
        state: 'received',
        suspect: false,
        errorCode: 'lead_refused',
        lead: null,
      });
      expect(await decide('accept', id)).toMatchObject({ status: 200, data: { queued: true } });
      await work(a.side);
      expect(await get(id)).toMatchObject({ state: 'received', errorCode: 'lead_refused' });
    } finally {
      await putOn(a.ws.tenantId, null);
    }
    expect((await decide('accept', id)).data).toEqual({ queued: true });
    await work(a.side);
    expect(await get(id)).toMatchObject({ state: 'done', errorCode: null });
  });

  it('discards what has no lead and nothing else, and says why', async () => {
    const suspect = await send(a.side, { suspect: true });
    const [waits, held, works, failed] = await plant(a.side, [
      {},
      { state: 'held', kind: 'booking' },
      { recordId: newId(), makes: true },
      { state: 'failed' },
    ]);
    await alter(a.side, waits as string, { code: 'no_binding' });
    const leads = (await leadsOf(a.side)).length;
    for (const id of [suspect, waits, failed] as string[]) {
      expect((await decide('discard', id)).data).toEqual({ ok: true });
      expect(await refused(as(a.people.admin, 'sites.entries.get', { entryId: id }))).toEqual(
        MISSING,
      );
      expect(await refused(as(a.people.admin, 'sites.entries.discard', { entryId: id }))).toEqual(
        MISSING,
      );
    }
    for (const [id, reason] of [
      [held, 'site_entry_held'],
      [works, 'site_entry_in_work'],
    ]) {
      expect(await refused(as(a.people.admin, 'sites.entries.discard', { entryId: id }))).toEqual([
        409,
        reason,
      ]);
      expect((await decide('accept', id as string)).data).toEqual({ queued: false });
    }
    await work(a.side);
    expect((await leadsOf(a.side)).length).toBe(leads);
    expect((await said(suspect)).audit.at(-1)).toMatchObject({ action: 'site.entry.discarded' });
  });

  it('a support session may do both, and the audit names the staff member', async () => {
    const support = { session: await supportSession(app, a.people.admin.userId, a.ws) } as never;
    const [one, two] = [
      await send(a.side, { suspect: true }),
      await send(a.side, { suspect: true }),
    ];
    expect((await decide('accept', one, support)).status).toBe(200);
    expect((await decide('discard', two, support)).status).toBe(200);
    for (const id of [one, two]) {
      expect((await said(id)).audit.at(-1)?.staff).toEqual(expect.any(String));
    }
  });

  it('both go on in every stage of an account that does not pay; reading ends with `shut`', async () => {
    try {
      for (const [days, reads] of [
        [15, 200],
        [31, 402],
      ] as const) {
        await setOverdue(a.ws.tenantId, days);
        app = testApp();
        const [one, two] = [
          await send(a.side, { suspect: true }),
          await send(a.side, { suspect: true }),
        ];
        const { admin } = a.people;
        expect([days, (await as(admin, 'sites.entries.list', {})).status]).toEqual([days, reads]);
        expect([days, (await as(admin, 'sites.entries.get', { entryId: one })).status]).toEqual([
          days,
          reads,
        ]);
        expect([days, (await decide('accept', one)).status]).toEqual([days, 200]);
        expect([days, (await decide('discard', two)).status]).toEqual([days, 200]);
      }
    } finally {
      await setOverdue(a.ws.tenantId, null);
      app = testApp();
    }
  });

  it('neither an API key nor a user of the portal reaches any of them', async () => {
    const id = await send(a.side, { suspect: true });
    await setFeatures(a.ws.tenantId, { 'api.keys': true });
    app = testApp();
    const { key } = await keyFor(a.ws, ROLE_IDS.admin);
    expect((await v1(app, a.ws.host, key, 'publicApi/self')).status).toBe(200);
    const email = `${unique('po')}@example.test`;
    await seedPortalUser({ tenantId: a.ws.tenantId, email, status: 'active' });
    const host = portalHostFor(a.ws.host.split('.')[0] as string);
    const { cookie } = await portalSignIn(email, host);
    const portal = portalApp();
    for (const name of PROCEDURES) {
      const input = inputOf(name, id);
      expect((await v1(app, a.ws.host, key, `sites/entries/${name}`, input)).status).toBe(404);
      const at = (
        where: string,
        to: { fetch(r: Request): Promise<Response> },
        headers: Record<string, string>,
      ) =>
        to.fetch(
          new Request(`https://${where}/api/rpc/sites/entries/${name}`, {
            method: 'POST',
            headers: { origin: `https://${where}`, 'content-type': 'application/json', ...headers },
            body: JSON.stringify({ json: input }),
          }),
        );
      const bearer = { authorization: `Bearer ${key}` };
      expect((await at(a.ws.host, app, bearer)).status).toBe(401);
      expect((await at(host, portal, { cookie })).status).toBe(404);
      expect((await at(a.ws.host, app, { cookie })).status).toBe(401);
    }
    expect(await get(id)).toMatchObject({ suspect: true });
  });
});

describe('for the assistant', () => {
  it('asks first, with who it is about, and its reads are outside text', async () => {
    const who = someone();
    const entryId = await send(a.side, { person: who, suspect: true });
    const t = await contextOf(a.people.admin.session, a.ws.host);
    for (const path of ['sites.entries.accept', 'sites.entries.discard']) {
      const action = offeredAction(path);
      expect(action?.rule.class).toBe('always');
      const card = await cardOf(t, path, { entryId });
      expect(JSON.stringify(card)).toContain(who.name);
    }
    for (const path of ['sites.entries.list', 'sites.entries.get', 'sites.entries.forRecord']) {
      const action = offeredAction(path);
      expect([path, action?.rule.class]).toEqual([path, 'read']);
      expect(action?.rule).toMatchObject({ grounds: 'overflow' });
    }
    const read = await runAction(t, 'sites.entries.get', { entryId }, 'none');
    expect(read).toMatchObject({ ok: true, grounds: 'overflow' });
  });
});
