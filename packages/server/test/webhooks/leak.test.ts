// KC2 (design part 9, section 5, T09E case 5): a signing secret is nowhere but in the one answer
// that gives it, of `create` or of `rotateSecret`, and the token some receivers put into their
// address is nowhere but in the column `webhook_endpoints.url`, in `list` and in the address that
// is called. Written apart from the code (T09ES06).
//
// Secrets are planted through the two procedures. Then every procedure and every job runs, on
// success and on failure: a receiver that answers errors and repeats what it knows, a refused
// socket, an address inside, a database that refuses the row, a gate that breaks with the request
// in its error, commits that fail, a job that fails for good, a pause with its mail, a cleanup.
// Then every form of the planted values (../connectors/needles.ts, and the key's own bytes) is
// searched in every sink: the answers, the requests the receiver got, console, stdout and stderr,
// the error reports, the mails, and every table of the database, the sealed box and the queue
// included: each row version written since before the first secret was made, whoever wrote it. Each sink is shown to be live by something that must be found in it. The
// captures are those of ../connectors/leak.test.ts, which keeps them to itself; the search of the
// database is this file's own: all schemas at once, a partitioned table by its partitions.
//
// Prints `KC2 found=<n>`.
import { format } from 'node:util';
import { registerPreCommitCheck } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, unsafeDbEnv, withConn } from '@erp/db/testing';
import { configureJobs, enqueueJob, registerOutboxHandlers } from '@erp/jobs';
import { resetReportThrottle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { outboxHandlers } from '../../src/cron.ts';
import { withholdJobMessage } from '../../src/jobs/index.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { testApp } from '../../src/testing.ts';
import { formsOf, foundIn, type Needle, rootsOf } from '../connectors/needles.ts';
import { inChange } from '../inbox/support.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import { HOOK_HOST, PRIVATE_HOST, refusingGate, signedWith } from './receiver.ts';
import {
  type DeliverBench,
  deliverBench,
  deliveriesOf,
  endpointOf,
  makeDue,
  patchRow,
  queueDelivery,
  READER_ROLE,
  seedDeliveries,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** Every signing secret the process made, those of a `create` or a rotation that failed included. */
const made = vi.hoisted((): string[] => []);
vi.mock('../../src/webhooks/sign.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/webhooks/sign.ts')>();
  const newWebhookSecret = () => {
    made.push(real.newWebhookSecret());
    return made.at(-1) as string;
  };
  return { ...real, newWebhookSecret };
});

/** Before the first mail about these endpoints: what the inbox held until then is not read. */
const startedAt = Date.now();
const run = newId().replaceAll('-', '').slice(-12);
/** In the path and the query of every endpoint; short, so no rule for long keys hides it. */
const PATH_TOKEN = `kc2p${run}`;
const CANARY = `kc2-canary-${run}`;
const FAKE_DSN = 'https://kc2public@sentry.example.test/4242';
const urlAt = (host: string) => `https://${host}/in/${PATH_TOKEN}?key=${PATH_TOKEN}`;
const URL_HERE = urlAt(HOOK_HOST);

const TARGETS = ['platform', 'tenant'] as const;
type Target = (typeof TARGETS)[number];

interface Sink {
  where: string;
  text: string;
}
/** The secrets the two procedures gave, in order. */
const secrets: string[] = [];
const answers: Sink[] = [];
const logLines: string[] = [];
const reports: string[] = [];

/** Per target, the oldest transaction still open before anything was planted (`openSince`). */
const since = new Map<Target, string>();
let b: DeliverBench;
let app: ReturnType<typeof testApp>;

interface Answer {
  status: number;
  data: Record<string, unknown>;
}
/**
 * Calls `webhooks.<name>` and keeps the answer, headers and body, as a sink: without the one
 * secret it gives (`create`, `rotateSecret`), and without the addresses of `list`.
 */
async function rpc(name: string, input?: unknown, as: 'admin' | 'viewer' = 'admin') {
  const { host, members } = b.ws;
  const res = await app.fetch(
    new Request(`https://${host}/api/rpc/webhooks/${name}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        cookie: members[as].session.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  let text = `${[...res.headers].map(([n, v]) => `${n}: ${v}`).join('\n')}\n${await res.text()}`;
  const body = text.slice(text.lastIndexOf('\n') + 1);
  const data = (JSON.parse(body) as { json: Answer['data'] }).json;
  if (res.status === 200 && (name === 'create' || name === 'rotateSecret')) {
    const secret = data.secret as string;
    secrets.push(secret);
    text = text.replace(`"secret":${JSON.stringify(secret)}`, '"secret":"(given here)"');
  }
  if (name === 'list')
    text = text.replaceAll(`"url":${JSON.stringify(URL_HERE)}`, '"url":"(here)"');
  answers.push({ where: `answer of ${name} (${res.status})`, text });
  return { status: res.status, data } as Answer;
}
async function ok(name: string, input?: unknown): Promise<Answer['data']> {
  const res = await rpc(name, input);
  expect(res.status, `${name} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
const codes = ({ data }: Answer) =>
  ((data.data as { issues?: { code?: string }[] } | undefined)?.issues ?? [{}]).map(
    (i) => i.code ?? data.code,
  );
const newEndpoint = (over: Record<string, unknown> = {}) => ({
  id: newId(),
  name: 'Leak probe',
  url: URL_HERE,
  events: ['record.updated', 'record.deleted'],
  roleId: READER_ROLE,
  ...over,
});
/** Commits of these actions fail until the function it answers is called. */
const breakCommits = (...actions: string[]) =>
  registerPreCommitCheck(async (change) => {
    if (actions.includes(change.action)) throw new Error('forced failure of a commit');
  });

beforeAll(async () => {
  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logLines.push(`${method}: ${format(...args)}`);
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString();
      logLines.push(text);
      return text.includes(CANARY) ? true : write(chunk, ...rest);
    }) as never);
  }
  for (const target of TARGETS) since.set(target, await openSince(target));
  b = await deliverBench();
  registerOutboxHandlers({ 'webhook.pause': outboxHandlers['webhook.pause'] as never });
  const report = (error: unknown, { requestId }: { requestId: string }) => {
    reports.push(envelopeOf(error, requestId, FAKE_DSN));
  };
  resetReportThrottle();
  configureJobs({ scrub: withholdJobMessage, report });
  app = testApp({ reportError: report });
}, 60_000);

afterAll(async () => {
  configureJobs({});
  resetReportThrottle();
  await b?.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
}, 30_000);

/** Every searched form of a secret: the text, its base64 part, and the bytes that part stands for. */
function needlesOf(name: string, secret: string): Needle[] {
  const core = secret.slice('whsec_'.length).replace(/=+$/, '');
  const key = Buffer.from(core, 'base64');
  return [
    ...formsOf(name, secret),
    ...formsOf(`${name}, key`, core),
    { label: `${name}, key bytes (hex)`, value: key.toString('hex') },
    { label: `${name}, key bytes (base64url)`, value: key.toString('base64url') },
  ];
}
/** The few parts of which every form of the secret holds one (`rootsOf`). */
function rootsOfSecret(secret: string): string[] {
  const core = secret.slice('whsec_'.length);
  const parts = core.split(/[^A-Za-z0-9]/).sort((x, y) => y.length - x.length);
  return [...rootsOf(parts[0] as string), Buffer.from(core, 'base64').toString('hex')];
}

/** The oldest transaction still open: whatever an older one wrote is there already. */
const openSince = (target: Target): Promise<string> =>
  withConn('client', target, async (c) => {
    const [row] = await c.query(
      'select pg_snapshot_xmin(pg_current_snapshot())::xid::text as oldest',
    );
    return String(row?.oldest);
  });

interface ScannedTable {
  table: string;
  /** The rows (lower case) that hold one of the roots: the only ones a needle can be in. */
  suspects: string[];
  /** How many rows hold one of the ids that must be found. */
  live: number;
}
/**
 * Every table of the database, read as the superuser, whoever owns the rows. Left out are the row
 * versions that were there before the first secret and the token's first use (`since`): the values
 * are random and of this run, so an older version cannot hold one, and the test database keeps
 * what earlier runs left. Of `webhook_endpoints` the column `url` is left out. A table that another file of the run dropped
 * after it was listed holds nothing any more.
 */
async function scanDatabase(roots: string[], ids: string[]): Promise<ScannedTable[]> {
  for (const [name, value] of Object.entries(unsafeDbEnv('superuser'))) vi.stubEnv(name, value);
  const scanned = new Set<string>();
  const out: ScannedTable[] = [];
  try {
    for (const target of TARGETS) {
      await withConn('client', target, async (c) => {
        const [me] = await c.query(
          `select current_database()::text as db, current_setting('is_superuser') as super`,
        );
        expect(me?.super).toBe('on');
        // One database holds both, unless the test environment is the split one.
        if (scanned.has(String(me?.db))) return;
        scanned.add(String(me?.db));
        const tables = await c.query(
          `select n.nspname::text as schema, c.relname::text as name, c.oid::int8::text as oid
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where c.relkind = 'r' and n.nspname !~ '^pg_' and n.nspname <> 'information_schema'
            order by 1, 2`,
        );
        for (const t of tables) {
          const table = `${String(t.schema)}.${String(t.name)}`;
          const row = table === 'tenant.webhook_endpoints' ? `to_jsonb(x) - 'url'` : 'x';
          const read = c.query(
            `select coalesce(array_agg(y.s) filter (where exists (
                      select 1 from unnest($1::text[]) as n where strpos(y.s, n) > 0)), '{}')
                      as suspects,
                    count(*) filter (where exists (
                      select 1 from unnest($2::text[]) as n where strpos(y.s, n) > 0))::int as live
               from "${String(t.schema)}"."${String(t.name)}" x
              cross join lateral (select lower((${row})::text) as s offset 0) y
              where age(x.xmin) <= age($3::xid)`,
            [roots, ids, since.get(target)],
          );
          const [found] = await read.catch(async (error: unknown) => {
            const left = await c.query('select 1 from pg_class where oid = $1::oid', [t.oid]);
            if (left.length > 0) throw error;
            return [];
          });
          if (!found) continue;
          out.push({ table, suspects: found.suspects as string[], live: Number(found.live) });
        }
      });
    }
  } finally {
    vi.unstubAllEnvs();
  }
  return out;
}

describe('KC2: a signing secret and the token of an address', () => {
  const main = newEndpoint();
  const second = newEndpoint({ name: 'Leak probe, second' });
  let recordId: string;
  const newDeal = async () =>
    (await b.deals.create(DEAL, { values: { [NAME]: 'Leak probe', [STAGE]: 'lead' } })).id;
  const about = () => ({ endpointId: main.id, typeId: DEAL, recordId });

  it('are planted by create and rotateSecret, and sign the calls', async () => {
    recordId = await newDeal();
    await b.run();
    await ok('create', main);
    await ok('create', second);
    expect(await ok('test', { id: main.id })).toMatchObject({ ok: true });
    await ok('rotateSecret', { id: main.id });
    await ok('rotateSecret', { id: second.id });
    expect(await ok('test', { id: main.id })).toMatchObject({ ok: true });
    await ok('rotateSecret', { id: main.id });
    expect(new Set(secrets).size).toBe(5);
    // Control: the values searched for are those in use, and the address with its token is called.
    const [before, after] = b.receiver.received;
    expect([secrets[0], secrets[2]].map((s) => signedWith(before, s as string))).toEqual([
      true,
      false,
    ]);
    expect([secrets[0], secrets[2]].map((s) => signedWith(after, s as string))).toEqual([
      true,
      true,
    ]);
    expect(after?.url).toBe(`/in/${PATH_TOKEN}?key=${PATH_TOKEN}`);
  });

  it('stay out of what the other procedures answer, allowed or refused', async () => {
    await ok('events');
    await ok('list');
    await ok('update', {
      id: main.id,
      expectedVersion: 1,
      name: 'Leak probe, main',
      url: URL_HERE,
    });
    await ok('deliveries', { endpointId: main.id });
    const refused: [string, unknown, string][] = [
      ['create', newEndpoint({ url: URL_HERE.replace('https:', 'http:') }), 'invalid_url'],
      ['create', newEndpoint({ url: `${URL_HERE}&{{secret:x}}` }), 'invalid_url'],
      [
        'create',
        newEndpoint({ url: URL_HERE.replace('//', `//me:${PATH_TOKEN}@`) }),
        'invalid_url',
      ],
      ['create', newEndpoint({ id: main.id }), 'id_taken'],
      ['create', newEndpoint({ url: `${URL_HERE}${'x'.repeat(2000)}` }), 'BAD_REQUEST'],
      ['create', newEndpoint({ roleId: newId() }), 'role_not_found'],
      ['update', { id: main.id, expectedVersion: 1, url: URL_HERE }, 'CONFLICT'],
      ['rotateSecret', { id: newId() }, 'NOT_FOUND'],
      ['remove', { id: newId() }, 'NOT_FOUND'],
      ['test', { id: newId() }, 'NOT_FOUND'],
      ['deliveries', { endpointId: main.id, cursor: PATH_TOKEN }, 'invalid_cursor'],
      ['redeliver', { deliveryId: newId() }, 'NOT_FOUND'],
      ['resume', { id: main.id }, 'not_paused'],
    ];
    for (const [name, input, code] of refused) {
      expect([name, ...codes(await rpc(name, input))]).toEqual([name, code]);
    }
    for (const name of ['events', 'list'])
      expect((await rpc(name, undefined, 'viewer')).status).toBe(403);
    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    try {
      expect(codes(await rpc('rotateSecret', { id: main.id }))).toEqual(['secrets_unavailable']);
      expect(codes(await rpc('create', newEndpoint()))).toEqual(['secrets_unavailable']);
      expect(await ok('test', { id: main.id })).toMatchObject({ code: 'secrets_unavailable' });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('stay out of what is kept of a receiver that fails, by the test event and by the job', async () => {
    // A receiver knows both: it repeats them in its answer.
    const known = `${secrets.join(' ')} ${URL_HERE}`;
    const says = (status: number) => ({ status, headers: { 'x-known': known }, body: known });
    b.receiver.answerWith(says(500), { ...says(302), headers: { location: URL_HERE } });
    expect(await ok('test', { id: main.id })).toMatchObject({ code: 'http_500' });
    expect(await ok('test', { id: main.id })).toMatchObject({ code: 'http_302' });
    const reached = egress();
    setEgressForTests(await refusingGate());
    try {
      expect(await ok('test', { id: main.id })).toMatchObject({ code: 'connect_failed' });
      const refused = await queueDelivery(b.db, about());
      await b.run();
      expect(await b.delivery(refused.id)).toMatchObject({ lastCode: 'connect_failed' });
    } finally {
      setEgressForTests(reached);
    }
    await patchRow(
      b.db,
      'webhook_endpoints',
      second.id,
      `url = '${urlAt(PRIVATE_HOST)}', host = '${PRIVATE_HOST}'`,
    );
    expect(await ok('test', { id: second.id })).toMatchObject({ code: 'address_not_public' });
    await patchRow(
      b.db,
      'webhook_endpoints',
      second.id,
      `url = '${URL_HERE}', host = '${HOOK_HOST}'`,
    );

    // A change, through the fan-out: one endpoint is told, the other fails, then is told.
    b.receiver.answerWith(says(503));
    await b.deals.update(DEAL, recordId, { expectedVersion: 1, values: { [NAME]: 'Changed' } });
    await b.run();
    const told = (await deliveriesOf(b.db, recordId)).filter((d) => d.eventId !== d.id);
    const failed = told.find((d) => d.lastCode === 'http_503');
    expect(told.some((d) => d.status === 'delivered')).toBe(true);
    await makeDue(b.db, failed?.id as string);
    await b.run();
    expect(await b.delivery(failed?.id as string)).toMatchObject({
      status: 'delivered',
      attempts: 2,
    });
    await ok('redeliver', { deliveryId: failed?.id });
    await b.run();
    // A deletion.
    const gone = await newDeal();
    await b.deals.remove(DEAL, gone, { expectedVersion: 1 });
    await b.run();
    expect((await deliveriesOf(b.db, gone)).map((d) => d.status)).toEqual([
      'delivered',
      'delivered',
    ]);
  });

  it('stay out of the mail about a pause, and of what resume and the cleanup write', async () => {
    b.receiver.answerWith(...Array<number>(10).fill(500));
    for (let i = 0; i < 10; i += 1) await queueDelivery(b.db, { ...about(), attempts: 6 });
    await b.run();
    expect(await endpointOf(b.db, main.id)).toMatchObject({ status: 'paused' });
    await b.deals.update(DEAL, recordId, { expectedVersion: 2, values: { [NAME]: 'Held' } });
    await b.run();
    expect(await ok('resume', { id: main.id })).toEqual({ queued: 1, expired: 0 });
    await b.run();
    const old = new Date(Date.now() - 100 * 86_400_000);
    const [aged] = await seedDeliveries(b.db, {
      endpointId: main.id,
      status: 'failed',
      createdAt: old,
    });
    await inChange(b.db, (tx) => enqueueJob(tx, 'webhooks.cleanup', {}));
    await b.run();
    await expect(b.delivery(aged as string)).rejects.toThrow('no delivery');
  });

  it('stay out of a 500 and of a job that fails for good', async () => {
    const reached = egress();
    const before = reports.length;
    // The gate lets an address pass that the table refuses: the database names the whole row.
    setEgressForTests({ ...reached, check: () => ({ ok: true, host: HOOK_HOST }) as never });
    const plain = URL_HERE.replace('https:', 'http:');
    try {
      expect((await rpc('create', newEndpoint({ url: plain }))).status).toBe(500);
      const input = { id: main.id, expectedVersion: 2, url: plain };
      expect((await rpc('update', input)).status).toBe(500);
    } finally {
      setEgressForTests(reached);
    }
    // The gate breaks and its error carries the request, as those of client libraries do.
    b.receiver.intercept = async (request) => {
      throw Object.assign(new TypeError('forced failure of the gate'), {
        request,
        input: request.url,
      });
    };
    expect((await rpc('test', { id: main.id })).status).toBe(500);
    const crashed = await queueDelivery(b.db, about());
    await b.run();
    expect(await b.delivery(crashed.id)).toMatchObject({ status: 'queued', attempts: 1 });
    b.receiver.intercept = null;

    const repair = breakCommits(
      ...['create', 'update', 'rotate', 'remove', 'redeliver', 'resume', 'claim'].map(
        (n) => `webhook.${n}`,
      ),
    );
    try {
      const [failed] = await seedDeliveries(b.db, { endpointId: main.id, status: 'failed' });
      for (const [name, input] of [
        ['create', newEndpoint()],
        ['update', { id: main.id, expectedVersion: 2, url: `${URL_HERE}&x=1` }],
        ['rotateSecret', { id: main.id }],
        ['remove', { id: main.id }],
        ['redeliver', { deliveryId: failed }],
      ] as const) {
        expect([name, (await rpc(name, input)).status]).toEqual([name, 500]);
      }
      await patchRow(b.db, 'webhook_endpoints', second.id, `status = 'paused'`);
      expect((await rpc('resume', { id: second.id })).status).toBe(500);
      expect(reports.length - before).toBe(9);
      // Every try of the job fails, so it is given up, recorded and reported.
      await queueDelivery(b.db, about());
      await b.run();
      expect(reports.length - before).toBe(10);
    } finally {
      repair();
    }
  });

  it('are found in no sink', async () => {
    // What waits in the queue while the database is read: a retry.
    b.receiver.answerWith(500);
    const waiting = await queueDelivery(b.db, about());
    await b.run();
    expect(await b.delivery(waiting.id)).toMatchObject({ status: 'queued', attempts: 1 });
    await ok('list');
    await ok('deliveries', { endpointId: main.id });
    await ok('remove', { id: second.id });

    const token = formsOf('path token', PATH_TOKEN);
    // With those no answer ever gave: of the receiver, two failed creates and a failed rotation.
    const unseen = made.filter((s) => !secrets.includes(s));
    expect(unseen.length).toBeGreaterThanOrEqual(4);
    const planted = [...secrets, ...unseen];
    const ofSecrets = planted.flatMap((s, i) => needlesOf(`secret ${i + 1}`, s));
    const needles = [...ofSecrets, ...token];
    const roots = [...planted.flatMap(rootsOfSecret), ...rootsOf(PATH_TOKEN)];
    const rootless = needles.filter((n) => !roots.some((r) => n.value.toLowerCase().includes(r)));
    expect(rootless.map((n) => n.label)).toEqual([]);
    const leaks = (sinks: Sink[], of = needles) =>
      sinks.flatMap((s) => foundIn(s.text, of).map((label) => `${s.where}: ${label}`));

    const { received } = b.receiver;
    const requests = received.flatMap(({ url, path: _path, query: _query, ...rest }) => [
      { where: 'address of a call', text: url },
      { where: 'a call', text: JSON.stringify(rest) },
    ]);
    const mails = (await readFakeInboxSince(b.ws.members.admin.email, startedAt)).map((mail) => ({
      where: 'mail',
      text: JSON.stringify(mail),
    }));
    console.error(CANARY);
    process.stdout.write(`${CANARY}\n`);
    process.stderr.write(`${CANARY}\n`);
    const logs = logLines.map((text) => ({ where: 'console, stdout or stderr', text }));
    const reported = reports.map((text) => ({ where: 'error report', text }));
    const tables = await scanDatabase(roots, [b.ws.tenantId, main.id]);
    const rows = tables.flatMap((t) => t.suspects.map((text) => ({ where: t.table, text })));

    const found = [
      ...leaks(answers),
      // The address that is called holds its token, and nothing else.
      ...leaks(
        requests.filter((r) => r.where === 'address of a call'),
        ofSecrets,
      ),
      ...leaks(requests.filter((r) => r.where !== 'address of a call')),
      ...leaks([...logs, ...reported, ...mails, ...rows]),
    ];
    process.stdout.write(`KC2 found=${found.length}\n`);
    expect(found).toEqual([]);

    // Each sink is live. Every procedure answered, on success and on failure.
    const { contract } = await import('@erp/api-contract');
    for (const name of Object.keys(contract.webhooks)) {
      const of = answers.filter((s) => s.where.startsWith(`answer of ${name} (`));
      expect([name, of.some((s) => s.where.endsWith('(200)'))]).toEqual([name, true]);
      expect([name, of.some((s) => !s.where.endsWith('(200)'))]).toEqual([name, true]);
    }
    expect(answers.filter((s) => s.text.includes('"secret":"(given here)"'))).toHaveLength(5);
    expect(answers.some((s) => s.text.includes('"url":"(here)"'))).toBe(true);
    expect(requests.filter((r) => r.text.includes(recordId)).length).toBeGreaterThan(5);
    expect(requests.filter((r) => r.text.includes(PATH_TOKEN)).length).toBe(received.length);
    expect(logLines.filter((line) => line.includes(CANARY))).toHaveLength(3);
    expect(logs.some((l) => l.text.includes('job.failed'))).toBe(true);
    expect(reported.some((r) => r.text.includes('forced failure of a commit'))).toBe(true);
    expect(mails.some((m) => m.text.includes(HOOK_HOST))).toBe(true);
    const live = tables.filter((t) => t.live > 0).map((t) => t.table);
    for (const table of [
      /^tenant\.webhook_endpoints$/,
      /^tenant\.webhook_deliveries$/,
      /audit_log/,
      /outbox/,
      /^jobs\.due$/,
      /^jobs\.failures$/,
      /^platform\.tenants$/,
    ]) {
      expect(
        live.some((name) => table.test(name)),
        `${table} among ${live.join()}`,
      ).toBe(true);
    }
    // The sealed box was among what was searched, the address was not, and it does hold its token.
    const [kept] = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [b.ws.tenantId]);
      const read = await c.query(
        `select url, secret_box::text as box from tenant.webhook_endpoints where id = $1::uuid`,
        [main.id],
      );
      await c.query('commit');
      return read;
    });
    expect(kept?.url).toBe(URL_HERE);
    expect(leaks([{ where: 'sealed box', text: String(kept?.box) }])).toEqual([]);
    expect(String(kept?.box)).toContain('"kid"');

    // The search finds what it looks for, in each of its forms, and so does the one of the database.
    for (const [i, secret] of planted.entries()) {
      const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
      for (const text of [
        secret,
        encodeURIComponent(secret),
        Buffer.from(`{"current":"${secret}"}`).toString('base64'),
        key.toString('hex').toUpperCase(),
        key.toString('base64url'),
      ]) {
        expect(leaks([{ where: 'control', text }]).join()).toContain(`secret ${i + 1}`);
        expect(roots.some((root) => text.toLowerCase().includes(root))).toBe(true);
      }
    }
  });
});
