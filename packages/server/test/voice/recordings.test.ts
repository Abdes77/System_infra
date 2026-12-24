// Kept recordings (TAS3S05, Q46.77) through the app: what `voice.transcribe` stores when the workspace
// switched keeping on, that no failure of storing costs the person the text, what
// `voice.recordingList` and `voice.recordingRemove` do for the speaker, and what a process killed
// between any two writes leaves. The provider is a stand-in; the object store is the local one behind
// a seam that can fail, hang or end there.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ObjectStoreError, objectStore } from '../../src/adapters/object-store.ts';
import {
  type SpeechAdapter,
  SpeechUnavailableError,
  setSpeechForTests,
} from '../../src/adapters/speech.ts';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { captureOutput, otherSchemas, tenantRows } from '../connectors/sinks.ts';
import { setLimits } from '../email/tenant-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { asMigrator } from '../settings-module/fixtures.ts';
import { issue, type Refusal, sendVoice, usageNotes } from './calls.ts';
import {
  auditOf,
  GONE,
  inAnHour,
  recordingsOf,
  seedRecording,
  setKeeping,
  sweep,
  WHOLE,
  whatIsLeft,
} from './recordings-support.ts';
import { seam } from './store-seam.ts';
import { base64, fixture, wav } from './support.ts';

vi.mock('../../src/adapters/object-store.ts', async (original) =>
  (await import('./store-seam.ts')).storeModule(await original()),
);

type Said = Awaited<ReturnType<SpeechAdapter['transcribe']>>;
interface Answer {
  text: string;
  lang: string;
  seconds: number;
  kept: boolean;
}
interface List {
  recordings: { id: string; seconds: number; lang: string; createdAt: string; expiresAt: string }[];
  nextCursor: string | null;
  keeping: boolean;
}

const run = newId().replaceAll('-', '').slice(-12);
const HEARD = `tas3-kept-text-${run}`;
const objects = mkdtempSync(join(tmpdir(), 'erp-voice-recordings-'));

let ws: Workspace;
let me: Member;
let says: () => Promise<Said>;
let was: QuotaUsageCache;
const { app } = usageNotes();

const SOUND = fixture('beep.webm');
const speak = <T = Answer>(sound: Uint8Array = SOUND) =>
  sendVoice<T>('transcribe', ws, me, { audio: base64(sound), contentType: 'x' }, { app: app() });
const list = <T = List>(input?: object, m = me) =>
  sendVoice<T>('recordingList', ws, m, input, { app: app() });
const remove = (id: string, m = me) =>
  sendVoice<{ ok: true } & Refusal>('recordingRemove', ws, m, { id }, { app: app() });
const listed = async () => (await list()).data.recordings.map((r) => r.id);

/** The lines the console got while `call` ran. */
async function lines<T>(call: () => Promise<T>): Promise<{ result: T; logged: string[] }> {
  const caught: string[] = [];
  captureOutput('none', caught, []);
  try {
    return { result: await call(), logged: caught };
  } finally {
    vi.restoreAllMocks();
  }
}
const stored = (fileId: string) => objectStore()?.read({ tenantId: ws.tenantId, fileId });

beforeAll(async () => {
  ws = await crmWorkspace();
  me = ws.members.sales;
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
}, 120_000);

beforeEach(async () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', objects);
  seam.reset();
  was = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
  says = async () => ({ text: HEARD, locale: 'sv-SE', seconds: 2 });
  setSpeechForTests({
    transcribe: () => says(),
    speak: () => Promise.reject(new Error('not asked here')),
  });
  await asMigrator(ws.tenantId, 'delete from tenant.voice_recordings where tenant_id = $1::uuid', [
    ws.tenantId,
  ]);
  await setLimits(ws.tenantId, {
    'voice.user_day_seconds': 80_000,
    'limits.enforce': 0,
    'storage.bytes': 0,
  });
  await setKeeping(ws.tenantId, true);
});
afterEach(() => {
  setQuotaUsage(was);
  vi.unstubAllEnvs();
});
afterAll(() => {
  setSpeechForTests(null);
});

describe('keeping', () => {
  it('off: no row and no object, and the answer says so', async () => {
    await setKeeping(ws.tenantId, false);
    const before = (await auditOf(ws.tenantId)).length;
    const { result, logged } = await lines(() => speak());
    expect(result.data).toEqual({ text: HEARD, lang: 'sv', seconds: 2, kept: false });
    expect(await recordingsOf(ws.tenantId)).toEqual([]);
    expect(seam.written).toEqual([]);
    expect(await auditOf(ws.tenantId)).toHaveLength(before);
    expect(logged).toEqual([]);
  });

  it('on: the sound as it was, for 30 days, with who, how long and which language', async () => {
    const before = (await auditOf(ws.tenantId)).length;
    expect((await speak()).data).toEqual({ text: HEARD, lang: 'sv', seconds: 2, kept: true });
    const [kept, ...more] = await recordingsOf(ws.tenantId);
    expect(more).toEqual([]);
    expect(kept).toEqual({
      id: expect.any(String),
      fileId: expect.any(String),
      userId: me.userId,
      seconds: 2,
      language: 'sv',
      '30 days': true,
      kind: 'voice_recording',
      status: 'clean',
      name: `${kept?.fileId}.webm`,
      contentType: 'audio/webm',
      size: SOUND.byteLength,
      uploadedBy: me.userId,
      sha256: null,
      deletedAt: null,
    });
    expect(Buffer.compare((await stored(kept?.fileId ?? '')) as Uint8Array, SOUND)).toBe(0);
    const id = kept?.id;
    expect((await auditOf(ws.tenantId)).slice(before)).toEqual([
      {
        action: 'voice.recording.kept',
        objectId: id,
        userId: me.userId,
        detail: { id, seconds: 2, language: 'sv', bytes: SOUND.byteLength },
      },
      { action: 'voice.recording.stored', objectId: id, userId: me.userId, detail: { id } },
    ]);
  });

  it('the row is there before the sound, and not listed until the sound is whole', async () => {
    let during: unknown;
    seam.onWrite = async (_input, real) => {
      during = [(await recordingsOf(ws.tenantId)).map((r) => r.status), await listed()];
      await real();
    };
    expect((await speak()).data.kept).toBe(true);
    expect(during).toEqual([['uploading'], []]);
    expect(await listed()).toHaveLength(1);
  });

  it('a transcription that fails keeps nothing', async () => {
    const failures: [number, () => Promise<Said>][] = [
      [503, () => Promise.reject(new SpeechUnavailableError('provider', 500))],
      [422, async () => ({ text: ' ', locale: null, seconds: 2 })],
      [422, async () => ({ text: HEARD, locale: null, seconds: 500 })],
    ];
    for (const [status, answer] of failures) {
      says = answer;
      expect((await speak<Refusal>()).status).toBe(status);
    }
    expect((await speak<Refusal>(wav(0))).status).toBe(422);
    expect(await recordingsOf(ws.tenantId)).toEqual([]);
    expect(seam.written).toEqual([]);
  });

  it('what was heard is in no table and no line of the log, nor is the sound', async () => {
    const sound = wav(2);
    const marker = `tas3-kept-sound-${run}`;
    sound.set(new TextEncoder().encode(marker), 3000);
    const { result, logged } = await lines(() => speak(sound));
    expect(result.data).toMatchObject({ text: HEARD, kept: true });
    // Live: the sound is where it belongs, and the search finds a row of this workspace.
    const [kept] = await recordingsOf(ws.tenantId);
    expect(Buffer.from((await stored(kept?.fileId ?? '')) ?? []).includes(marker)).toBe(true);
    const own = (await tenantRows(ws.tenantId)).map((t) => `${t.where} ${t.text}`).join('\n');
    expect(own).toContain('voice.recording.kept');
    expect(own).toContain(kept?.fileId);
    const hidden = [HEARD, marker].flatMap((m) => [m, Buffer.from(m).toString('hex')]);
    for (const text of hidden) {
      expect(own).not.toContain(text);
      expect(logged.join('\n')).not.toContain(text);
    }
    const elsewhere = await otherSchemas(hidden, [ws.tenantId]);
    expect(elsewhere.some((t) => t.control > 0)).toBe(true);
    expect(elsewhere.flatMap((t) => t.suspects)).toEqual([]);
  }, 120_000);
});

describe('storing that fails never costs the text', () => {
  /** The text is answered with `kept: false`, one line says why, and nothing is listed. */
  async function textOnly(code: string) {
    const { result, logged } = await lines(() => speak());
    expect(result).toEqual({
      status: 200,
      data: { text: HEARD, lang: expect.any(String), seconds: 2, kept: false },
    });
    expect(logged).toEqual([`error: ${JSON.stringify({ msg: 'voice.keep_failed', code })}`]);
    expect(await listed()).toEqual([]);
  }

  it('no object store', async () => {
    seam.configured = false;
    await textOnly('no_store');
    expect(await recordingsOf(ws.tenantId)).toEqual([]);
  });

  it('no room in storage.bytes; in observe there is always room', async () => {
    await setLimits(ws.tenantId, { 'storage.bytes': 100, 'limits.enforce': 1 });
    await textOnly('quota');
    expect(await recordingsOf(ws.tenantId)).toEqual([]);
    await setLimits(ws.tenantId, { 'limits.enforce': 0 });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    expect((await speak()).data.kept).toBe(true);
    vi.restoreAllMocks();
  });

  it('the rows are refused', async () => {
    // Longer than the column takes.
    says = async () => ({ text: HEARD, locale: 'x'.repeat(40), seconds: 2 });
    await textOnly('failed');
    expect(seam.written).toEqual([]);
  });

  it('the store fails', async () => {
    seam.onWrite = () => Promise.reject(new ObjectStoreError('store_failed', 'no'));
    await textOnly('store_failed');
    expect((await recordingsOf(ws.tenantId)).map((r) => r.status)).toEqual(['uploading']);
  });

  it('the sweep took the row meanwhile', async () => {
    seam.onWrite = async (_input, real) => {
      await real();
      await sweep(ws.tenantId, { now: inAnHour() });
    };
    await textOnly('gone');
    expect(await recordingsOf(ws.tenantId)).toEqual([]);
  });

  it('the store does not answer: the text after 4 s; a write that ends later changes nothing', async () => {
    let release = () => {};
    let ended: Promise<void> | undefined;
    seam.onWrite = (_input, real) => {
      ended = new Promise<void>((resolve) => {
        release = resolve;
      }).then(real);
      return ended;
    };
    const start = performance.now();
    await textOnly('late');
    const took = performance.now() - start;
    expect(took).toBeGreaterThan(3_900);
    expect(took).toBeLessThan(8_000);
    // The store's client was told to stop.
    expect(seam.written[0]?.signal?.aborted).toBe(true);
    release();
    await ended;
    await new Promise((resolve) => setTimeout(resolve, 300));
    const [left] = await recordingsOf(ws.tenantId);
    expect(left?.status).toBe('uploading');
    expect(await listed()).toEqual([]);
    expect((await remove(left?.id ?? '')).status).toBe(404);
    // The sound came after all; the sweep finds it.
    const recording = { id: left?.id ?? '', fileId: left?.fileId ?? '' };
    expect((await whatIsLeft(ws.tenantId, recording)).sound).toBe(true);
    await sweep(ws.tenantId, { now: inAnHour() });
    expect(await whatIsLeft(ws.tenantId, recording)).toEqual(GONE);
  }, 30_000);

  it('the last change waits past the 4 s: it is undone, and the recording never appears', async () => {
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let holder: Promise<unknown> | undefined;
    // The sound is whole; then someone else holds the file row, so the change to `clean` waits.
    seam.onWrite = async (input, real) => {
      await real();
      await new Promise<void>((locked, failed) => {
        holder = withConn('migrator', 'tenant', async (c) => {
          await c.query('begin');
          await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
          const rows = await c.query(
            'select 1 from tenant.file_objects where id = $1::uuid for update',
            [input.fileId],
          );
          expect(rows).toHaveLength(1);
          locked();
          await released;
          await c.query('rollback');
        });
        holder.catch(failed);
      });
    };
    const before = (await auditOf(ws.tenantId)).length;
    try {
      await textOnly('late');
    } finally {
      release();
      await holder;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await recordingsOf(ws.tenantId)).map((r) => r.status)).toEqual(['uploading']);
    expect(await listed()).toEqual([]);
    expect((await auditOf(ws.tenantId)).slice(before).map((r) => r.action)).toEqual([
      'voice.recording.kept',
    ]);
  }, 30_000);
});

describe("the speaker's list", () => {
  it('newest first, page by page, with nothing that leads to the sound', async () => {
    const made = [];
    for (const ageHours of [5, 1, 3, 3, 3]) {
      made.push(await seedRecording(ws.tenantId, me.userId, { ageHours }));
    }
    // Three of the same instant: the page ends between them.
    await asMigrator(
      ws.tenantId,
      `update tenant.voice_recordings set created_at = now() - interval '3 hours'
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [ws.tenantId, made.slice(2).map((r) => r.id)],
    );
    const ids = made.map((r) => r.id);
    const order = [ids[1], ...ids.slice(2).sort(), ids[0]];
    const seen: string[] = [];
    let cursor: string | null | undefined;
    const sizes: number[] = [];
    do {
      const { status, data } = await list({ limit: 2, ...(cursor ? { cursor } : {}) });
      expect(status).toBe(200);
      sizes.push(data.recordings.length);
      seen.push(...data.recordings.map((r) => r.id));
      cursor = data.nextCursor;
    } while (cursor);
    expect(sizes).toEqual([2, 2, 1]);
    expect(seen).toEqual(order);

    const all = (await list()).data;
    expect(all.recordings.map((r) => r.id)).toEqual(order);
    const [newest] = all.recordings;
    expect(newest).toEqual({
      id: ids[1],
      seconds: 1,
      lang: 'en',
      createdAt: expect.stringMatching(/^\d{4}-.*Z$/),
      expiresAt: expect.stringMatching(/^\d{4}-.*Z$/),
    });
    const days = Date.parse(newest?.expiresAt ?? '') - Date.parse(newest?.createdAt ?? '');
    expect(days).toBe(30 * 86_400_000);
    const said = JSON.stringify(all);
    for (const { fileId } of made) expect(said).not.toContain(fileId);
  });

  it('leaves out what is past its day, not whole, or without its file', async () => {
    const good = await seedRecording(ws.tenantId, me.userId, { ageHours: 29 * 24 });
    await seedRecording(ws.tenantId, me.userId, { ageHours: 30 * 24 + 1 });
    await seedRecording(ws.tenantId, me.userId, { status: 'uploading' });
    await seedRecording(ws.tenantId, me.userId, { fileRow: false });
    expect(await listed()).toEqual([good.id]);
  });

  it('refuses a cursor it did not make and a limit out of range', async () => {
    for (const cursor of ['x', '!', Buffer.from('{"v":1}').toString('base64url')]) {
      expect(await issue(list<Refusal>({ cursor }))).toEqual({
        path: 'cursor',
        code: 'invalid_cursor',
      });
    }
    for (const limit of [0, 101, 1.5]) expect((await list({ limit })).status).toBe(400);
    expect((await list({ limit: 100 })).status).toBe(200);
  });

  it('`keeping` is the setting now; switched off, what is there stays and can be removed', async () => {
    await speak();
    const before = (await list()).data;
    expect(before.keeping).toBe(true);
    await setKeeping(ws.tenantId, false);
    expect((await list()).data).toEqual({ ...before, keeping: false });
    const id = before.recordings[0]?.id ?? '';
    expect((await remove(id)).data).toEqual({ ok: true });
    expect(await listed()).toEqual([]);
  });
});

describe('removing', () => {
  it('the sound first, then the rows, and what happened in the audit', async () => {
    const r = await seedRecording(ws.tenantId, me.userId);
    const other = await seedRecording(ws.tenantId, me.userId);
    let atRemoval: unknown;
    seam.onRemove = async (_ref, real) => {
      atRemoval = await whatIsLeft(ws.tenantId, r);
      await real();
    };
    expect(await remove(r.id)).toEqual({ status: 200, data: { ok: true } });
    expect(atRemoval).toEqual(WHOLE);
    expect(await whatIsLeft(ws.tenantId, r)).toEqual(GONE);
    expect(await whatIsLeft(ws.tenantId, other)).toEqual(WHOLE);
    expect((await auditOf(ws.tenantId)).at(-1)).toEqual({
      action: 'voice.recording.removed',
      objectId: r.id,
      userId: me.userId,
      detail: { id: r.id },
    });
    expect((await remove(r.id)).data.code).toBe('NOT_FOUND');
  });

  it('twice at once: one removes, the other is NOT_FOUND', async () => {
    const r = await seedRecording(ws.tenantId, me.userId);
    const before = (await auditOf(ws.tenantId)).length;
    // Both have read the row before either goes on.
    let arrived = 0;
    let both = () => {};
    const met = new Promise<void>((resolve) => {
      both = resolve;
    });
    seam.onRemove = async (_ref, real) => {
      arrived += 1;
      if (arrived === 2) both();
      await met;
      await real();
    };
    const answers = await Promise.all([remove(r.id), remove(r.id)]);
    expect(answers.map((a) => a.status).sort()).toEqual([200, 404]);
    expect(await whatIsLeft(ws.tenantId, r)).toEqual(GONE);
    expect(await auditOf(ws.tenantId)).toHaveLength(before + 1);
  });

  it('an id of nothing, no id at all, and one still being written: NOT_FOUND, nothing changed', async () => {
    const writing = await seedRecording(ws.tenantId, me.userId, { status: 'uploading' });
    for (const id of [newId(), 'x', '', writing.fileId, writing.id]) {
      const res = await remove(id);
      expect([res.status, res.data.code], id).toEqual([404, 'NOT_FOUND']);
    }
    expect(seam.removed).toEqual([]);
    expect(await whatIsLeft(ws.tenantId, writing)).toEqual({ ...WHOLE, file: 'uploading' });
  });

  it('a store that fails: an error without a word of it, and the recording stays', async () => {
    const r = await seedRecording(ws.tenantId, me.userId);
    seam.onRemove = () => Promise.reject(new ObjectStoreError('store_failed', 'remove failed'));
    const { result } = await lines(() => remove(r.id));
    expect(result.status).toBe(500);
    expect(await whatIsLeft(ws.tenantId, r)).toEqual(WHOLE);
    seam.onRemove = null;
    expect((await remove(r.id)).status).toBe(200);
  });
});

describe('a process killed between two writes', () => {
  /** Whatever the state: what is listed can be removed, and a sweep an hour later leaves nothing. */
  async function endsClean(expected: Awaited<ReturnType<typeof whatIsLeft>>) {
    const [left] = await recordingsOf(ws.tenantId);
    if (!left) throw new Error('no row leads to the sound');
    expect(await whatIsLeft(ws.tenantId, left)).toEqual(expected);
    expect(await listed()).toEqual([]);
    // Too early: the storing could still be under way.
    await sweep(ws.tenantId);
    expect(await whatIsLeft(ws.tenantId, left)).toEqual(expected);
    seam.reset();
    await sweep(ws.tenantId, { now: inAnHour() });
    expect(await whatIsLeft(ws.tenantId, left)).toEqual(GONE);
  }

  it('after the rows: no sound, and the sweep takes the rows', async () => {
    seam.onWrite = () => Promise.reject(new Error('killed'));
    await lines(() => speak());
    await endsClean({ row: true, file: 'uploading', sound: false });
  });

  it('after the sound: the row leads the sweep to it', async () => {
    seam.onWrite = async (_input, real) => {
      await real();
      throw new Error('killed');
    };
    await lines(() => speak());
    await endsClean({ row: true, file: 'uploading', sound: true });
  });

  it('between the two steps of a removal: the next call ends it, or the sweep on its day', async () => {
    const [byCall, bySweep] = [
      await seedRecording(ws.tenantId, me.userId, { ageHours: 24 }),
      await seedRecording(ws.tenantId, me.userId, { ageHours: 25 }),
    ];
    seam.onRemove = async (_ref, real) => {
      await real();
      throw new Error('killed');
    };
    for (const r of [byCall, bySweep]) {
      const { result } = await lines(() => remove(r.id));
      expect(result.status).toBe(500);
      expect(await whatIsLeft(ws.tenantId, r)).toEqual({ ...WHOLE, sound: false });
    }
    seam.reset();
    // Listed still, and so removable.
    expect(await listed()).toEqual([byCall.id, bySweep.id]);
    expect((await remove(byCall.id)).status).toBe(200);
    expect(await whatIsLeft(ws.tenantId, byCall)).toEqual(GONE);
    await sweep(ws.tenantId, { now: new Date(Date.now() + 30 * 86_400_000) });
    expect(await whatIsLeft(ws.tenantId, bySweep)).toEqual(GONE);
  });
});
