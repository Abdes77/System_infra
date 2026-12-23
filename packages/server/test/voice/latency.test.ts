// KAS13, our own share (TAS3S03b, Q46.79): the time `voice.transcribe` takes from the request to its
// answer when the provider answers at once (the stand-in of `adapters/speech-fixtures.ts`): the
// sign-in, the base64, reading the sound, the counters. A WAV of 480 KB, 15 seconds as a recorder
// writes them.
//   - With `ERP_KAS13=1`: 200 calls one after another; prints `KAS13 own share p95=<ms> n=200`; p95
//     at most 200 ms.
//   - Without it (`pnpm verify`): one call, without a claim about time.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setSpeechForTests } from '../../src/adapters/speech.ts';
import { testApp } from '../../src/testing.ts';
import { setLimits } from '../email/tenant-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { base64, wav } from './support.ts';

const P95_MAX_MS = 200;
const CALLS = 200;
const SECONDS = 15;
const SOUND = { audio: base64(wav(SECONDS, 32_000)), contentType: 'audio/wav' };

let ws: Workspace;
let app: ReturnType<typeof testApp>;

async function measure(n: number): Promise<number[]> {
  const client = app.as(ws.members.sales.session, ws.host);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const start = performance.now();
    const res = await client.call('voice.transcribe', SOUND);
    out.push(performance.now() - start);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ lang: 'en', seconds: SECONDS });
  }
  return out;
}

/** The value at fraction `p` of the list (nearest rank). */
function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil(p * sorted.length)) - 1] as number;
}

beforeAll(async () => {
  setSpeechForTests(null);
  vi.stubEnv('AZURE_SPEECH_KEY', '');
  vi.stubEnv('AZURE_SPEECH_REGION', '');
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
  // Every call is counted against the person's day, so the day must hold them all.
  await setLimits(ws.tenantId, { 'voice.user_day_seconds': (CALLS + 1) * SECONDS });
  app = testApp();
}, 120_000);
afterAll(() => {
  vi.unstubAllEnvs();
});

describe('KAS13: our own share of a transcription', () => {
  it.runIf(process.env.ERP_KAS13 !== '1')('one call answers', async () => {
    expect(await measure(1)).toHaveLength(1);
  });

  it.runIf(process.env.ERP_KAS13 === '1')(
    'p95 over 200 calls is at most 200 ms',
    async () => {
      // The first call loads what the process keeps afterwards.
      await measure(1);
      const times = await measure(CALLS);
      const p95 = Math.round(percentile(times, 0.95));
      process.stdout.write(`KAS13 own share p95=${p95} n=${times.length}\n`);
      expect(times).toHaveLength(CALLS);
      expect(p95).toBeLessThanOrEqual(P95_MAX_MS);
    },
    300_000,
  );
});
