// Traces, looked for once more (TAS3S08, Q46.76), now in a workspace that keeps recordings: the sound
// is in the object store and nowhere else, and the text heard, the text spoken, what the provider says
// and its key are nowhere at all, also when the store or our own code fails with an error that quotes
// them. Then the same with keeping off, where the store holds nothing. `nothing-kept.test.ts` has the
// same search for a workspace that never kept anything, and shows for each sink that the search sees a
// planted value; here that is shown by the kept sound itself and by a canary per sink.
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { testApp } from '../../src/testing.ts';
import { captureOutput, otherSchemas, tenantRows } from '../connectors/leak-support.ts';
import { formsOf, foundIn, type Needle, rootsOf } from '../connectors/needles.ts';
import { setLimits } from '../email/tenant-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { sendVoice } from './calls.ts';
import { inAnHour, recordingsOf, setKeeping, sweep } from './recordings-support.ts';
import { base64, wav } from './support.ts';

/** The part every marker shares. */
const run = newId().replaceAll('-', '').slice(-12);
const MARKERS = {
  sound: `tas3h-sound-${run}/+=&?`,
  heard: `tas3h-heard-${run}/+=&?`,
  spoken: `tas3h-spoken-${run}/+=&?`,
  failure: `tas3h-failure-${run}/+=&?`,
  key: `tas3h-key-${run}/+=&?`,
};
const NEEDLES: Needle[] = Object.entries(MARKERS).flatMap(([name, value]) => [
  ...formsOf(name, value),
  ...formsOf(`${name} (core)`, value.replace(/[/+=&?]+$/, '')),
]);
const leaks = (text: string) => foundIn(text, NEEDLES);

/** A WAV that says the marker at each of the three positions of base64. */
const SOUND = wav(2);
for (const at of [3000, 6001, 9002]) SOUND.set(new TextEncoder().encode(MARKERS.sound), at);
/** Everything at once, as a careless error would quote it. */
const QUOTED = `${Object.values(MARKERS).join(' ')} ${base64(SOUND)}`;

const objects = mkdtempSync(join(tmpdir(), 'erp-voice-traces-'));
/** A file where a folder should be: nothing can be stored below it. */
const NO_FOLDER = join(objects, 'no-folder');
writeFileSync(NO_FOLDER, '');
const consoleLines: string[] = [];
const streamWrites: string[] = [];
const envelopes: string[] = [];
const reported: string[] = [];
/** Every answer but the texts and sounds of the calls that went well. */
const answers: string[] = [];
let ws: Workspace;
let app: ReturnType<typeof testApp>;
let was: QuotaUsageCache;
let provider: (listening: boolean) => Response | Promise<Response>;

const works = (listening: boolean) =>
  listening
    ? Response.json({
        durationMilliseconds: 2000,
        combinedPhrases: [{ text: MARKERS.heard }],
        phrases: [{ text: MARKERS.heard, locale: 'en-US' }],
      })
    : new Response(new Uint8Array([0xff, 0xf3, 0x64, 0xc4]));

/** Sends one call; the answer is kept for the search unless it rightly holds what was heard. */
async function send<T = { kept: boolean }>(
  name: Parameters<typeof sendVoice>[0],
  input: unknown,
  status = 200,
): Promise<T> {
  const res = await sendVoice<T>(name, ws, ws.members.sales, input, { app });
  expect(res.status, name).toBe(status);
  if (name !== 'transcribe' || status !== 200) answers.push(JSON.stringify(res));
  return res.data;
}
const listen = (status = 200) =>
  send('transcribe', { audio: base64(SOUND), contentType: MARKERS.sound }, status);
const speak = (status = 200) => send('speak', { text: `Say ${MARKERS.spoken}.` }, status);

/** What the object store holds, by file. */
function storedFiles(): { path: string; text: string }[] {
  return readdirSync(objects, { recursive: true, encoding: 'utf8' })
    .filter((path) => statSync(join(objects, path)).isFile())
    .map((path) => ({ path, text: readFileSync(join(objects, path), 'latin1') }));
}

/** Every way a call can end, with what the store and we ourselves can add to it. */
async function everything(keeping: boolean) {
  provider = works;
  expect((await listen()).kept).toBe(keeping);
  await speak();
  // The store fails, and its error names a place that holds every marker.
  vi.stubEnv('FILES_DIR', join(NO_FOLDER, ...Object.values(MARKERS)));
  expect((await listen()).kept).toBe(false);
  vi.stubEnv('FILES_DIR', objects);
  // The provider fails in its own words.
  for (const failing of [
    () => new Response(QUOTED, { status: 400 }),
    () => new Response(QUOTED),
    () => Promise.reject(new Error(QUOTED, { cause: QUOTED })),
  ]) {
    provider = failing;
    await listen(503);
    await speak(503);
  }
  provider = works;
  // We ourselves fail in the middle of a call.
  let reads = 0;
  const fails = setQuotaUsage(
    quotaUsageCache({
      ttlMs: 0,
      read: async () => {
        reads += 1;
        if (reads % 2 === 0) throw new Error('no usage');
        return [];
      },
    }),
  );
  await listen(500);
  await speak(500);
  setQuotaUsage(fails);
  await send('recordingList', {});
}

beforeAll(async () => {
  captureOutput({ canary: 'tas3h-canary', consoleLines, streamWrites });
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', objects);
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
  await setLimits(ws.tenantId, { 'voice.seconds_month': 1_000_000, 'limits.enforce': 1 });
  was = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
  vi.stubEnv('AZURE_SPEECH_KEY', MARKERS.key);
  vi.stubEnv('AZURE_SPEECH_REGION', 'swedencentral');
  vi.stubGlobal('fetch', async (url: unknown) => provider(String(url).includes('speechtotext')));
  app = testApp({
    reportError: (error, info) => {
      envelopes.push(envelopeOf(error, info.requestId, 'https://tas3@sentry.example.test/1'));
      reported.push(inspect(error, { depth: 8, maxStringLength: null, showHidden: true }));
    },
  });
}, 120_000);
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setQuotaUsage(was);
});

describe('a workspace that keeps recordings', () => {
  it('the sound is in the store; the texts and the key are not', async () => {
    await setKeeping(ws.tenantId, true);
    await everything(true);
    const files = storedFiles();
    const holding = files.filter((f) => leaks(f.text).includes('sound (plain)'));
    expect(holding).toHaveLength(1);
    for (const f of files) {
      expect(leaks(f.path)).toEqual([]);
      expect(leaks(f.text).filter((label) => !label.startsWith('sound'))).toEqual([]);
    }
    const rows = await recordingsOf(ws.tenantId);
    expect(rows.map((r) => r.status).sort()).toEqual(['clean', 'uploading']);
    for (const r of rows) expect(r.name).toBe(`${r.fileId}.wav`);

    // Removed by the person and by the sweep, the store holds none of it.
    await sweep(ws.tenantId, { now: inAnHour() });
    for (const { id, status } of rows) {
      if (status === 'clean') await send('recordingRemove', { id });
    }
    expect(storedFiles().filter((f) => leaks(f.text).length > 0)).toEqual([]);
    expect(await recordingsOf(ws.tenantId)).toEqual([]);
  });

  it('switched off, the same calls store nothing', async () => {
    await setKeeping(ws.tenantId, false);
    await everything(false);
    expect(storedFiles().filter((f) => leaks(f.text).length > 0)).toEqual([]);
    expect(await recordingsOf(ws.tenantId)).toEqual([]);
  });

  it('answers, output and reports of errors: 0 occurrences', () => {
    expect(answers.length).toBeGreaterThan(20);
    expect(answers.flatMap(leaks)).toEqual([]);
    // Six failures of the provider and two of our own, twice.
    expect(reported).toHaveLength(16);
    expect([...envelopes, ...reported].flatMap(leaks)).toEqual([]);
    // Each failure of the store is one line that holds a code.
    const kept = consoleLines.filter((line) => line.includes('voice.keep_failed'));
    expect(kept).toEqual([
      `error: ${JSON.stringify({ msg: 'voice.keep_failed', code: 'failed' })}`,
    ]);
    expect([...consoleLines, ...streamWrites].flatMap(leaks)).toEqual([]);
    // Live: the output is caught, and the search finds the whole in it.
    console.error(`tas3h-canary ${QUOTED}`);
    expect(leaks(consoleLines.at(-1) as string)).toEqual(
      expect.arrayContaining(Object.keys(MARKERS).map((name) => `${name} (plain)`)),
    );
  });

  it('every table, the audit, the events and the usage among them: 0 occurrences', async () => {
    const own = await tenantRows(ws.tenantId);
    // Live: the calls did write, about recordings too.
    const everywhere = own.map((t) => t.text).join('\n');
    for (const written of ['voice.recording.kept', 'voice.recording.removed', 'voice_recording']) {
      expect(everywhere).toContain(written);
    }
    expect(own.flatMap((t) => leaks(t.text).map((label) => `${t.where}: ${label}`))).toEqual([]);
    // `tenant_part` holds the partitions of the tables just read.
    const elsewhere = await otherSchemas(
      rootsOf(run),
      [ws.tenantId.toLowerCase()],
      ['tenant_part'],
    );
    expect(elsewhere.filter((t) => t.control > 0).map((t) => t.table.split(' ').at(-1))).toContain(
      'platform.usage_daily',
    );
    expect(elsewhere.flatMap((t) => t.suspects.map((row) => `${t.table}: ${row}`))).toEqual([]);
  }, 120_000);
});
