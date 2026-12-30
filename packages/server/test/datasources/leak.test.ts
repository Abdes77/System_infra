// K1 case 2 of part 9 (T09FS03): the secret of a connection is in nothing `dataSources.rows`
// leaves behind. Three planted secrets (a bearer token, a basic password, a key in a header) go to a
// server that echoes them, plainly and in JSON escapes, in rows, headers, error statuses, an answer
// that is too large and a socket that drops. Every form of each is then looked for in the answers,
// their headers, what was logged, what was thrown or reported, the audit, outbox and call rows, what
// the cache was given and what was counted. A canary shows for each of these that it is read.
import { format } from 'node:util';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { rowsCache, setSourceRows } from '../../src/datasources/index.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { formsOf, foundIn, rootsOf } from '../connectors/needles.ts';
import { DOWN_HOST, HOST, type OutsideServer, startServer, tag } from './support.ts';
import {
  type App,
  KEY,
  onRows,
  type SourceWorkspace,
  sourceObject,
  sourceWorkspace,
} from './workspace.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const word = tag();
const USER = `planted-user-${word}`;
/** Each holds characters that base64, URLs and JSON write otherwise. */
const PLANTED = {
  bearer: `planted-token-${word}/+=&?`,
  basic: `planted-pass-${word}/+"\\é=`,
  header: `planted-hkey-${word}/+=&?`,
};
const BASIC = Buffer.from(`${USER}:${PLANTED.basic}`, 'utf8').toString('base64');
const NEEDLES = [
  ...Object.entries(PLANTED).flatMap(([name, value]) => [
    ...formsOf(name, value),
    { label: `${name} (core)`, value: value.replace(/[^\w-].*$/, '') },
  ]),
  { label: 'basic header', value: BASIC },
];
const PARAM = `planted-param-${word}`;
const CANARY = `planted-canary-${word}`;
/** Not secret, but not to be named in an error, a log line or a count. */
const NAMES = [KEY, HOST, DOWN_HOST, PARAM];

const keyOf = (kind: string) => `${KEY}_${kind}`;
const S = { bearer: newId(), basic: newId(), header: newId(), down: newId() };

let out: OutsideServer;
let w: SourceWorkspace;
let app: App;
interface Sink {
  where: string;
  text: string;
}
const sinks: Sink[] = [];
const wasCache = setSourceRows(rowsCache());
const text = (value: unknown) => `${JSON.stringify(value)}\n${format('%o', value)}`;
const leaks = (list: readonly Sink[]) =>
  list.flatMap((s) => foundIn(s.text, NEEDLES).map((label) => `${s.where}: ${label}`));
const of = (where: string) => sinks.filter((s) => s.where === where);

beforeAll(async () => {
  out = await startServer();
  const source = (id: string, kind: string) =>
    sourceObject(id, {
      connectionKey: keyOf(kind),
      input: { method: 'GET', path: '/{{param:mode}}', query: { q: '{{param:q}}' } },
      params: [
        { name: 'mode', type: 'text', required: true },
        { name: 'q', type: 'text' },
      ],
      columns: ['kept', 'sent', 'decoded', 'around'].map((key) => ({
        key,
        name: { en: key },
        type: 'text' as const,
        from: `/${key}`,
      })),
    });
  w = await sourceWorkspace([
    source(S.bearer, 'bearer'),
    source(S.basic, 'basic'),
    source(S.header, 'header'),
    source(S.down, 'down'),
  ]);
  const settings = (auth: string, more = {}) => ({
    baseUrl: `https://${HOST}/v1`,
    auth,
    ...more,
  });
  await w.connect({ key: keyOf('bearer'), secrets: { token: PLANTED.bearer } });
  await w.connect({
    key: keyOf('basic'),
    settings: settings('basic'),
    secrets: { username: USER, password: PLANTED.basic },
  });
  await w.connect({
    key: keyOf('header'),
    settings: settings('header', { authHeader: 'X-Api-Key' }),
    secrets: { token: PLANTED.header },
  });
  await w.connect({ key: keyOf('down'), host: DOWN_HOST, secrets: { token: PLANTED.bearer } });

  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      sinks.push({ where: 'log', text: format(...args) });
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      const line = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString();
      sinks.push({ where: 'stream', text: line });
      return line.includes(CANARY) ? true : write(chunk, ...rest);
    }) as never);
  }
  const inner = rowsCache();
  setSourceRows({
    read: (key, seconds, load) =>
      inner.read(key, seconds, async () => {
        try {
          const loaded = await load();
          sinks.push({ where: 'cache', text: `${key}\n${text(loaded)}` });
          return loaded;
        } catch (error) {
          sinks.push({ where: 'thrown', text: `${text(error)}\n${(error as Error).stack}` });
          throw error;
        }
      }),
  });
  app = w.app({
    reportError: (error, info) => {
      sinks.push({
        where: 'thrown',
        text: envelopeOf(error, info.requestId, 'https://k1@sentry.example.test/1'),
      });
    },
  });
}, 180_000);

afterAll(async () => {
  vi.restoreAllMocks();
  setSourceRows(wasCache);
  await out?.close();
});

/** Every character as a JSON escape. */
const escaped = (value: string) =>
  `"${value
    .split('')
    .map((c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
    .join('')}"`;

const MODES = ['plain', 'escaped', 'status500', 'status401', 'large', 'broken'] as const;

/** Sends back the secret it was given, in the way the path names. */
function echo(): void {
  out.answer((req) => {
    const authorization = req.headers.authorization ?? '';
    const key = req.headers['x-api-key'] ?? '';
    const decoded = Buffer.from(authorization.replace(/^Basic /, ''), 'base64').toString('utf8');
    const sent = authorization || key;
    const secret = authorization.startsWith('Basic ')
      ? decoded.slice(decoded.indexOf(':') + 1)
      : sent.replace(/^Bearer /, '');
    const mode = req.path.split('/').at(-1);
    const write = mode === 'escaped' ? escaped : (value: string) => JSON.stringify(value);
    const row = `{"kept":"${CANARY}","sent":${write(sent)},"decoded":${write(secret)},"around":${write(`<${secret}>`)}}`;
    const headers = {
      'content-type': 'application/json',
      'x-echo': encodeURIComponent(sent),
      'www-authenticate': `Bearer error="${encodeURIComponent(secret)}"`,
    };
    const body = `{"items":[${row}]}`;
    if (mode === 'status500') return { status: 500, headers, body };
    if (mode === 'status401') return { status: 401, headers, body };
    if (mode === 'large') {
      return { status: 200, headers, body: `${row}\n`.repeat(Math.ceil(5_300_000 / row.length)) };
    }
    if (mode === 'broken') return { status: 200, headers, body: `${body.slice(0, -1)},` };
    return { status: 200, headers, body };
  });
}

const codes: Record<string, string> = {
  status500: 'upstream_status',
  status401: 'upstream_status',
  large: 'too_large',
  broken: 'upstream_invalid',
};
const ask = async (id: string, mode: string) => {
  const reply = await app.rows(w.ws.members.sales, id, { mode, q: PARAM });
  sinks.push({ where: 'answer', text: reply.text }, { where: 'headers', text: reply.headers });
  if (reply.status !== 200) {
    sinks.push({ where: 'refusal', text: `${reply.headers}\n${reply.text}` });
  }
  return reply;
};

// The cases build on each other: these three fill the sinks, the last one searches them.
for (const kind of ['bearer', 'basic', 'header'] as const) {
  it(`F3-17 the planted ${kind} secret goes out and each answer is cleaned`, async () => {
    echo();
    for (const mode of MODES) {
      const reply = await ask(S[kind], mode);
      const code = codes[mode];
      if (code !== undefined) {
        expect(reply.status, `${mode} ${reply.text.slice(0, 300)}`).toBe(422);
        expect(reply.text, mode).toContain(`"code":"${code}"`);
        continue;
      }
      expect(reply.status, `${mode} ${reply.text}`).toBe(200);
      expect(reply.data.rows[0]?.[0], 'the row is the one the server wrote').toBe(CANARY);
      expect(String(reply.data.rows[0]?.[2]), 'the secret was there and is cleaned').toContain(
        '[secret]',
      );
      // From memory too.
      expect((await ask(S[kind], mode)).data.cached, mode).toBe(true);
    }
  });
}

it('F3-17 the planted secrets went out and are in nothing that is left behind', async () => {
  const down = await ask(S.down, 'plain');
  expect(down.text).toContain('"code":"connect_failed"');

  // Control: the server was sent each of them.
  const sent = out.requests.map((r) => r.headers.authorization ?? r.headers['x-api-key']);
  expect(new Set(sent)).toEqual(
    new Set([`Bearer ${PLANTED.bearer}`, `Basic ${BASIC}`, PLANTED.header]),
  );

  // An error nobody expected, thrown with the secrets in the gate's hands: a 500 that says nothing.
  setEgressForTests({
    check: () => ({ ok: true, host: HOST }),
    request: async (req) => {
      expect(Object.values(req.secrets ?? {})).toContain(PLANTED.bearer);
      throw new Error(`${CANARY} ${req.url} ${JSON.stringify(req.headers)}`);
    },
  });
  const broken = await ask(S.bearer, 'thrown');
  expect(broken.status).toBe(500);
  expect(broken.text).not.toContain(CANARY);
  sinks.push({ where: 'usage', text: text(app.usage) });
  for (const table of ['audit_log', 'outbox', 'connector_calls']) {
    const rows = await onRows(
      w.ws.tenantId,
      `select to_jsonb(x)::text as t from tenant.${table} x where x.tenant_id = $1::uuid`,
    );
    sinks.push({ where: table, text: rows.map((r) => String(r.t)).join('\n') });
  }
  console.error(CANARY);
  process.stdout.write(`${CANARY}\n`);

  // Each sink holds what must be in it, so it was read.
  const live: Record<string, string> = {
    answer: CANARY,
    headers: 'x-request-id',
    refusal: 'upstream_status',
    log: CANARY,
    stream: CANARY,
    thrown: CANARY,
    cache: CANARY,
    usage: 'datasource_calls',
    audit_log: 'connector.call',
    outbox: 'connector.called',
    connector_calls: '/v1/escaped',
  };
  for (const [where, mark] of Object.entries(live)) {
    expect(
      of(where).some((s) => s.text.includes(mark)),
      `${where} is read`,
    ).toBe(true);
  }
  expect(leaks(sinks)).toEqual([]);
  // The search finds what it looks for, in each form.
  for (const [name, value] of Object.entries(PLANTED)) {
    for (const form of [
      value,
      encodeURIComponent(value),
      Buffer.from(`x${value}`).toString('hex'),
    ]) {
      expect(leaks([{ where: 'x', text: `<${form}>` }]).join(), form).toContain(name);
    }
  }
  // The rows of the database hold no trace of the word every planted value is made of.
  const roots = rootsOf(word);
  for (const table of ['audit_log', 'outbox', 'connector_calls']) {
    const rows = of(table).map((s) => s.text.toLowerCase());
    expect(roots.filter((root) => rows.some((t) => t.includes(root)))).toEqual([]);
  }
  // Nor is the connection, its host or a param named in a refusal, a log line or a count.
  for (const { where, text: t } of [
    ...of('refusal'),
    ...of('log'),
    ...of('stream'),
    ...of('usage'),
  ]) {
    for (const name of NAMES) expect(t.includes(name), `${where} names ${name}`).toBe(false);
  }
});
