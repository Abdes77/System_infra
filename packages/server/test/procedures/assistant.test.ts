// `assistant.settingsGet` and `assistant.settingsSet` (TAS8S09r, docs/design/part-46.md section 3):
// a user's own switch of the assistant. Only the caller's own row is read or written; one audit row
// and one event per change, none when nothing changes; two sets at once keep both members; a
// support session and a preview are refused, as is a workspace that may only read.
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSupportSession } from '../../src/auth/index.ts';
import { PREVIEW_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { redeemedSupportHandoff, rowsOf } from '../notifications/support.ts';
import { unique } from '../request-path/support.ts';
import { answer } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

interface Settings {
  askBeforeSaving: boolean;
  speakAnswers: boolean;
}
interface Person {
  tenantId: string;
  host: string;
  userId: string;
  session: TestSession;
}

const DEFAULTS: Settings = { askBeforeSaving: true, speakAnswers: false };
const app = testApp();

const ASSISTANT = ['assistant.core', 'assistant.autosave'];
/** Gives a workspace these features beside those of its plan. */
async function setFeatures(tenantId: string, keys: string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      'insert into platform.features (key) select unnest($1::text[]) on conflict do nothing',
      [keys],
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1::uuid, $2::jsonb)
       on conflict (tenant_id) do update set features = excluded.features`,
      [tenantId, JSON.stringify(Object.fromEntries(keys.map((key) => [key, true])))],
    );
  });
}

/** A workspace with one signed-in person per address and the features given. */
async function workspace(emails: string[], features = ASSISTANT): Promise<Person[]> {
  const subdomain = unique('asst').toLowerCase();
  const seeded = await seedTenant({ subdomain, plan: 'standard', users: emails });
  await setFeatures(seeded.tenantId, features);
  const people: Person[] = [];
  for (const email of emails) {
    people.push({
      tenantId: seeded.tenantId,
      host: seeded.host,
      userId: seeded.users[email] as string,
      session: await signInAs(email, seeded.host),
    });
  }
  return people;
}
const address = () => `${unique('asst').toLowerCase()}@example.test`;

const get = (p: Person) =>
  answer<Settings>(app.as(p.session, p.host).call('assistant.settingsGet'));
const set = (p: Person, input: unknown) =>
  answer<Settings>(app.as(p.session, p.host).call('assistant.settingsSet', input));

/** The stored row, the audit rows and the events of a person. */
async function storedOf(p: Person) {
  const rows = await rowsOf(
    p.tenantId,
    `select ask_before_saving, speak_answers from tenant.assistant_settings where user_id = $1::uuid`,
    [p.userId],
  );
  const audits = await rowsOf<{ detail: unknown; actor: string; staff: string | null }>(
    p.tenantId,
    `select detail, actor_user_id::text as actor, actor_staff_id::text as staff
       from tenant.audit_log
      where action = 'assistant.settings' and object_kind = 'assistant_settings' and object_id = $1
      order by at, id`,
    [p.userId],
  );
  return { rows, audits };
}
const eventsOf = async (tenantId: string) =>
  (
    await rowsOf<{ payload: unknown }>(
      tenantId,
      `select payload from tenant.outbox where topic = 'assistant.settings' order by created_at, id`,
    )
  ).map((e) => e.payload);
const NOTHING = { rows: [], audits: [] };

/** The people of one workspace, one per case that writes, so no case sees another's row. */
let ann: Person;
let bob: Person;
let cas: Person;
let dee: Person;
let eve: Person;
/** Ann again, in a second workspace. */
let annElsewhere: Person;

beforeAll(async () => {
  const annMail = address();
  [ann, bob, cas, dee, eve] = (await workspace([
    annMail,
    ...Array.from({ length: 4 }, address),
  ])) as [Person, Person, Person, Person, Person];
  [annElsewhere] = (await workspace([annMail])) as [Person];
}, 120_000);

describe('assistant settings', () => {
  it('answers the defaults without a row and writes none', async () => {
    expect(await get(bob)).toEqual({ status: 200, data: DEFAULTS });
    expect(await storedOf(bob)).toEqual(NOTHING);
  });

  it('changes the member given, keeps the other, and touches only the caller’s own row', async () => {
    expect(await set(ann, { askBeforeSaving: false })).toEqual({
      status: 200,
      data: { askBeforeSaving: false, speakAnswers: false },
    });
    expect(await set(ann, { speakAnswers: true })).toEqual({
      status: 200,
      data: { askBeforeSaving: false, speakAnswers: true },
    });
    expect(await get(ann)).toEqual({
      status: 200,
      data: { askBeforeSaving: false, speakAnswers: true },
    });
    const by = { actor: ann.userId, staff: null };
    expect(await storedOf(ann)).toEqual({
      rows: [{ ask_before_saving: false, speak_answers: true }],
      audits: [
        { detail: { askBeforeSaving: false }, ...by },
        { detail: { speakAnswers: true }, ...by },
      ],
    });
    expect(await eventsOf(ann.tenantId)).toEqual([
      { askBeforeSaving: false },
      { speakAnswers: true },
    ]);
    // A colleague, and the same person in another workspace.
    expect(annElsewhere.userId).toBe(ann.userId);
    for (const other of [bob, annElsewhere]) {
      expect(await get(other)).toEqual({ status: 200, data: DEFAULTS });
      expect(await storedOf(other)).toEqual(NOTHING);
    }
  });

  it('writes nothing for the values that hold already, stored or default', async () => {
    const events = await eventsOf(cas.tenantId);
    expect(await set(cas, DEFAULTS)).toEqual({ status: 200, data: DEFAULTS });
    expect(await storedOf(cas)).toEqual(NOTHING);
    expect(await eventsOf(cas.tenantId)).toEqual(events);

    // Of two members only the one that changes is named; the same call again writes nothing.
    const both = { askBeforeSaving: true, speakAnswers: true };
    for (let i = 0; i < 2; i++) expect(await set(cas, both)).toEqual({ status: 200, data: both });
    const { audits } = await storedOf(cas);
    expect(audits.map((a) => a.detail)).toEqual([{ speakAnswers: true }]);
    expect(await eventsOf(cas.tenantId)).toEqual([...events, { speakAnswers: true }]);
  });

  it('keeps both members of two sets at once, also when they make the row', async () => {
    const want = [
      { askBeforeSaving: false, speakAnswers: true },
      { askBeforeSaving: true, speakAnswers: false },
      { askBeforeSaving: false, speakAnswers: true },
    ];
    for (const { askBeforeSaving, speakAnswers } of want) {
      const answers = await Promise.all([
        set(dee, { askBeforeSaving }),
        set(dee, { speakAnswers }),
      ]);
      expect(answers.map((a) => a.status)).toEqual([200, 200]);
      expect((await get(dee)).data).toEqual({ askBeforeSaving, speakAnswers });
    }
    const { rows, audits } = await storedOf(dee);
    expect(rows).toHaveLength(1);
    expect(audits).toHaveLength(2 * want.length);
    // The same value twice at once is one change.
    await Promise.all([set(dee, { speakAnswers: false }), set(dee, { speakAnswers: false })]);
    expect((await storedOf(dee)).audits).toHaveLength(2 * want.length + 1);
  });

  it('refuses an empty input, an unknown member and a value that is no boolean', async () => {
    for (const input of [
      undefined,
      {},
      { userId: ann.userId },
      { speakAnswers: true, userId: ann.userId },
      { speakAnswers: true, tenantId: annElsewhere.tenantId },
      { speakAnswers: 'true' },
      { askBeforeSaving: null },
    ]) {
      expect((await set(eve, input)).status, JSON.stringify(input)).toBe(400);
    }
    expect(await storedOf(eve)).toEqual(NOTHING);
  });

  it('refuses a support session, which may only read', async () => {
    const handoff = await redeemedSupportHandoff(eve.userId, eve.tenantId);
    const support = await createSupportSession(
      eve.userId,
      eve.tenantId,
      handoff.id,
      handoff.staffId,
    );
    const client = app.as({ cookie: support.setCookie.split(';')[0] as string }, eve.host);
    const res = await client.call('assistant.settingsSet', { askBeforeSaving: false });
    expect(res).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    expect(await client.call('assistant.settingsGet')).toEqual({ status: 200, data: DEFAULTS });
    expect(await storedOf(eve)).toEqual(NOTHING);
  });

  it('refuses a preview, read-only or live', async () => {
    for (const value of Object.values(PREVIEW_VALUES)) {
      const res = await app.fetch(
        new Request(`https://${eve.host}/api/rpc/assistant/settingsSet`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: `https://${eve.host}`,
            cookie: eve.session.cookie,
            [PREVIEW_HEADER]: value,
          },
          body: JSON.stringify({ json: { askBeforeSaving: false } }),
        }),
      );
      expect(res.status, value).toBe(403);
      expect(JSON.stringify(await res.json()), value).toContain('FORBIDDEN');
    }
    expect(await storedOf(eve)).toEqual(NOTHING);
  });

  it('needs a session', async () => {
    const nobody = app.as(null, eve.host);
    expect((await nobody.call('assistant.settingsGet')).status).toBe(401);
    expect((await nobody.call('assistant.settingsSet', { speakAnswers: true })).status).toBe(401);
  });

  it('is NOT_FOUND without the feature assistant.core', async () => {
    const [off] = (await workspace([address()], [])) as [Person];
    expect(await get(off)).toMatchObject({ status: 404, data: { code: 'NOT_FOUND' } });
    expect(await set(off, { speakAnswers: true })).toMatchObject({
      status: 404,
      data: { code: 'NOT_FOUND' },
    });
    expect(await storedOf(off)).toEqual(NOTHING);
  });

  // Every save is asked there, so a stored "do not ask" would wait unseen for the day it counts.
  it('F-72: without the feature assistant.autosave the assistant asks, and nobody can say otherwise', async () => {
    const [fay] = (await workspace([address()], ['assistant.core'])) as [Person];
    for (const input of [
      { askBeforeSaving: false },
      { askBeforeSaving: false, speakAnswers: true },
    ]) {
      expect(await set(fay, input)).toMatchObject({ status: 403, data: { code: 'FORBIDDEN' } });
    }
    expect(await storedOf(fay)).toEqual(NOTHING);
    const speaks = { askBeforeSaving: true, speakAnswers: true };
    expect(await set(fay, { speakAnswers: true })).toEqual({ status: 200, data: speaks });
    // What was chosen while it counted is not told as if it still did.
    const [gus] = (await workspace([address()])) as [Person];
    expect((await set(gus, { askBeforeSaving: false })).data).toEqual({
      askBeforeSaving: false,
      speakAnswers: false,
    });
    await setFeatures(gus.tenantId, ['assistant.core']);
    // The features of a workspace are kept for a moment by each app.
    const later = testApp().as(gus.session, gus.host);
    const speak = () =>
      answer<Settings>(later.call('assistant.settingsSet', { speakAnswers: true }));
    expect(await later.call('assistant.settingsGet')).toEqual({ status: 200, data: DEFAULTS });
    expect(await speak()).toEqual({ status: 200, data: speaks });
    expect(await speak()).toEqual({ status: 200, data: speaks });
  });

  it('refuses the set in a workspace that may only read, and still answers the get', async () => {
    const [late] = (await workspace([address()])) as [Person];
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, now() - interval '15 days', now())
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [late.tenantId],
      ),
    );
    expect(await set(late, { speakAnswers: true })).toMatchObject({
      status: 402,
      data: { code: 'TENANT_READ_ONLY' },
    });
    expect(await get(late)).toEqual({ status: 200, data: DEFAULTS });
    expect(await storedOf(late)).toEqual(NOTHING);
  });
});
