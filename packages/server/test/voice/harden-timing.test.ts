// Timing (TAS3S08): while the provider works, a call holds no place of the workspace's database work
// (`tenantWorkInUse`) and so no transaction, twenty people at once included; a request that is given up
// ends the provider's call, and the counters are right, and it keeps no recording, also when it is
// given up after the provider answered. That storing a sound holds none either is in
// `recordings-late.test.ts`, whose store can hang.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tenantWorkInUse } from '@erp/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedTenant, signInAs, type TestSession } from '../../src/testing.ts';
import { unique } from '../auth/support.ts';
import { setLimits } from '../email/tenant-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import type { Workspace } from '../procedures/support.ts';
import { forgetSeconds, type Refusal, sendVoice, storedSeconds, usageNotes } from './calls.ts';
import { recordingsOf, setKeeping } from './recordings-support.ts';
import { seam, throughSeam } from './store-seam.ts';
import { base64, wav } from './support.ts';

const PEOPLE = 20;
const LISTEN = { audio: base64(wav(3)), contentType: 'audio/wav' };
const SPEAK = { text: 'Hello there, it is late.' };

let ws: Pick<Workspace, 'tenantId' | 'host'>;
let people: { userId: string; session: TestSession }[];
/** What the provider was asked, with the signal it got. */
const asked: { url: string; signal: AbortSignal }[] = [];
let provider: (listening: boolean, signal: AbortSignal) => Promise<Response>;
const { app, voiceUsed, clear } = usageNotes();

const right = (listening: boolean) =>
  listening
    ? Response.json({
        durationMilliseconds: 2500,
        combinedPhrases: [{ text: 'Hello.' }],
        phrases: [{ text: 'Hello.', locale: 'en-US' }],
      })
    : new Response(new Uint8Array([0xff, 0xf3, 0x64, 0xc4]));

beforeAll(async () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-voice-timing-')));
  const users = Array.from({ length: PEOPLE }, () => `${unique('speaker')}@example.test`);
  const tenant = await seedTenant({ subdomain: unique('voice'), plan: 'standard', users });
  ws = { tenantId: tenant.tenantId, host: tenant.host };
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
  await setLimits(ws.tenantId, { 'limits.enforce': 0 });
  people = await Promise.all(
    users.map(async (email) => ({
      userId: tenant.users[email] as string,
      session: await signInAs(email, tenant.host),
    })),
  );
  vi.stubEnv('AZURE_SPEECH_KEY', 'no-key');
  vi.stubEnv('AZURE_SPEECH_REGION', 'swedencentral');
  vi.stubGlobal('fetch', async (url: unknown, init: RequestInit) => {
    const signal = init.signal as AbortSignal;
    asked.push({ url: String(url), signal });
    return provider(String(url).includes('speechtotext'), signal);
  });
  vi.spyOn(console, 'log').mockImplementation(() => {});
}, 120_000);
beforeEach(async () => {
  asked.length = 0;
  clear();
  provider = async (listening) => right(listening);
  await forgetSeconds(ws.tenantId);
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** A gate the work waits at, and a promise that `n` are waiting. */
function gate(n: number) {
  let open = () => {};
  let arrive = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  const full = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  let waiting = 0;
  return {
    full,
    open,
    pass: async () => {
      waiting += 1;
      if (waiting === n) arrive();
      await opened;
    },
  };
}

describe('while the provider works', () => {
  it(`${PEOPLE} people at once hold no place in the database`, async () => {
    const at = gate(PEOPLE);
    provider = async (listening) => {
      await at.pass();
      return right(listening);
    };
    const one = app();
    const sent = people.map((m, i) =>
      sendVoice<Refusal>(
        i % 2 ? 'speak' : 'transcribe',
        ws as Workspace,
        m,
        i % 2 ? SPEAK : LISTEN,
        {
          app: one,
        },
      ),
    );
    await at.full;
    expect(tenantWorkInUse(ws.tenantId)).toBe(0);
    // Everybody else's work goes on.
    const client = one.as(people[0]?.session ?? null, ws.host);
    const others = await Promise.all(Array.from({ length: 4 }, () => client.call('me.get')));
    expect(others.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    expect(tenantWorkInUse(ws.tenantId)).toBe(0);
    at.open();
    expect((await Promise.all(sent)).map((r) => r.status)).toEqual(Array(PEOPLE).fill(200));
    expect(tenantWorkInUse(ws.tenantId)).toBe(0);
  }, 30_000);
});

describe('a request that is given up', () => {
  it.each(['transcribe', 'speak'] as const)('%s: ends the provider’s call', async (name) => {
    const m = people[1] as (typeof people)[number];
    const cancel = new AbortController();
    provider = (_listening, signal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('given up')));
        cancel.abort();
      });
    const res = await sendVoice<Refusal>(
      name,
      ws as Workspace,
      m,
      name === 'speak' ? SPEAK : LISTEN,
      { app: app(), signal: cancel.signal },
    );
    expect(res.data.data).toEqual({ reason: 'provider' });
    // One call, ended; no second try.
    expect(asked).toHaveLength(1);
    expect(asked[0]?.signal.aborted).toBe(true);
    // The seconds of the day stay, as claimed; the workspace is told of a call, not of seconds.
    expect(await storedSeconds(m, ws.tenantId)).toBe(name === 'speak' ? 2 : 3);
    expect(voiceUsed()).toEqual({ voice_requests: 1 });
    expect(tenantWorkInUse(ws.tenantId)).toBe(0);
  });

  it('keeps no recording, also when it is given up while the provider answers', async () => {
    await setKeeping(ws.tenantId, true);
    try {
      const before = (await recordingsOf(ws.tenantId)).length;
      const cancel = new AbortController();
      provider = async (listening) => {
        cancel.abort();
        return right(listening);
      };
      const res = await sendVoice<Refusal>(
        'transcribe',
        ws as Workspace,
        people[2] ?? null,
        LISTEN,
        {
          app: app(),
          signal: cancel.signal,
        },
      );
      expect(res.status).toBe(503);
      expect(await recordingsOf(ws.tenantId)).toHaveLength(before);
    } finally {
      await setKeeping(ws.tenantId, false);
    }
  });

  it('given up after the provider answered, while the sound is stored: never whole, never listed', async () => {
    const m = people[3] as (typeof people)[number];
    await setKeeping(ws.tenantId, true);
    seam.reset();
    throughSeam();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      // Live: the same call, not given up, is kept and listed.
      const one = app();
      const kept = await sendVoice<{ kept: boolean }>('transcribe', ws as Workspace, m, LISTEN, {
        app: one,
      });
      expect(kept).toMatchObject({ status: 200, data: { kept: true } });
      const own = async () =>
        (await recordingsOf(ws.tenantId)).filter((r) => r.userId === m.userId).map((r) => r.status);
      expect(await own()).toEqual(['clean']);
      expect(errors.mock.calls).toEqual([]);

      const cancel = new AbortController();
      seam.onWrite = async (_input, real) => {
        cancel.abort();
        await real();
      };
      const res = await sendVoice<{ kept?: boolean }>('transcribe', ws as Workspace, m, LISTEN, {
        app: one,
        signal: cancel.signal,
      });
      // Nobody is told `kept`, and one line says why.
      expect(res.data?.kept).not.toBe(true);
      expect(errors.mock.calls).toEqual([
        [JSON.stringify({ msg: 'voice.keep_failed', code: 'given_up' })],
      ]);
      // Its row stays half-stored for the sweep and is in nobody's list.
      expect((await own()).sort()).toEqual(['clean', 'uploading']);
      const list = await sendVoice<{ recordings: unknown[] }>(
        'recordingList',
        ws as Workspace,
        m,
        {},
        { app: one },
      );
      expect(list.data.recordings).toHaveLength(1);
    } finally {
      errors.mockRestore();
      seam.reset();
      await setKeeping(ws.tenantId, false);
    }
  });
});
