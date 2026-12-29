// KW2 of the workflow engine (docs/design/part-08.md section 9, K1 case 2; step T08ES14): a planted
// secret never leaves the gate, also when workflows use it. Unique values are planted: the user
// name and password of a basic-auth `http` connection, the token of a bearer connection (both
// through `connections.create`), and the secrets of a webhook endpoint (`whsec_…`, answered by
// `workflowHooks.create` and again by `rotate`). A local HTTPS server echoes what it received:
// the decoded `Authorization` value (`<user>:<password>`), the password, the token and the header
// itself. Then the workflows that use them run through the procedures and the jobs:
//   - a button workflow (`workflows.start`) calls both connections (`callConnector` with
//     `saveAs`), mails with templates that name the echoed outputs, notifies (author text only: a
//     notification's text names no formula, `author_text_formula`), and asks for an approval,
//     decided through `approvals.decide`;
//   - a button workflow whose call is refused (403, the echo in the refusal's body);
//   - a webhook workflow started by an incoming call signed with the planted (rotated) secret,
//     whose call echoes the basic credential and whose email names it.
// Every planted value is searched, as planted, base64, base64url, URL-encoded, hex, inside a longer
// base64 text, JSON-escaped, and `<user>:<password>` the same, in: every `workflow_runs.vars` and
// `input`, every `workflow_step_runs.output` and `error_detail`, the `connector_calls` rows,
// `audit_log.detail`, every outbox payload of the tenant, every other row of the tenant (the sealed
// boxes left out), every procedure answer (`workflows.runs`, `runGet`, `list`, `approvals.get`,
// `workflowHooks.list` and the others called), the fake inbox and the captured log lines. The
// answers of `workflowHooks.create` and `rotate` show a hook secret by design: they are left out of
// the search for the hook secrets only. Each sink is shown to be live.
import { mkdtempSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { format } from 'node:util';
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { createTestEgress, startTestServer, type TestServer } from '@erp/egress/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { registerServerJobs } from '../../src/jobs/index.ts';
import { testApp } from '../../src/testing.ts';
import { SIGNATURE_HEADER, signWebhookBody } from '../../src/workflows/hook-signature.ts';
import { formsOf, foundIn, type Needle } from '../connectors/needles.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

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

const inboxDir = mkdtempSync(join(tmpdir(), 'inbox-wf-leak-'));
process.env.FAKE_INBOX_DIR = inboxDir;

const HOST = 'wf-leak.example.com';
const tag = newId().replaceAll('-', '').slice(-12);
/** The planted connection secrets; each holds characters that base64, URLs and JSON write otherwise. */
const USERNAME = `kw2wf-user-${tag}+/`;
const PASSWORD = `kw2wf-pass-${tag}/+=&?"\\é`;
const TOKEN = `kw2wf-tok-${tag}/+=&?`;
const BASIC = Buffer.from(`${USERNAME}:${PASSWORD}`, 'utf8').toString('base64');
/** The mailbox the workflows write to. */
const MAILBOX = `kw2-${tag}@example.test`;
/** The service role of the webhook workflow: reads deals. */
const BOT_ROLE = '0190f300-0000-7000-8000-00000000e141';

const CONN = { basic: newId(), bearer: newId() };
const W = { main: newId(), refused: newId(), incoming: newId() };
const S = Object.fromEntries(
  [
    'basic',
    'bearer',
    'email',
    'notify',
    'approval',
    'approved',
    'rejected',
    'refused',
    'hooked',
    'hookMail',
  ].map((k) => [k, newId()]),
) as Record<string, string>;
const f = (formula: string) => ({ formula });

const ECHO_OUTPUTS = [
  { name: 'decoded', pointer: '/decoded', type: 'text' },
  { name: 'password', pointer: '/password', type: 'text' },
  { name: 'token', pointer: '/token', type: 'text' },
  { name: 'header', pointer: '/header', type: 'text' },
  { name: 'all', pointer: '', type: 'text' },
];
const call = (id: string, connectionId: string, path: string, saveAs: string, next?: string) => ({
  id,
  type: 'callConnector',
  connectionId,
  operation: 'request',
  input: { method: f('"GET"'), path: { en: path } },
  outputs: ECHO_OUTPUTS,
  saveAs,
  ...(next ? { next } : {}),
});
const workflow = (id: string, key: string, body: Record<string, unknown>): ConfigObject =>
  ({ id, kind: 'workflow', key: `x_wf_kw2_${key}`, rev: 1, body }) as ConfigObject;
/** Text that names every echoed output of `name`. */
const naming = (name: string) =>
  ['decoded', 'password', 'token', 'header', 'all'].map((o) => `${o}={{ ${name}.${o} }}`).join(' ');

const objects: ConfigObject[] = [
  {
    id: BOT_ROLE,
    kind: 'role',
    key: 'x_wf_kw2_bot',
    rev: 1,
    body: { name: { en: 'KW2 bot' }, grants: {}, rules: { [DEAL]: { read: { allow: true } } } },
  } as ConfigObject,
  workflow(W.main, 'main', {
    name: { en: 'Echo and ask' },
    enabled: true,
    trigger: { kind: 'button', typeId: DEAL },
    runAs: { kind: 'trigger' },
    start: S.basic,
    steps: [
      call(S.basic as string, CONN.basic, '/echo/{{ name }}', 'echo', S.bearer),
      call(S.bearer as string, CONN.bearer, '/echo/bearer', 'bearer', S.email),
      {
        id: S.email,
        type: 'email',
        to: [f(`"${MAILBOX}"`)],
        subject: { en: `Echo ${naming('echo')}` },
        body: { en: `Basic: ${naming('echo')}\nBearer: ${naming('bearer')}` },
        next: S.notify,
      },
      {
        id: S.notify,
        type: 'notify',
        // Not the administrator who starts the run: a person is not told of their own act.
        to: { roles: [ROLE_IDS.sales] },
        // A notification is author text (`{record}`, `{actor}`, `{count}`), drawn later for each
        // reader: a formula naming the outputs is refused at publish (`author_text_formula`).
        title: { en: 'Echoed {record}' },
        body: { en: '{actor} called the echo.' },
        record: 'trigger',
        next: S.approval,
      },
      {
        id: S.approval,
        type: 'approval',
        approvers: { roles: [ROLE_IDS.admin] },
        mode: 'any',
        title: { en: 'Approve {record}' },
        approved: S.approved,
        rejected: S.rejected,
      },
      { id: S.approved, type: 'condition', when: f('1 = 1') },
      { id: S.rejected, type: 'condition', when: f('1 = 1') },
    ],
  }),
  workflow(W.refused, 'refused', {
    name: { en: 'Echo refused' },
    enabled: true,
    trigger: { kind: 'button', typeId: DEAL },
    runAs: { kind: 'trigger' },
    start: S.refused,
    steps: [call(S.refused as string, CONN.basic, '/echo/refuse', 'refused')],
  }),
  workflow(W.incoming, 'incoming', {
    name: { en: 'Echo incoming' },
    enabled: true,
    trigger: { kind: 'webhook', inputs: [{ name: 'title', type: 'text' }] },
    runAs: { kind: 'role', roleId: BOT_ROLE },
    start: S.hooked,
    steps: [
      call(S.hooked as string, CONN.basic, '/echo/{{ input.title }}', 'hooked', S.hookMail),
      {
        id: S.hookMail,
        type: 'email',
        to: [f(`"${MAILBOX}"`)],
        subject: { en: 'Incoming {{ input.title }}' },
        body: { en: naming('hooked') },
      },
    ],
  }),
];

/**
 * The echo of the credential the server received: the decoded `Authorization` value
 * (`<user>:<password>`), the password, the bearer token and the header itself. Not the user name
 * alone: a user name is cleaned only inside `<user>:<password>` (docs/DECISIONS.md, T08AS16 and
 * T08ES08: cleaning a short user name everywhere would break the reading of answers); it is
 * still searched in every sink.
 */
function echo(authorization: string, path: string) {
  const [scheme, value = ''] = authorization.split(' ');
  const decoded = scheme === 'Basic' ? Buffer.from(value, 'base64').toString('utf8') : '';
  const password = decoded.slice(decoded.indexOf(':') + 1);
  const token = scheme === 'Bearer' ? value : '';
  const echoed = { decoded, password, token, header: authorization };
  return {
    status: path.endsWith('/refuse') ? 403 : 200,
    headers: {
      'content-type': 'application/json',
      'x-echo-authorization': authorization,
      'x-echo-decoded': Buffer.from(decoded, 'utf8').toString('latin1'),
      'x-echo-token': token,
    },
    body: JSON.stringify({
      ...echoed,
      note: `you sent ${decoded || token}, so the password is ${password}`,
      url: path,
    }),
  };
}

/** The hook secrets once known: needles of their own, left out of the answers that show them. */
const hookSecrets: string[] = [];

function needlesOf(name: string, value: string): Needle[] {
  const out = formsOf(name, value);
  // The part before the special characters: a truncated or escaped copy still shows it.
  const core = value.replace(/[^A-Za-z0-9_-].*$/s, '');
  if (core.length >= 12) out.push({ label: `${name} (core)`, value: core });
  out.push({ label: `${name} (JSON-escaped)`, value: JSON.stringify(value).slice(1, -1) });
  out.push({
    label: `${name} (JSON-escaped twice)`,
    value: JSON.stringify(JSON.stringify(value)).slice(1, -1),
  });
  return out;
}
const connectionNeedles = (): Needle[] => [
  ...needlesOf('user name', USERNAME),
  ...needlesOf('password', PASSWORD),
  ...needlesOf('user:password', `${USERNAME}:${PASSWORD}`),
  ...needlesOf('basic header value', BASIC),
  ...needlesOf('bearer token', TOKEN),
];
const hookNeedles = (): Needle[] =>
  hookSecrets.flatMap((secret, i) => [
    ...needlesOf(`hook secret ${i + 1}`, secret),
    // The random part on its own, without its `whsec_` prefix.
    ...needlesOf(`hook secret ${i + 1} (random part)`, secret.slice('whsec_'.length)),
  ]);

interface Sink {
  where: string;
  text: string;
  /** Only the connection secrets are searched: the answer shows a hook secret by design. */
  showsHookSecret?: boolean;
}
const answers: Sink[] = [];
/** Console lines and what was written to stdout and stderr while the file ran. */
const logLines: string[] = [];
const CANARY = `kw2wf-canary-${tag}`;

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let admin: Member;
let server: TestServer;

/** Calls a procedure as `m` and keeps the whole answer (headers and body) as a sink. */
async function rpc<T>(
  m: Member,
  procedure: string,
  input?: unknown,
  showsHookSecret = false,
): Promise<{ status: number; data: T }> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        'content-type': 'application/json',
        cookie: m.session.cookie,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  const headers = [...res.headers].map(([n, v]) => `${n}: ${v}`).join('\n');
  answers.push({
    where: `answer of ${procedure} (${res.status})`,
    text: `${headers}\n${text}`,
    showsHookSecret,
  });
  const body = text ? (JSON.parse(text) as { json?: unknown }) : {};
  return { status: res.status, data: body.json as T };
}
async function ok<T>(m: Member, procedure: string, input?: unknown, shows = false): Promise<T> {
  const res = await rpc<T>(m, procedure, input, shows);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}

const runJobs = () => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 500 });

type Row = Record<string, unknown>;
const asOwner = <T>(fn: (q: (sql: string, params: unknown[]) => Promise<Row[]>) => Promise<T>) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const out = await fn((sql, params) => c.query(sql, params) as Promise<Row[]>);
    await c.query('commit');
    return out;
  });
/** One expression of every row of the workspace in `table`, as text. */
const column = (table: string, expr: string) =>
  asOwner(async (q) =>
    (
      await q(`select (${expr})::text as t from tenant."${table}" x where x.tenant_id = $1::uuid`, [
        ws.tenantId,
      ])
    ).map((r) => String(r.t)),
  );

/** Every row of every tenant table of the workspace, the sealed secret boxes left out. */
const everyTenantRow = () =>
  asOwner(async (q) => {
    const tables = await q(
      `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') order by 1`,
      [],
    );
    const out: Sink[] = [];
    for (const { name } of tables) {
      const rows = await q(
        `select (to_jsonb(x) - 'secret_box')::text as t from tenant."${String(name)}" x
          where x.tenant_id = $1::uuid`,
        [ws.tenantId],
      );
      out.push({ where: `tenant.${String(name)}`, text: rows.map((r) => String(r.t)).join('\n') });
    }
    return out;
  });

const deal = async (name: string) =>
  (
    await ok<{ id: string }>(admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead' },
    })
  ).id;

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
      // The canary and the KW2 line are kept out of the search; the KW2 line is still shown.
      if (text.includes(CANARY)) return true;
      return write(chunk, ...rest);
    }) as never);
  }
  server = await startTestServer((req) => echo(req.headers.authorization ?? '', req.path));
  setEgressForTests(
    createTestEgress({
      resolve: { [HOST]: ['127.0.0.1'] },
      allowAddresses: ['127.0.0.1'],
      connect: { [HOST]: { address: '127.0.0.1', port: server.port } },
    }),
  );
  ws = await crmWorkspace('standard', objects);
  admin = ws.members.admin;
  await overrideFeatures(ws.tenantId, {
    'workflows.core': true,
    'workflows.approvals': true,
    'workflows.connectors': true,
    'workflows.incoming': true,
    'connectors.core': true,
    'connectors.http': true,
    'notifications.inbox': true,
  });
  // Made after the overrides; the engine's own readers first read this tenant after them too.
  app = testApp();
  resetJobs();
  registerServerJobs();
}, 120_000);

afterAll(async () => {
  setEgressForTests(null);
  await server?.close();
  await closeJobsHarness();
  if (ws) {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
    );
  }
  resetJobs();
  vi.restoreAllMocks();
}, 30_000);

describe('KW2: a secret planted for a workflow is found nowhere outside the gate', () => {
  it('runs every use of the planted secrets and finds none of them in any sink', async () => {
    // Plant the connection secrets through the procedures.
    const created = (id: string, key: string, auth: string, secrets: Record<string, string>) =>
      ok(admin, 'connections.create', {
        id,
        key: `kw2wf_${key}_${tag}`,
        name: `KW2 ${key}`,
        connector: 'http',
        settings: { baseUrl: `https://${HOST}/v1`, auth },
        secrets,
      });
    await created(CONN.basic, 'basic', 'basic', { username: USERNAME, password: PASSWORD });
    await created(CONN.bearer, 'bearer', 'bearer', { token: TOKEN });

    // 1. The button workflow: two calls, an email, a notification, then an approval.
    const mainDeal = await deal('Leak main');
    const { runId: mainRun } = await ok<{ runId: string }>(admin, 'workflows.start', {
      workflowId: W.main,
      recordId: mainDeal,
      commandId: newId(),
    });
    await runJobs();
    const open = await ok<{ items: { id: string }[] }>(admin, 'approvals.list', {
      filter: 'open',
    });
    expect(open.items).toHaveLength(1);
    const approvalId = (open.items[0] as { id: string }).id;
    await ok(admin, 'approvals.get', { id: approvalId });
    const decided = await ok<{ state: string }>(admin, 'approvals.decide', {
      id: approvalId,
      decision: 'approve',
      commandId: newId(),
    });
    expect(decided.state).toBe('approved');
    await runJobs();
    await ok(admin, 'approvals.get', { id: approvalId });
    await ok(admin, 'approvals.list', { filter: 'decided' });

    // 2. The refused call: the refusal's body holds the echo.
    const refusedDeal = await deal('Leak refused');
    const { runId: refusedRun } = await ok<{ runId: string }>(admin, 'workflows.start', {
      workflowId: W.refused,
      recordId: refusedDeal,
      commandId: newId(),
    });
    await runJobs();

    // 3. The webhook: an endpoint, its secret rotated, a call signed with the planted secret.
    const hook = await ok<{ id: string; secret: string }>(
      admin,
      'workflowHooks.create',
      { id: newId(), workflowId: W.incoming },
      true,
    );
    hookSecrets.push(hook.secret);
    const rotated = await ok<{ secret: string }>(
      admin,
      'workflowHooks.rotate',
      { id: hook.id },
      true,
    );
    hookSecrets.push(rotated.secret);
    expect(hookSecrets.every((s) => s.startsWith('whsec_'))).toBe(true);
    const body = JSON.stringify({ title: 'Incoming' });
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/hooks/${hook.id}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [SIGNATURE_HEADER]: signWebhookBody(rotated.secret, body, new Date()),
        },
        body,
      }),
    );
    answers.push({ where: `answer of the incoming call (${res.status})`, text: await res.text() });
    expect(res.status).toBe(202);
    await runJobs();
    await ok(admin, 'workflowHooks.list', { workflowId: W.incoming });

    // The answers that show the runs.
    const listed = await ok<{ items: { id: string; workflowId: string; status: string }[] }>(
      admin,
      'workflows.runs',
      {},
    );
    const incomingRun = listed.items.find((r) => r.workflowId === W.incoming);
    expect(
      Object.fromEntries(listed.items.map((r) => [r.workflowId, r.status])),
      JSON.stringify(listed.items),
    ).toEqual({ [W.main]: 'done', [W.refused]: 'failed', [W.incoming]: 'done' });
    for (const runId of [mainRun, refusedRun, incomingRun?.id]) {
      await ok(admin, 'workflows.runGet', { runId });
    }
    await ok(admin, 'workflows.list');
    for (const workflowId of Object.values(W)) await ok(admin, 'workflows.runs', { workflowId });
    await ok(admin, 'connections.calls', { id: CONN.basic });

    // The sinks of the database.
    const db: Sink[] = [];
    const keep = async (where: string, table: string, expr: string) => {
      const rows = await column(table, expr);
      db.push({ where, text: rows.join('\n') });
      return rows;
    };
    const vars = await keep('workflow_runs.vars', 'workflow_runs', 'x.vars');
    await keep('workflow_runs.input', 'workflow_runs', 'x.input');
    const outputs = await keep('workflow_step_runs.output', 'workflow_step_runs', 'x.output');
    const details = await keep(
      'workflow_step_runs.error_detail',
      'workflow_step_runs',
      'x.error_detail',
    );
    const calls = await keep('connector_calls rows', 'connector_calls', 'to_jsonb(x)');
    const audit = await keep('audit_log.detail', 'audit_log', 'x.detail');
    const outbox = await keep('outbox payloads', 'outbox', 'x.payload');
    const tables = await everyTenantRow();

    // The fake inbox: every message, as stored.
    const inbox = await Promise.all(
      (await readdir(inboxDir))
        .filter((n) => n.endsWith('.json'))
        .map((n) => readFile(join(inboxDir, n), 'utf8')),
    );

    // Each sink is live: the server got the credentials and answered them; the runs kept what
    // could be read of the answers, cleaned; the rows, mails and log lines are there.
    const auths = server.requests.map((r) => r.headers.authorization);
    expect(auths).toContain(`Basic ${BASIC}`);
    expect(auths).toContain(`Bearer ${TOKEN}`);
    expect(echo(`Basic ${BASIC}`, '/x').body).toContain(JSON.stringify(PASSWORD).slice(1, -1));
    expect(vars.join('\n')).toContain('[secret]');
    expect(outputs.join('\n')).toContain('[secret]');
    expect(details).toContain('http_403');
    expect(calls.length).toBeGreaterThanOrEqual(3);
    expect(audit.length).toBeGreaterThan(0);
    expect(outbox.length).toBeGreaterThan(0);
    expect(vars.join('\n')).not.toBe('');
    expect(await readFakeInbox(MAILBOX)).toHaveLength(2);
    expect(inbox.join('\n')).toContain('[secret]');
    expect(tables.find((t) => t.where === 'tenant.notifications')?.text).toContain(
      'workflow.notify',
    );
    console.error(CANARY);
    process.stdout.write(`${CANARY}\n`);
    expect(logLines.filter((line) => line.includes(CANARY))).toHaveLength(2);

    // The search.
    const all = [...connectionNeedles(), ...hookNeedles()];
    const sinks: Sink[] = [
      ...answers,
      ...db,
      ...tables,
      { where: 'fake inbox', text: inbox.join('\n') },
      { where: 'log lines', text: logLines.join('\n') },
    ];
    const hits = sinks.flatMap((s) =>
      foundIn(s.text, s.showsHookSecret ? connectionNeedles() : all).map(
        (label) => `${s.where}: ${label}`,
      ),
    );
    // The searched answers that show a hook secret do show it: the search would find it.
    const shown = answers.filter((a) => a.showsHookSecret);
    expect(shown).toHaveLength(2);
    for (const a of shown) expect(foundIn(a.text, hookNeedles()).length).toBeGreaterThan(0);

    process.stdout.write(`KW2 hits=${hits.length}\n`);
    expect(hits).toEqual([]);
  }, 90_000);
});
