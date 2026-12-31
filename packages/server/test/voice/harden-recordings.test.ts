// Other people's sound (TAS3S08), beside `recordings-isolation.test.ts`: cursors made by hand, the doors
// of the public API and of the portal, a preview as another role, a member removed and a switch turned
// off while a call runs, what the workspace's administrators see in the audit log, and who may switch the
// keeping: only the workspace itself, never staff signed in as a member (F-TAS3-1). The sweep that is
// told of another tenant is in `recordings-sweep.test.ts`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { portalHostFor } from '../../src/portal/index.ts';
import { portalApp, portalSignIn, seedPortalUser } from '../../src/testing.ts';
import { ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS } from '../../src/voice/settings.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { storedRow } from '../settings-module/rows.ts';
import { issue, type Refusal, type Sender, sendVoice, supportSender, usageNotes } from './calls.ts';
import {
  auditOf,
  type Recording,
  recordingsOf,
  seedRecording,
  setKeeping,
  WHOLE,
  whatIsLeft,
} from './recordings-support.ts';
import { base64, wav } from './support.ts';

interface List {
  recordings: { id: string }[];
  nextCursor: string | null;
}
interface Heard {
  text: string;
  kept: boolean;
}

let a: Workspace;
let b: Workspace;
/** Two of A's member `sales`, one of a colleague, one of B's `sales`. */
let mine: Recording[];
let colleagues: Recording;
let ofB: Recording;
/** What happens in the workspace while the provider listens. */
let meanwhile: () => Promise<void>;
const { app } = usageNotes();

const list = <T = List>(w: Workspace, m: Sender, input?: object, headers: object = {}) =>
  sendVoice<T>('recordingList', w, m, input, { app: app(), headers });
const remove = (w: Workspace, m: Sender, id: unknown, headers: object = {}) =>
  sendVoice<Refusal>('recordingRemove', w, m, { id }, { app: app(), headers });
const speak = (m: Sender) =>
  sendVoice<Heard>('transcribe', a, m, { audio: base64(wav(2)), contentType: '' }, { app: app() });
const ids = (r: { data: List }) => r.data.recordings.map((x) => x.id);

beforeAll(async () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-voice-harden-')));
  [a, b] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  for (const w of [a, b]) {
    await overrideFeatures(w.tenantId, {
      'assistant.voice': true,
      'settings.module': true,
      'audit.log': true,
      'builder.role_preview': true,
      'api.keys': true,
    });
  }
  const { sales, admin } = a.members;
  mine = [
    await seedRecording(a.tenantId, sales.userId, { ageHours: 5 }),
    await seedRecording(a.tenantId, sales.userId, { ageHours: 1 }),
  ];
  colleagues = await seedRecording(a.tenantId, admin.userId, { ageHours: 3 });
  ofB = await seedRecording(b.tenantId, b.members.sales.userId, { ageHours: 3 });
  vi.stubEnv('AZURE_SPEECH_KEY', 'no-key');
  vi.stubEnv('AZURE_SPEECH_REGION', 'swedencentral');
  vi.stubGlobal('fetch', async () => {
    await meanwhile();
    const said = { text: 'Hello.', locale: 'en-US' };
    return Response.json({ durationMilliseconds: 2000, combinedPhrases: [said], phrases: [said] });
  });
}, 180_000);
beforeEach(async () => {
  meanwhile = async () => {};
  await setKeeping(a.tenantId, true);
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Nobody's recording went away. */
async function allThere() {
  for (const r of [...mine, colleagues]) expect(await whatIsLeft(a.tenantId, r)).toEqual(WHOLE);
  expect(await whatIsLeft(b.tenantId, ofB)).toEqual(WHOLE);
}

describe('a cursor made by hand', () => {
  const cursor = (at: string, id: string, more: object = {}) =>
    Buffer.from(JSON.stringify({ v: 1, at, id, ...more })).toString('base64url');
  const FUTURE = '2099-01-01T00:00:00.000000Z';

  it('gives one’s own from another place, whoever’s recording it names', async () => {
    const own = mine.map((r) => r.id).reverse();
    const others = [ofB.id, colleagues.id, colleagues.fileId, newId()];
    const lists = await Promise.all(
      others.map((id) => list(a, a.members.sales, { cursor: cursor(FUTURE, id) })),
    );
    expect(lists.map(ids)).toEqual(others.map(() => own));
    const more = cursor(FUTURE, newId(), { userId: a.members.admin.userId, tenantId: b.tenantId });
    expect(ids(await list(a, a.members.sales, { cursor: more }))).toEqual(own);
    // A cursor of B's list, and one's own changed by a letter.
    const theirs = await list(b, b.members.sales, { cursor: cursor(FUTURE, ofB.id) });
    expect(ids(theirs)).toEqual([ofB.id]);
    const first = await list(a, a.members.sales, { limit: 1 });
    expect(ids(await list(b, b.members.sales, { cursor: first.data.nextCursor }))).not.toContain(
      mine[0]?.id,
    );
  });

  it('that says nonsense is refused, never an error of ours', async () => {
    const first = (await list(a, a.members.sales, { limit: 1 })).data.nextCursor as string;
    const bad = [
      '',
      '%',
      'e30',
      first.slice(0, -6),
      `${first}AAAA`,
      cursor("2026-01-01T00:00:00.000000Z' or true --", ofB.id),
      cursor(FUTURE, `${ofB.id}' or true --`),
      cursor('2026-02-30T00:00:00.000000Z', ofB.id),
      cursor('0000-01-01T00:00:00.000000Z', ofB.id),
      cursor(FUTURE, ofB.id, { v: 2 }),
    ];
    const issues = await Promise.all(
      bad.map((c) => issue(list<Refusal>(a, a.members.sales, { cursor: c }))),
    );
    expect(issues).toEqual(bad.map(() => ({ path: 'cursor', code: 'invalid_cursor' })));
    // The ends of time are times.
    for (const at of ['0001-01-01T00:00:00.000000Z', '9999-12-31T23:59:59.999999Z']) {
      expect((await list(a, a.members.sales, { cursor: cursor(at, ofB.id) })).status, at).toBe(200);
    }
  });
});

describe('other doors', () => {
  it('ids that are none, in every shape', async () => {
    const statuses = (wrong: unknown[]) =>
      Promise.all(wrong.map(async (id) => (await remove(a, a.members.sales, id)).status));
    const unknown = [colleagues.fileId, ofB.fileId, `${ofB.id} `, '%', "' or true --", '__proto__'];
    expect(await statuses(unknown)).toEqual(unknown.map(() => 404));
    const none = [[colleagues.id], { eq: colleagues.id }, null, 'x'.repeat(101)];
    expect(await statuses(none)).toEqual(none.map(() => 400));
    await allThere();
  });

  it('a preview as another role is refused, for who may build and for the speaker', async () => {
    const headers = { 'x-config-preview': '1', 'x-config-preview-roles': ROLE_IDS.sales };
    for (const m of [a.members.admin, a.members.sales]) {
      expect((await list(a, m, undefined, headers)).status).toBe(403);
      expect((await remove(a, m, mine[0]?.id, headers)).status).toBe(403);
      // The roles alone are no preview and change nothing about whose list it is.
      const { 'x-config-preview-roles': roles } = headers;
      const seen = await list(a, m, undefined, { 'x-config-preview-roles': roles });
      if (seen.status === 200) expect(ids(seen)).not.toContain(ofB.id);
      else expect(seen.status).toBe(403);
    }
    await allThere();
  });

  it('the public API has no path for it, with a key or a session', async () => {
    const one = app();
    // A key that acts as the speaker's own role, and works.
    const { key } = await keyFor(a, ROLE_IDS.sales);
    expect((await v1(one, a.host, key, 'publicApi/self')).status).toBe(200);
    for (const path of ['voice.recordingList', 'voice/recordingList', 'voice/recordingRemove']) {
      const withKey = await v1(one, a.host, key, path, { id: mine[0]?.id });
      expect(withKey.status, path).toBe(404);
      expect(JSON.stringify(withKey.body)).not.toContain(mine[0]?.id);
      // What is no key is refused before the path is looked at, a session of the app included.
      for (const auth of [
        { authorization: 'Bearer erp_live_0123456789' },
        { cookie: a.members.sales.session.cookie },
      ]) {
        const res = await one.fetch(
          new Request(`https://${a.host}/api/v1/${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json', origin: `https://${a.host}`, ...auth },
            body: JSON.stringify({ id: mine[0]?.id }),
          }),
        );
        expect(res.status, path).toBe(401);
        expect(await res.text()).not.toContain(mine[0]?.id);
      }
      // A key is no session of the app's own door either.
      const rpc = await list(a, null, undefined, { authorization: 'Bearer erp_live_0123456789' });
      expect(rpc.status).toBe(401);
    }
    await allThere();
  });

  it('a visitor of the portal finds no such procedure, and their session is none here', async () => {
    const email = `visitor.${newId()}@example.test`;
    await seedPortalUser({ tenantId: a.tenantId, email });
    const portalHost = portalHostFor(a.host.split('.')[0] as string);
    const session = await portalSignIn(email, portalHost);
    const portal = portalApp().as(session, portalHost);
    for (const name of ['recordingList', 'recordingRemove', 'transcribe', 'speak']) {
      expect((await portal.call(`voice.${name}`, { id: mine[0]?.id })).status, name).toBe(404);
    }
    expect((await list(a, { session: { ...a.members.sales.session, ...session } })).status).toBe(
      401,
    );
    await allThere();
  });
});

describe('while a call runs', () => {
  it('a member removed from the workspace: nothing of theirs is kept', async () => {
    const { mover } = a;
    let removed: number | undefined;
    meanwhile = async () => {
      const client = app().as(a.members.admin.session, a.host);
      removed = (await client.call('members.remove', { userId: mover.userId })).status;
    };
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const res = await speak(mover);
      expect(removed).toBe(200);
      // The text is the person's own words; the sound is not stored.
      expect(res).toMatchObject({ status: 200, data: { kept: false } });
      expect(errors.mock.calls).toEqual([
        [JSON.stringify({ msg: 'voice.keep_failed', code: 'no_member' })],
      ]);
    } finally {
      errors.mockRestore();
    }
    expect((await recordingsOf(a.tenantId)).map((r) => r.userId)).not.toContain(mover.userId);
    meanwhile = async () => {};
    // The next call and the list are closed to them.
    expect([401, 403]).toContain((await speak(mover)).status);
    expect([401, 403]).toContain((await list(a, mover)).status);
  });

  it('the switch turned off: nothing is kept', async () => {
    meanwhile = () => setKeeping(a.tenantId, false).then(() => {});
    const before = (await recordingsOf(a.tenantId)).length;
    expect((await speak(a.members.sales)).data).toMatchObject({ kept: false });
    expect(await recordingsOf(a.tenantId)).toHaveLength(before);
    expect((await list(a, a.members.sales)).data).toMatchObject({ keeping: false });
  });
});

describe('what the workspace’s administrators see', () => {
  it('who was recorded, when, kept and removed; no length, size or language, never the sound', async () => {
    const { sales, admin } = a.members;
    const before = (await auditOf(a.tenantId)).length;
    expect((await speak(sales)).data.kept).toBe(true);
    const [id] = ids(await list(a, sales, { limit: 1 }));
    expect((await remove(a, sales, id)).status).toBe(200);
    const actions = ['voice.recording.kept', 'voice.recording.stored', 'voice.recording.removed'];
    expect((await auditOf(a.tenantId)).slice(before)).toEqual(
      actions.map((action) => ({ action, objectId: id, userId: sales.userId, detail: { id } })),
    );
    // Main's list and export show the same rows, to administrators only.
    const one = app();
    const page = await one
      .as(admin.session, a.host)
      .call('audit.list', { objectKind: 'voice_recording', limit: 3 });
    expect(page.status, JSON.stringify(page.data)).toBe(200);
    const { items } = page.data as { items: Record<string, unknown>[] };
    expect(items.map((i) => [i.action, i.actorUserId, i.detail])).toEqual(
      [...actions].reverse().map((action) => [action, sales.userId, { id }]),
    );
    expect(JSON.stringify(items)).not.toMatch(/seconds|language|bytes|audio\//);
    expect((await one.as(sales.session, a.host).call('audit.list', {})).status).toBe(403);
    await allThere();
  });
});

describe('who switches the keeping', () => {
  const KEY = { module: ASSISTANT_MODULE, key: VOICE_KEEP_RECORDINGS };
  const change = async (w: Workspace, m: Sender, name: 'set' | 'reset', input: object) => {
    const res = await app()
      .as(m?.session ?? null, w.host)
      .call(`settings.module.${name}`, { ...KEY, ...input });
    return [res.status, (res.data as Refusal).code ?? 'ok'];
  };
  const row = async (w: Workspace) => {
    const found = await storedRow(w.tenantId, KEY.module, KEY.key);
    return found && [found.value, found.version];
  };

  it('staff signed in as an administrator: FORBIDDEN for set and reset, and nothing changes (F-TAS3-1)', async () => {
    const support = await supportSender(b.members.admin, b.tenantId);
    expect(await change(b, support, 'set', { value: true, expectedVersion: null })).toEqual([
      403,
      'FORBIDDEN',
    ]);
    expect(await row(b)).toBeUndefined();
    // The administrator's own decision, which staff can neither undo nor reset.
    expect(await change(b, b.members.admin, 'set', { value: true, expectedVersion: null })).toEqual(
      [200, 'ok'],
    );
    for (const [name, input] of [
      ['set', { value: false, expectedVersion: 1 }],
      ['reset', { expectedVersion: 1 }],
    ] as const) {
      expect(await change(b, support, name, input), name).toEqual([403, 'FORBIDDEN']);
    }
    expect(await row(b)).toEqual([true, 1]);
    expect(await change(b, b.members.admin, 'reset', { expectedVersion: 1 })).toEqual([200, 'ok']);
    // Only this key: another one is refused for what it is.
    const other = await app()
      .as(support.session, b.host)
      .call('settings.module.set', {
        ...KEY,
        key: 'voice.other',
        value: true,
        expectedVersion: null,
      });
    expect((other.data as Refusal).code).toBe('NOT_FOUND');
    // Staff may still look: the page and the settings stay readable.
    const view = await app().as(support.session, b.host).call('settings.module.get', {
      module: ASSISTANT_MODULE,
    });
    expect(view.status).toBe(200);
  });

  it('a member without `customize`, the administrator of another workspace, an old version', async () => {
    const [now] = [await row(a)];
    const version = now?.[1] as number;
    for (const m of [a.members.sales, a.members.viewer]) {
      expect(await change(a, m, 'set', { value: false, expectedVersion: version })).toEqual([
        403,
        'FORBIDDEN',
      ]);
    }
    expect(
      (await change(a, b.members.admin, 'set', { value: false, expectedVersion: version }))[0],
    ).toBe(401);
    for (const old of [null, version - 1, version + 1]) {
      expect(
        await change(a, a.members.admin, 'set', { value: false, expectedVersion: old }),
      ).toEqual([409, 'CONFLICT']);
    }
    // A tenant named in the input is no tenant of the call.
    await change(b, b.members.admin, 'set', {
      value: false,
      expectedVersion: version,
      tenantId: a.tenantId,
    });
    expect(await row(a)).toEqual(now);
  });
});
