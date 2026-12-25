// The four seconds of storing (TAS3S05, Q46.77), moved here from `recordings.test.ts`: a store that does
// not answer and a last change that has to wait. Each has a workspace of its own and both wait at the
// same time, so the suite waits once. The store is the local one behind a seam that can hang.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tenantWorkInUse } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { captureOutput } from '../connectors/leak-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { type Refusal, type Result, sendVoice, usageNotes, withProvider } from './calls.ts';
import {
  auditOf,
  GONE,
  inAnHour,
  recordingsOf,
  setKeeping,
  sweep,
  whatIsLeft,
} from './recordings-support.ts';
import { seam, throughSeam } from './store-seam.ts';
import { base64, fixture } from './support.ts';

interface Answer {
  text: string;
  kept: boolean;
}
interface Late {
  answer: Result<Answer>;
  /** How long the person waited, in ms. */
  took: number;
}

const HEARD = 'What was said.';
/** The text is answered with `kept: false`. */
const TEXT_ONLY = { status: 200, data: { text: HEARD, lang: 'sv', seconds: 2, kept: false } };
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Its store does not answer. */
let hanging: Workspace;
/** Its sound is whole, but the change to `clean` waits. */
let waiting: Workspace;
let hung: Late;
let waited: Late;
const lines: string[] = [];
/** The hanging workspace's places in the database while its store hung. */
let placesWhileHanging: number | undefined;
let releaseStore = () => {};
let written: Promise<void> | undefined;
let releaseRow = () => {};
let holder: Promise<unknown> | undefined;
const { app } = usageNotes();

const send = <T>(
  name: 'transcribe' | 'recordingList' | 'recordingRemove',
  w: Workspace,
  input: unknown,
) => sendVoice<T>(name, w, w.members.sales, input, { app: app() });
const listed = async (w: Workspace) =>
  (await send<{ recordings: unknown[] }>('recordingList', w, {})).data.recordings;

async function speak(w: Workspace): Promise<Late> {
  const start = performance.now();
  const input = { audio: base64(fixture('beep.webm')), contentType: 'x' };
  const answer = await send<Answer>('transcribe', w, input);
  return { answer, took: performance.now() - start };
}

/** Someone else holds the file's row until `releaseRow`. */
const holdRow = (tenantId: string, fileId: string) =>
  new Promise<void>((locked, failed) => {
    const released = new Promise<void>((resolve) => {
      releaseRow = resolve;
    });
    holder = withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const rows = await c.query(
        'select 1 from tenant.file_objects where id = $1::uuid for update',
        [fileId],
      );
      expect(rows).toHaveLength(1);
      locked();
      await released;
      await c.query('rollback');
    });
    holder.catch(failed);
  });

beforeAll(async () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-voice-late-')));
  [hanging, waiting] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  for (const w of [hanging, waiting]) {
    await overrideFeatures(w.tenantId, { 'assistant.voice': true });
    await setKeeping(w.tenantId, true);
  }
  seam.reset();
  throughSeam();
  withProvider({ transcribe: async () => ({ text: HEARD, locale: 'sv-SE', seconds: 2 }) });
  seam.onWrite = async (input, real) => {
    if (input.tenantId === waiting.tenantId) {
      await real();
      await holdRow(input.tenantId, input.fileId);
      return;
    }
    placesWhileHanging = tenantWorkInUse(input.tenantId);
    written = new Promise<void>((resolve) => {
      releaseStore = resolve;
    }).then(real);
    await written;
  };
}, 180_000);
afterAll(async () => {
  releaseStore();
  releaseRow();
  await holder;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

it('both are answered with the text after 4 s, one line each says why', async () => {
  captureOutput({ canary: 'none', consoleLines: lines, streamWrites: [] });
  try {
    [hung, waited] = await Promise.all([speak(hanging), speak(waiting)]);
  } finally {
    vi.restoreAllMocks();
    releaseRow();
    await holder;
  }
  for (const { answer, took } of [hung, waited]) {
    expect(answer).toEqual(TEXT_ONLY);
    expect(took).toBeGreaterThan(3_900);
    expect(took).toBeLessThan(8_000);
  }
  const late = `error: ${JSON.stringify({ msg: 'voice.keep_failed', code: 'late' })}`;
  expect(lines).toEqual([late, late]);
  for (const w of [hanging, waiting]) expect(await listed(w)).toEqual([]);
}, 30_000);

it('the store does not answer: it holds no place in the database, and a write that ends later changes nothing', async () => {
  expect(placesWhileHanging).toBe(0);
  // The store's client was told to stop.
  const write = seam.written.find((w) => w.tenantId === hanging.tenantId);
  expect(write?.signal?.aborted).toBe(true);
  releaseStore();
  await written;
  await wait(300);
  const [left] = await recordingsOf(hanging.tenantId);
  expect(left?.status).toBe('uploading');
  expect(await listed(hanging)).toEqual([]);
  expect((await send<Refusal>('recordingRemove', hanging, { id: left?.id })).status).toBe(404);
  // The sound came after all; the sweep finds it.
  const recording = { id: left?.id ?? '', fileId: left?.fileId ?? '' };
  expect((await whatIsLeft(hanging.tenantId, recording)).sound).toBe(true);
  await sweep(hanging.tenantId, { now: inAnHour() });
  expect(await whatIsLeft(hanging.tenantId, recording)).toEqual(GONE);
}, 30_000);

it('the last change waits past the 4 s: it is undone, and the recording never appears', async () => {
  await wait(200);
  expect((await recordingsOf(waiting.tenantId)).map((r) => r.status)).toEqual(['uploading']);
  expect(await listed(waiting)).toEqual([]);
  expect((await auditOf(waiting.tenantId)).map((r) => r.action)).toEqual(['voice.recording.kept']);
});
