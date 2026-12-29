// The error detail of a failed call (docs/design/part-40-sources.md 6.5, TIMPVHS06): P06 and P07 of
// `../../connectors/account-cases.ts`. The source, the connection, the gate and `callConnector` are
// real; the sample connector's operations get a `readError` here, as a vendor's track writes one,
// and the vendor of kit.ts refuses. Vitest loads this file's modules anew, so no other file sees it.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections } from '@erp/db/testing';
import type { TestReply } from '@erp/egress/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getConnector } from '../../../src/connectors/registry.ts';
import {
  askSource,
  type CallOutcome,
  openSource,
  readAnswer,
  readSlice,
} from '../../../src/intake/sources/index.ts';
import { monday } from '../../../src/intake/sources/monday.ts';
import { mondayFake } from './fakes/monday.ts';
import { sample, sampleFake } from './fakes/sample.ts';
import { kitClock, prepareKit, type StartedSource, startSource } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

type ReadError = (res: { status: number; body: Uint8Array }) => JsonObject | null;

/** As a vendor writes it: `{ "reason": … }` becomes our code, and what nobody can read `bad_answer`. */
const fromReason: ReadError = (res) =>
  readAnswer(res, (value: Json) => ({ error: (value as JsonObject).reason ?? null }));

let readError: ReadError = fromReason;
let s: StartedSource;
let logged: string[] = [];

beforeAll(async () => {
  await prepareKit();
  s = await startSource(sample, sampleFake, { entry: sampleFake.entries[0] });
  for (const op of getConnector('sample')?.operations ?? []) {
    op.readError = (res) => readError(res);
  }
}, 60_000);
afterAll(() => s.close());
beforeEach(() => {
  readError = fromReason;
  s.fault = null;
  logged = [];
  for (const name of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => {
      logged.push(args.map(String).join(' '));
    });
  }
});

const HTML = '<html><body>Bad gateway</body></html>';
const reply = (status: number, body: string): TestReply => ({
  status,
  headers: { 'content-type': body.startsWith('<') ? 'text/html' : 'application/json' },
  body,
});
const reason = (status: number, code: unknown): TestReply =>
  reply(status, JSON.stringify({ reason: code }));

async function opened(source = sample) {
  const { connectionId, features } = s;
  const open = await openSource(s.db, s.actor, { connectionId, source, features });
  if (!open.ok) throw new Error(`openSource answers ${open.code}`);
  return open.value;
}

/** What `ctx.call` answers when the vendor refuses with this. */
async function called(answer: TestReply): Promise<CallOutcome> {
  s.fault = () => Promise.resolve(answer);
  let outcome: CallOutcome | undefined;
  const open = await opened({
    ...sample,
    async account(ctx) {
      outcome = await ctx.call('import_account', {});
      return { ok: true, value: { id: null, label: null } };
    },
  });
  await askSource(open, 'account', {});
  if (outcome === undefined) throw new Error('the source was not asked');
  return outcome;
}

describe('a failed call with a detail', () => {
  it.each([
    [403, 'rate_limited'],
    [403, 'quota_spent'],
    [400, 'cursor_expired'],
    [429, 'quota_spent'],
    [500, 'signed_out'],
    [502, 'not_found'],
  ])('P06: a %i whose detail says %s is that', async (status, code) => {
    expect(await called(reason(status, code))).toStrictEqual({ ok: false, code, status });
  });

  const slice = async () => {
    const open = await opened();
    const field = { key: 'id', column: 'id', label: 'id', custom: false, type: 'text' as const };
    const q = { object: 'people', fields: [field], params: {}, since: null, state: null };
    return readSlice(open, q, { clock: kitClock(), onPage: async () => {} });
  };

  /** Refuses with 429 every page larger than half of the source's; answers the sizes asked for. */
  function tooDear(detail: string | null): number[] {
    const sizes: number[] = [];
    s.fault = (req, real) => {
      const size = Number(req.query.limit);
      sizes.push(size);
      if (size <= Math.floor(sample.pace.pageSize / 2)) return real();
      return Promise.resolve(detail === null ? reply(429, '{}') : reason(429, detail));
    };
    return sizes;
  }

  it('P06: a first page too dear, refused with 429 and too_large, is asked for with half the size', async () => {
    const sizes = tooDear('too_large');
    const answer = await slice();
    expect(answer).toMatchObject({ state: 'done' });
    expect(answer.read.rows).toBeGreaterThan(0);
    const { pageSize } = sample.pace;
    expect(sizes.slice(0, 2)).toEqual([pageSize, Math.floor(pageSize / 2)]);
  });

  it('P06: the same 429 without a detail waits as before', async () => {
    const sizes = tooDear(null);
    const answer = await slice();
    expect(answer).toMatchObject({
      state: 'again',
      code: 'rate_limited',
      read: { size: sample.pace.pageSize, rows: 0 },
    });
    expect(sizes).toEqual([sample.pace.pageSize]);
  });
});

describe('a failed call with any other detail', () => {
  const SECRET_TEXT = 'planted-vendor-text-91ac';

  it.each([
    ['an unknown word', { error: SECRET_TEXT }],
    ['a prototype name', { error: 'constructor' }],
    ['a number', { error: 429 }],
    ['an object', { error: { code: 'rate_limited' } }],
    ['a list', { error: ['rate_limited'] }],
    ['no member error', { message: 'rate_limited' }],
    ['the word bad_answer', { error: 'bad_answer' }],
  ])("P07: %s keeps today's code and is neither shown nor logged", async (_name, detail) => {
    readError = () => detail as JsonObject;
    const outcome = await called(reply(403, '{}'));
    expect(outcome).toStrictEqual({ ok: false, code: 'not_allowed', status: 403 });
    expect(logged.join('\n')).not.toContain(SECRET_TEXT);
  });

  it("P07: no detail keeps today's code", async () => {
    readError = () => null;
    expect(await called(reply(403, '{}'))).toMatchObject({ code: 'not_allowed' });
  });

  it.each([
    [502, HTML, 'unavailable'],
    [502, '', 'unavailable'],
    [429, HTML, 'rate_limited'],
    [429, '', 'rate_limited'],
    [403, HTML, 'not_allowed'],
    [403, '', 'not_allowed'],
  ])('P07: readAnswer on a %i with %j is %s', async (status, body, code) => {
    expect(await called(reply(status, body))).toStrictEqual({ ok: false, code, status });
  });
});

// Last, for the gate is one for the process: its start takes the sample's place.
describe('the detail a built-in connector gives', () => {
  it("P06: the monday connector's own readError reaches the runner: a spent day ends a read at once, also with HTTP 429", async () => {
    const m = await startSource(monday, mondayFake);
    try {
      const { connectionId, features } = m;
      const open = await openSource(m.db, m.actor, { connectionId, source: monday, features });
      if (!open.ok) throw new Error(`openSource answers ${open.code}`);
      const refusing = (code: string | null) => async () =>
        reply(429, JSON.stringify(code === null ? {} : { errors: [{ extensions: { code } }] }));
      for (const [code, seen] of [
        ['DAILY_LIMIT_EXCEEDED', 'quota_spent'],
        ['Rate Limit Exceeded', 'rate_limited'],
        [null, 'rate_limited'],
      ] as const) {
        m.fault = refusing(code);
        expect(await askSource(open.value, 'account', {})).toMatchObject({ ok: false, code: seen });
      }
    } finally {
      await m.close();
    }
  }, 60_000);
});
