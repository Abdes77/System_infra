// The ways out of the product, for the canary (autobuild/SPEC.md Q47.207, docs/design/part-47.md
// section 9): the world with one member's own fields in it, what counts as a mark of them, every
// way that answers or sends something of a record, and the procedures that answer none. A way runs
// as the caller it is given and hands back all it was answered and all it wrote; `faultsOf` judges
// it. What only says "nothing found" proves nothing, so a way also names the parts that must show
// an ordinary value of the same record (its control).

import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { endReportingPools, reportingStandInEnv, withConn } from '@erp/db/testing';
import type { RecordedRequest, TestReply, TestServer } from '@erp/egress/testing';
import { createTestEgress, startTestServer } from '@erp/egress/testing';
import { runJobsUntilIdle } from '@erp/jobs/testing';
import { MockLanguageModelV4 } from 'ai/test';
import { vi } from 'vitest';
import { pdfText } from '../../../blocks/test/print/pdfText.ts';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import {
  type MockStep,
  modelHooks,
  setMockFixtures,
  setModelStepListenerForTests,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import catalogue from '../../src/ai/block-catalogue.json' with { type: 'json' };
import { MemoryTestTransport } from '../../src/inbox/channels/test/transport.ts';
import { sendHooks } from '../../src/inbox/send/job.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { portalApp, signInAs, type TestApp, type TestSession } from '../../src/testing.ts';
import { newWebhookSecret } from '../../src/webhooks/sign.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { rootsOf } from '../connectors/needles.ts';
import { callTools } from '../inbox/ai/conversations.ts';
import { type Answer, callAs } from '../isolation/api.ts';
import { entryOf, portalEntryOf } from '../isolation/registry.ts';
import {
  APP_HOST,
  asTableOwner,
  createWorld,
  refresh,
  type Tenant,
  type World,
} from '../isolation/world.ts';
import { readXlsx } from '../reports/support.ts';
import { addEndpoint } from '../webhooks/support.ts';

const SEED = { userId: null, staffId: null, requestId: 'canary-seed' };
const hex = (n: number): string => newId().replaceAll('-', '').slice(-n);
const digits = (n: number): string =>
  Array.from({ length: n }, () => String(1 + Math.floor(Math.random() * 9))).join('');

// ---------- the world ----------

export interface OwnValue {
  type: string;
  fieldId: string;
  label: string;
  value: unknown;
}

export interface CanaryWorld {
  app: TestApp;
  world: World;
  a: Tenant;
  b: Tenant;
  /** In every text of the own fields and in nothing else. */
  mark: string;
  /** What gives an own field away: the forms of `mark`, the other values, the ids. */
  needles: string[];
  /** The twelve own values on `a.ids.recordId`. */
  own: OwnValue[];
  /** A field with a value on that record, taken away again. */
  removed: OwnValue;
  /** A value on a record that is gone. */
  lost: { recordId: string; fieldId: string; value: string };
  /** The ordinary text in the name of each tenant's record, by tenant id: the control. */
  plain: Record<string, string>;
  workflowId: string;
  /** Each tenant's webhook endpoint, by tenant id. */
  endpoints: Record<string, string>;
  outside: TestServer;
  sessions: { user: TestSession; colleague: TestSession; colleagueApp: TestSession };
  apiKey: { id: string; key: string };
}

/** A member of one of the two tenants, as the ways call the API for them. */
export type Who =
  | 'user'
  | 'colleague'
  | 'admin'
  | 'stranger'
  | 'stranger with their ids'
  | 'api key'
  | 'portal';

export interface Caller {
  who: Who;
  /** The tenant the caller works in. */
  home: Tenant;
  /** The tenant whose ids the caller sends. */
  of: Tenant;
  userId: string;
  email: string;
  session: { cookie: string };
  /** The procedures called so far. */
  called: Set<string>;
  /** All that was answered so far, also what a way hands back to nobody. */
  answers: Part[];
  call(path: string, input?: unknown): Promise<Answer>;
}

const good = <T>(path: string, answer: Answer): T => {
  if (answer.status !== 200) {
    throw new Error(`${path} answered ${answer.status} ${JSON.stringify(answer.data)}`);
  }
  return answer.data as T;
};

export function callerOf(w: CanaryWorld, who: Who): Caller {
  const { a, b, app, sessions } = w;
  const called = new Set<string>();
  const answers: Part[] = [];
  const kept = async (path: string, answer: Promise<Answer>): Promise<Answer> => {
    called.add(path);
    const got = await answer;
    answers.push(seen(`the answer of ${path}`, got));
    return got;
  };
  const member = (home: Tenant, of: Tenant, userId: string, email: string, cookie: string) => ({
    ...{ who, home, of, userId, email, called, answers },
    session: { cookie },
    call: (path: string, input?: unknown) =>
      kept(path, callAs(app, { host: home.ids.host, cookie }, path, input)),
  });
  if (who === 'user') return member(a, a, a.ids.spareId, a.spareEmail, sessions.user.cookie);
  if (who === 'colleague') {
    return member(a, a, a.ids.memberId, a.memberEmail, sessions.colleague.cookie);
  }
  if (who === 'admin') return member(a, a, a.ids.ownerId, a.ownerEmail, a.owner.cookie);
  if (who === 'stranger') return member(b, b, b.ids.ownerId, b.ownerEmail, b.owner.cookie);
  if (who === 'stranger with their ids') {
    return member(b, a, b.ids.ownerId, b.ownerEmail, b.owner.cookie);
  }
  const base = { who, home: a, of: a, userId: newId(), called, answers };
  if (who === 'portal') {
    const { cookie, email } = a.portal;
    return {
      ...{ ...base, email, session: { cookie } },
      call: (path, input) =>
        kept(path, portalApp().as({ cookie }, a.ids.portalHost).call(path, input)),
    };
  }
  return {
    ...{ ...base, email: '', session: { cookie: '' } },
    call(path, input) {
      const url = path.split('.').join('/');
      const sent = v1(app, a.ids.host, w.apiKey.key, url, input);
      return kept(
        path,
        sent.then(({ status, body }) => ({ status, data: body })),
      );
    },
  };
}

/** Calls a procedure with its input of the isolation suite, and `over` in place of what it has. */
export async function ask(
  c: Caller,
  path: string,
  over?: Readonly<Record<string, unknown>>,
): Promise<Answer> {
  const entry = c.who === 'portal' ? portalEntryOf(path) : entryOf(path);
  if (!entry) throw new Error(`no isolation input for ${path}`);
  await refresh(c.of);
  if (entry.prepare && c.home === c.of) {
    await entry.prepare((p, input) => c.call(p, input), c.of.ids);
    await refresh(c.of);
  }
  const input = entry.input(c.of.ids);
  return c.call(path, over ? { ...(input as object), ...over } : input);
}

/** The twelve types, each with a value of its own; a choice names its option by place. */
function ownThings(mark: string) {
  const number = `7${digits(11)}`;
  const minor = `6${digits(12)}`;
  const day = `2087-0${1 + Math.floor(Math.random() * 9)}-1${digits(1)}`;
  const at = `2091-1${1 + Math.floor(Math.random() * 2)}-1${digits(1)}`;
  const things: { type: string; value: unknown; options?: string[] }[] = [
    { type: 'text', value: `${mark} text` },
    { type: 'longText', value: `${mark} long\n${mark} text` },
    { type: 'number', value: Number(number) },
    { type: 'money', value: { amount: Number(minor), currency: 'SEK' } },
    { type: 'date', value: day },
    { type: 'dateTime', value: `${at}T03:47:00.000Z` },
    { type: 'boolean', value: true },
    { type: 'choice', value: 0, options: [`${mark} one`, `${mark} two`] },
    { type: 'multiChoice', value: [0, 1], options: [`${mark} red`, `${mark} blue`] },
    { type: 'email', value: `${mark}@own.example.test` },
    { type: 'phone', value: `+4687${digits(8)}` },
    { type: 'url', value: `https://own.example.test/${mark}` },
  ];
  const grouped = (text: string) =>
    [',', '.', ' ', '\u00a0', '\u202f', "'"].map((by) => text.replace(/\B(?=(\d{3})+$)/g, by));
  const major = minor.slice(0, -2);
  const written = (iso: string) => {
    const date = new Date(`${iso}T00:00:00Z`);
    const [year, month, d] = iso.split('-') as [string, string, string];
    const name = date.toLocaleString('en', { month: 'short', timeZone: 'UTC' });
    const long = date.toLocaleString('en', { month: 'long', timeZone: 'UTC' });
    return [
      iso,
      ...[name, long].flatMap((m) => [`${m} ${d}, ${year}`, `${d} ${m} ${year}`]),
      ...[`${d}/${month}/${year}`, `${month}/${d}/${year}`, `${d}.${month}.${year}`],
    ];
  };
  const needles = [
    ...[number, ...grouped(number)],
    ...[minor, `${major}.${minor.slice(-2)}`, `${major},${minor.slice(-2)}`, ...grouped(major)],
    ...[...written(day), ...written(at)],
    String(things.find((t) => t.type === 'phone')?.value).slice(1),
  ];
  return { things, needles };
}

const WORKFLOW_KEY = 'x_canary_workflow';
/** An address outside both tenants that their workflow writes to. */
const outsideAddress = (t: Tenant) => `canary.${t.sentinel}@outside.example.test`;

/** The same workflow in each tenant: a notice, a mail and an approval about the record. */
async function publishWorkflow(w: CanaryWorld, t: Tenant): Promise<void> {
  const [notify, email, approval] = [newId(), newId(), newId()];
  const { sharedTypeId, roleId } = w.world.shared;
  const people = { roles: [roleId] };
  const body = {
    name: { en: `${t.sentinel} canary workflow` },
    enabled: true,
    trigger: { kind: 'button', typeId: sharedTypeId },
    runAs: { kind: 'trigger' },
    start: notify,
    steps: [
      {
        ...{ id: notify, type: 'notify', to: people, title: { en: 'Look at {record}' } },
        ...{ body: { en: '{actor} asks you to look.' }, record: 'trigger', next: email },
      },
      {
        ...{ id: email, type: 'email', to: [{ formula: `"${outsideAddress(t)}"` }] },
        ...{ subject: { en: 'About {{ x_name }}' }, body: { en: 'It is {{ x_name }}.' } },
        next: approval,
      },
      {
        ...{ id: approval, type: 'approval', approvers: people, mode: 'any' },
        title: { en: 'Approve {record}' },
      },
    ],
  };
  const draft = await getDraft(t.db);
  const object = { id: w.workflowId, kind: 'workflow', key: WORKFLOW_KEY, body };
  const view = await applyDraftOps(t.db, SEED, {
    expectedRev: draft?.rev ?? 0,
    ops: [{ op: 'add', object } as never],
  });
  await publish(t.db, SEED, { baseVersion: view.baseVersion, expectedRev: view.rev });
}

const hookHost = (t: Tenant) => `hook.${t.sentinel}.example.test`;
const sourceHost = (t: Tenant) => `api.${t.sentinel}.example.test`;

/** One server stands for everything outside: it takes the webhooks and has the orders. */
async function openOutside(w: CanaryWorld): Promise<void> {
  const { a, b } = w;
  w.outside = await startTestServer((req): TestReply => {
    const t = req.headers.host?.includes(a.sentinel) ? a : b;
    const name = w.plain[t.ids.tenantId];
    return {
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items: [{ number: name, name }] }),
    };
  });
  const hosts = [a, b].flatMap((t) => [hookHost(t), sourceHost(t)]);
  const target = { address: '127.0.0.1', port: w.outside.port };
  setEgressForTests(
    createTestEgress({
      resolve: Object.fromEntries(hosts.map((h) => [h, ['127.0.0.1']])),
      allowAddresses: ['127.0.0.1'],
      connect: Object.fromEntries(hosts.map((h) => [h, target])),
    }),
  );
}

/** Runs what is due for the tenant, and no other one's. */
export const runJobs = (t: Tenant) =>
  runJobsUntilIdle({ tenantIds: [t.ids.tenantId], maxPasses: 1000 });

interface FieldAnswer {
  field: { id: string; options: { id: string; label: string }[] };
}

/** What both tenants have: the record's ordinary name, the workflow, the endpoint, a comment. */
async function seedTenantOf(w: CanaryWorld, t: Tenant, c: Caller): Promise<void> {
  const name = w.plain[t.ids.tenantId] as string;
  good('records.update', await ask(c, 'records.update', { values: { [t.ids.nameFieldId]: name } }));
  await publishWorkflow(w, t);
  const events = good<{ events: { topic: string }[] }>(
    'webhooks.events',
    await c.call('webhooks.events'),
  );
  w.endpoints[t.ids.tenantId] = await addEndpoint(t.db, {
    host: hookHost(t),
    events: events.events.map(({ topic }) => topic).filter((topic) => topic.startsWith('record.')),
    roleId: w.world.shared.roleId,
    secrets: { current: newWebhookSecret() },
  });
}

const INSTANT = ['comment.mention', 'workflow.notify', 'workflow.approval', 'report.ready'];

/** The own fields and own values of the user, all made through the API as the user makes them. */
async function seedOwn(w: CanaryWorld): Promise<void> {
  const user = callerOf(w, 'user');
  const { ids } = w.a;
  const { things, needles } = ownThings(w.mark);
  const make = async (typeId: string, type: string, label: string, options?: string[]) =>
    good<FieldAnswer>(
      'personal.fields.create',
      await user.call('personal.fields.create', {
        ...{ typeId, type, label, commandId: newId() },
        ...(options ? { options: options.map((text) => ({ label: text })) } : {}),
      }),
    ).field;
  const set = async (typeId: string, recordId: string, values: Record<string, unknown>) =>
    good(
      'personal.values.set',
      await user.call('personal.values.set', { typeId, recordId, values }),
    );
  const ofType = async (type: string, given: unknown, options?: string[]): Promise<OwnValue> => {
    const label = `${w.mark} label ${type}`;
    const field = await make(ids.sharedTypeId, type, label, options);
    const pick = (place: unknown) => field.options[Number(place)]?.id;
    const chosen = Array.isArray(given) ? given.map(pick) : pick(given);
    w.needles.push(field.id, ...field.options.map((option) => option.id));
    return { type, fieldId: field.id, label, value: options ? chosen : given };
  };
  w.needles.push(...needles);
  for (const { type, value, options } of things) w.own.push(await ofType(type, value, options));
  w.removed = await ofType('text', `${w.mark} removed`);
  await set(
    ids.sharedTypeId,
    ids.recordId,
    Object.fromEntries([...w.own, w.removed].map((own) => [own.fieldId, own.value])),
  );
  good(
    'personal.fields.remove',
    await user.call('personal.fields.remove', { id: w.removed.fieldId }),
  );

  // A value on a record that is gone, as the sweep notes it.
  const gone = good<{ id: string; version: number }>(
    'records.create',
    await ask(user, 'records.create'),
  );
  const first = w.own[0] as OwnValue;
  w.lost = { recordId: gone.id, fieldId: first.fieldId, value: `${w.mark} lost` };
  await set(ids.sharedTypeId, gone.id, { [first.fieldId]: w.lost.value });
  good(
    'records.remove',
    await ask(user, 'records.remove', { id: gone.id, expectedVersion: gone.version }),
  );
  await asTableOwner(
    ids.tenantId,
    `update tenant.personal_values set lost_since = now()
      where tenant_id = $1::uuid and record_id = $2::uuid`,
    [ids.tenantId, gone.id],
  );

  // The records other screens show: a conversation, a lead and a meeting.
  for (const [path, recordId] of [
    ['inbox.conversations.list', ids.inboxConversationId],
    ['inbox.leads.list', ids.inboxLeadId],
    ['schedule.bookings.upcoming', ids.scheduleBookingId],
  ] as const) {
    const answer = good<Record<string, { row?: TypedRow }[] | TypedRow[]>>(
      path,
      await ask(user, path),
    );
    const rows = Object.values(answer).find(Array.isArray) ?? [];
    const row = rows.map((r) => ('row' in r && r.row ? r.row : (r as TypedRow)))[0];
    if (!row) throw new Error(`${path} shows no record`);
    const field = await make(row.typeId, 'text', `${w.mark} label of ${path}`);
    w.needles.push(field.id);
    await set(row.typeId, recordId, { [field.id]: `${w.mark} on ${path}` });
  }
}
interface TypedRow {
  typeId: string;
}

/** The isolation suite's two tenants, with the canary in the first. */
export async function createCanaryWorld(app: TestApp): Promise<CanaryWorld> {
  const world = await createWorld(app);
  const { a, b } = world;
  const mark = `zq${hex(12)}`;
  const user = await signInAs(a.spareEmail, a.ids.host);
  const colleague = await signInAs(a.memberEmail, a.ids.host);
  // One after the other: a second code to an address takes the first one's place.
  const colleagueApp = await signInAs(a.memberEmail, APP_HOST);
  const w: CanaryWorld = {
    ...{ app, world, a, b, mark, needles: rootsOf(mark), own: [], endpoints: {} },
    ...{ removed: undefined as never, lost: undefined as never, outside: undefined as never },
    plain: { [a.ids.tenantId]: `plaina${hex(12)}`, [b.ids.tenantId]: `plainb${hex(12)}` },
    workflowId: newId(),
    sessions: { user, colleague, colleagueApp },
    apiKey: await keyFor(a.ids, world.shared.roleId),
  };
  await openOutside(w);
  const [asUser, asColleague] = [callerOf(w, 'user'), callerOf(w, 'colleague')];
  const [asAdmin, asStranger] = [callerOf(w, 'admin'), callerOf(w, 'stranger')];
  await seedTenantOf(w, a, asUser);
  await seedTenantOf(w, b, asStranger);
  await seedOwn(w);
  for (const c of [asUser, asColleague, asAdmin, asStranger]) {
    const kinds = INSTANT.map((key) => ({ key, email: 'instant' }));
    good('notifications.prefsSet', await c.call('notifications.prefsSet', { kinds }));
  }
  // The colleague has own fields too: that is what they find where the user's are not.
  good(
    'personal.fields.create',
    await asColleague.call('personal.fields.create', {
      ...{ typeId: a.ids.sharedTypeId, type: 'text', commandId: newId() },
      label: `${a.sentinel} own field`,
    }),
  );
  await Promise.all([runJobs(a), runJobs(b)]);
  return w;
}

// ---------- the judgement ----------

/** One thing a way was answered or wrote. */
export interface Part {
  what: string;
  text: string;
  /** What the part must hold, or it did not look; none for a part that only must hold no mark. */
  control?: string;
  /** The call is refused to this caller, or is to some; without it a refusal is a fault. */
  refused?: 'always' | 'perhaps';
}

/** What of the needles the text holds, each with a little of what stands around it. */
export function marksIn(w: Pick<CanaryWorld, 'needles'>, text: string): string[] {
  const lower = text.toLowerCase();
  return w.needles.flatMap((needle) => {
    const at = lower.indexOf(needle.toLowerCase());
    return at < 0 ? [] : [`${needle} in "${text.slice(Math.max(0, at - 60), at + 80)}"`];
  });
}

/** How the text of a refused call begins. */
const REFUSAL = /^\{"status":[45]/;

/**
 * What is wrong with what a caller got: a mark, a part without its control, a call that was
 * refused and should not be, no control at all.
 */
export function faultsOf(
  w: Pick<CanaryWorld, 'needles'>,
  { who, parts }: { who: Who; parts: readonly Part[] },
): string[] {
  const found = parts.flatMap(({ what, text, control, refused }) => [
    ...marksIn(w, text).map((mark) => `${who}: ${what}: holds ${mark}`),
    ...(control === undefined || text.includes(control)
      ? []
      : [`${who}: ${what}: does not show ${control}: ${text.slice(0, 1200)}`]),
    ...(refused === undefined && REFUSAL.test(text)
      ? [`${who}: ${what}: was refused: ${text.slice(0, 1200)}`]
      : []),
    ...(refused === 'always' && !REFUSAL.test(text) ? [`${who}: ${what}: was not refused`] : []),
  ]);
  if (parts.every(({ control }) => control === undefined)) {
    found.push(`${who}: no part of the way has a control`);
  }
  return found;
}

/**
 * What is wrong with what another tenant got for the ids of the user's tenant: a mark, or an
 * ordinary value. That the same calls do answer is the case of the same way with their own ids.
 */
export function faultsAcross(w: CanaryWorld, parts: readonly Part[]): string[] {
  const plain = w.plain[w.a.ids.tenantId] as string;
  return parts.flatMap(({ what, text }) => [
    ...marksIn(w, text).map((mark) => `another tenant: ${what}: holds ${mark}`),
    ...(text.includes(plain) ? [`another tenant: ${what}: holds the ordinary value`] : []),
  ]);
}

// ---------- the ways ----------

export interface Way {
  name: string;
  /** The procedures the way runs; the test fails when it does not call one. */
  paths: readonly string[];
  /** Who runs it; `EVERYBODY` when absent. */
  who?: readonly Who[];
  run(w: CanaryWorld, c: Caller): Promise<Part[]>;
}

export const EVERYBODY: readonly Who[] = [
  ...(['user', 'colleague', 'admin', 'stranger', 'stranger with their ids'] as const),
];
const WITH_KEY: readonly Who[] = [...EVERYBODY, 'api key'];
/** Everybody but the user, who is answered their own there. */
const OTHERS: readonly Who[] = EVERYBODY.filter((who) => who !== 'user');
/** Those of the two who read it in the user's tenant: the way changes a row once for each. */
const DESK: readonly Who[] = ['colleague', 'admin'];

const textOf = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value ?? null);
const seen = (what: string, value: unknown): Part => ({ what, text: textOf(value) });
const shows = (what: string, value: unknown, control: string): Part => ({
  ...seen(what, value),
  control,
});
/** A call that must be refused, and whose refusal must say nothing. */
const denied = (what: string, value: unknown): Part => ({
  ...seen(what, value),
  refused: 'always',
});
const plainOf = (w: CanaryWorld, c: Caller): string => w.plain[c.home.ids.tenantId] as string;

/** Bytes as text: a workbook's cells, a PDF's words, anything else as UTF-8. */
function fileText(bytes: Uint8Array): string {
  const start = Buffer.from(bytes.subarray(0, 4)).toString('latin1');
  if (start.startsWith('PK')) {
    return readXlsx(bytes)
      .sheets.flatMap(({ name, rows }) => [
        name,
        ...[...rows.values()].map((row) => [...row.values()].map((cell) => cell.v).join('\t')),
      ])
      .join('\n');
  }
  return start === '%PDF' ? pdfText(Buffer.from(bytes)) : Buffer.from(bytes).toString('utf8');
}

/** The pages the renderer was given while `run` ran, as text. */
async function pagesDuring(run: () => Promise<unknown>): Promise<string> {
  const before = readFakePdfs().length;
  await run();
  return readFakePdfs()
    .slice(before)
    .flatMap((doc) => [doc.html, doc.headerHtml ?? '', doc.footerHtml ?? ''])
    .join('\n');
}

/** The stored file of an output of the caller's tenant, as text; empty when it was not made. */
async function outputText(c: Caller, outputId: string): Promise<string> {
  const row = await readOutput(c.home.db, outputId);
  if (!row?.fileId) return '';
  const { tenantId } = c.home.ids;
  const bytes = await objectStore()?.read({ tenantId, fileId: row.fileId });
  if (!bytes) return '';
  return fileText(bytes);
}

const mailsTo = async (address: string, since: number): Promise<string> =>
  JSON.stringify(await readFakeInboxSince(address, since));

/** What was sent outside to the host since the server had `from` requests. */
const sentOutside = (w: CanaryWorld, host: string, from: number): string =>
  w.outside.requests
    .slice(from)
    .filter((req: RecordedRequest) => req.headers.host === host)
    .map((req) => `${req.url}\n${JSON.stringify(req.headers)}\n${req.body}`)
    .join('\n');

/** Runs `run` and answers all the model was given and said meanwhile. */
async function heardByModel(run: () => Promise<unknown>): Promise<string> {
  const heard: unknown[] = [];
  setModelTurnListenerForTests((input, turn) => {
    heard.push(input.system, input.messages, Object.keys(input.tools), turn.text, turn.toolCalls);
  });
  setModelStepListenerForTests((turn, prompt) => heard.push(prompt, turn.text, turn.toolCalls));
  try {
    await run();
  } finally {
    setModelTurnListenerForTests(null);
    setModelStepListenerForTests(null);
  }
  return JSON.stringify(heard);
}

/** The answer's value at the path `id`, or an id that is nobody's. */
const idIn = (answer: Answer, key = 'id'): string => {
  const value = (answer.data as Record<string, unknown> | null)?.[key];
  return typeof value === 'string' ? value : newId();
};

/** Every filter of the audit list, and none. */
export function auditFilters(c: Caller): Record<string, string | boolean>[] {
  const from = new Date(Date.now() - 86_400_000).toISOString();
  const to = new Date(Date.now() + 3_600_000).toISOString();
  return [
    {},
    { actorUserId: c.of.ids.spareId },
    { action: 'personal.changed' },
    { action: 'record.update' },
    { objectKind: 'personal' },
    { objectKind: 'record' },
    { staffOnly: true },
    { from, to },
  ];
}

interface AuditItem {
  id: string;
  action: string;
}
/** Every row `audit.list` answers for the filter, `limit` a page; a page but the last is whole. */
export async function auditRows(
  c: Caller,
  filter: Readonly<Record<string, unknown>>,
  limit = 100,
): Promise<AuditItem[]> {
  const rows: AuditItem[] = [];
  let cursor: string | null = null;
  do {
    const input = { ...filter, limit, ...(cursor ? { cursor } : {}) };
    const page: { items: AuditItem[]; nextCursor: string | null } = good(
      'audit.list',
      await c.call('audit.list', input),
    );
    if (page.nextCursor !== null && page.items.length !== limit) {
      throw new Error(`audit.list: a page of ${page.items.length} rows before the last one`);
    }
    rows.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return rows;
}
/** The file of the audit export for the filter. */
export async function auditFile(
  w: CanaryWorld,
  c: Caller,
  format: 'csv' | 'jsonl',
  filter: Readonly<Record<string, unknown>>,
): Promise<string> {
  const query = new URLSearchParams({
    from: new Date(Date.now() - 86_400_000).toISOString(),
    to: new Date(Date.now() + 3_600_000).toISOString(),
    format,
    ...Object.fromEntries(Object.entries(filter).map(([key, value]) => [key, String(value)])),
  });
  const { host } = c.home.ids;
  const res = await w.app.as(c.session, host).get(`/api/audit/export?${query}`);
  if (res.status !== 200) throw new Error(`the audit export answered ${res.status}`);
  return res.text();
}

const block = (type: string, settings: Record<string, unknown>) => ({
  id: newId(),
  type,
  v: catalogue.find((entry) => entry.type === type)?.version ?? 1,
  settings,
});
/** A screen with the records of the shared type and the one record. */
const screenOf = (c: Caller) => ({
  format: 1,
  title: 'Canary screen',
  root: {
    ...block('text', { text: { en: 'Overview' } }),
    children: [
      block('list', {
        typeId: c.of.ids.sharedTypeId,
        columns: [{ field: c.of.ids.nameFieldId }],
      }),
      block('detail', {
        typeId: c.of.ids.sharedTypeId,
        recordId: { value: c.of.ids.recordId },
        sections: [{ fields: [c.of.ids.nameFieldId] }],
      }),
    ],
  },
});

/** Asks each path with its isolation input; the text of all answers. */
const askAll = async (c: Caller, paths: readonly string[]): Promise<Part[]> => {
  const parts: Part[] = [];
  for (const path of paths) parts.push(seen(path, await ask(c, path)));
  return parts;
};
/** The same, and each answer shows `control`. */
const showAll = async (c: Caller, paths: readonly string[], control: string): Promise<Part[]> =>
  (await askAll(c, paths)).map((part) => ({ ...part, control }));

const NAME_OF = (c: Caller) => c.of.ids.nameFieldId;

export const WAYS: readonly Way[] = [
  {
    name: 'the list',
    paths: ['records.list'],
    who: WITH_KEY,
    run: async (w, c) => {
      const sort = [{ field: NAME_OF(c), dir: 'asc' }];
      return [
        shows('a page', await ask(c, 'records.list'), plainOf(w, c)),
        shows('sorted', await ask(c, 'records.list', { sort }), plainOf(w, c)),
      ];
    },
  },
  {
    name: 'one record',
    paths: ['records.get', 'records.computed', 'records.uniqueStatus'],
    who: WITH_KEY,
    run: async (w, c) => [
      shows('records.get', await ask(c, 'records.get'), plainOf(w, c)),
      // No part of the public API.
      ...(c.who === 'api key' ? [] : await askAll(c, ['records.computed', 'records.uniqueStatus'])),
    ],
  },
  {
    name: 'labels',
    paths: ['records.labels'],
    who: WITH_KEY,
    run: (w, c) => showAll(c, ['records.labels'], plainOf(w, c)),
  },
  {
    name: 'totals',
    paths: ['records.totals'],
    who: WITH_KEY,
    run: async (w, c) => {
      const groupBy = { field: NAME_OF(c) };
      return [shows('by name', await ask(c, 'records.totals', { groupBy }), plainOf(w, c))];
    },
  },
  {
    name: 'the history',
    paths: ['records.history'],
    run: (w, c) => showAll(c, ['records.history'], plainOf(w, c)),
  },
  {
    name: 'the search',
    paths: ['records.search'],
    who: WITH_KEY,
    run: async (w, c) => {
      const query = w.plain[c.home.ids.tenantId];
      return [
        shows('by the name', await ask(c, 'records.search', { query }), plainOf(w, c)),
        // Somebody who guessed a word of it finds no record by it.
        seen('by an own word', await ask(c, 'records.search', { query: w.mark.slice(0, 6) })),
      ];
    },
  },
  {
    name: 'a change of the record',
    paths: ['records.create', 'records.update', 'records.remove'],
    who: WITH_KEY,
    run: async (w, c) => {
      const values = { [NAME_OF(c)]: `${plainOf(w, c)} made` };
      const made = await ask(c, 'records.create', { values });
      const change = { values: { [c.of.ids.uniqueFieldId]: `code ${hex(10)}` } };
      return [
        shows('created', made, plainOf(w, c)),
        shows('changed', await ask(c, 'records.update', change), plainOf(w, c)),
        seen('removed', await ask(c, 'records.remove', { id: idIn(made), expectedVersion: 1 })),
      ];
    },
  },
  {
    name: 'the CSV export',
    paths: ['records.exportCsv'],
    run: (w, c) => showAll(c, ['records.exportCsv'], plainOf(w, c)),
  },
  {
    name: 'an import, its preview and its result',
    paths: ['records.importCsv', 'records.importStart', 'records.importStatus'],
    run: async (w, c) => {
      const name = `${plainOf(w, c)} imported ${hex(6)}`;
      const csv = `x_name\r\n${name}\r\n`;
      const typeId = c.of.ids.sharedTypeId;
      const preview = await c.call('records.importCsv', {
        ...{ typeId, mode: 'create', dryRun: true, csv },
      });
      const started = await c.call('records.importStart', { typeId, mode: 'create', csv });
      await runJobs(c.home);
      const importId = idIn(started, 'importId');
      const query = name.split(' ').at(-1);
      return [
        shows('the preview', preview, '"rows":1'),
        seen('the start', started),
        seen('the result', await c.call('records.importStatus', { importId })),
        shows('the new record', await ask(c, 'records.search', { query }), name),
      ];
    },
  },
  {
    name: 'a report as PDF and as a workbook',
    paths: ['reports.export', 'print.outputGet', 'print.outputDownload', 'print.outputList'],
    run: async (w, c) => {
      const parts: Part[] = [];
      for (const format of ['pdf', 'xlsx']) {
        const asked = await ask(c, 'reports.export', { format });
        const outputId = idIn(asked, 'outputId');
        const pages = await pagesDuring(() => runJobs(c.home));
        if (format === 'pdf') parts.push(shows('the pages', pages, plainOf(w, c)));
        const file = await outputText(c, outputId);
        parts.push(
          format === 'pdf' ? seen('the PDF', file) : shows('the workbook', file, plainOf(w, c)),
          seen(`${format} asked`, asked),
          shows(`${format} made`, await c.call('print.outputGet', { outputId }), '"state":"done"'),
          seen(`${format} link`, await c.call('print.outputDownload', { outputId })),
        );
      }
      return [...parts, seen('the list', await c.call('print.outputList', { limit: 20 }))];
    },
  },
  {
    name: 'a print, its PDF and its mail',
    paths: [
      ...['print.templates', 'print.preview', 'print.render', 'print.emailPreview'],
      'print.outputAttach',
    ],
    run: async (w, c) => {
      let asked: Answer = { status: 0, data: null };
      const pages = await pagesDuring(async () => {
        asked = await ask(c, 'print.render');
        await runJobs(c.home);
      });
      const outputId = idIn(asked, 'outputId');
      return [
        shows('the preview', await ask(c, 'print.preview'), plainOf(w, c)),
        shows('the mail', await ask(c, 'print.emailPreview'), plainOf(w, c)),
        shows('the pages', pages, plainOf(w, c)),
        shows('the PDF', await outputText(c, outputId), plainOf(w, c)),
        seen('the templates', await ask(c, 'print.templates')),
        shows('attached', await ask(c, 'print.outputAttach', { outputId }), plainOf(w, c)),
      ];
    },
  },
  {
    name: 'the change feed',
    paths: ['changes.since'],
    run: async (w, c) => {
      const start = await c.call('changes.since', { cursor: null });
      await ask(c, 'records.update', {
        values: { [c.of.ids.uniqueFieldId]: `code ${hex(10)}` },
      });
      // The user's own change is in the feed too, and says nothing but that it is theirs.
      const own = w.own[0] as OwnValue;
      await callerOf(w, 'user').call('personal.values.set', {
        ...{ typeId: w.a.ids.sharedTypeId, recordId: w.a.ids.recordId },
        values: { [own.fieldId]: own.value },
      });
      const cursor = idIn(start, 'cursor');
      const next = await feedWith(c, cursor, c.of.ids.recordId);
      return [seen('the start', start), shows('what changed', next, c.home.ids.recordId)];
    },
  },
  {
    name: 'what a webhook sends',
    paths: ['webhooks.deliveries', 'webhooks.redeliver', 'webhooks.test', 'webhooks.resume'],
    who: [...OTHERS, 'user'],
    run: async (w, c) => {
      const from = w.outside.requests.length;
      const endpointId = w.endpoints[c.of.ids.tenantId] as string;
      const values = { [c.of.ids.uniqueFieldId]: `code ${hex(10)}` };
      await ask(c, 'records.update', { values });
      await runJobs(c.home);
      const sent = sentOutside(w, hookHost(c.home), from);
      const again = w.outside.requests.length;
      const list = await c.call('webhooks.deliveries', { endpointId, limit: 20 });
      const [last] = (list.data as { items?: { id: string }[] }).items ?? [];
      await c.call('webhooks.redeliver', { deliveryId: last?.id ?? newId() });
      await c.call('webhooks.test', { id: endpointId });
      await c.call('webhooks.resume', { id: endpointId });
      await runJobs(c.home);
      return [
        shows('sent', sent, plainOf(w, c)),
        seen('the deliveries', list),
        shows('sent again', sentOutside(w, hookHost(c.home), again), plainOf(w, c)),
      ];
    },
  },
  {
    name: 'the audit list and its export, with every filter',
    paths: ['audit.list'],
    run: async (w, c) => {
      const parts: Part[] = [];
      for (const filter of auditFilters(c)) {
        const what = JSON.stringify(filter);
        const all = Object.keys(filter).length === 0;
        const control = all ? { control: c.home.ids.recordId } : {};
        parts.push({ ...seen(`the list ${what}`, await auditRows(c, filter)), ...control });
        for (const format of ['csv', 'jsonl'] as const) {
          const file = await auditFile(w, c, format, filter);
          parts.push({ ...seen(`the ${format} ${what}`, file), ...control });
        }
      }
      return parts;
    },
  },
  {
    name: 'comments',
    paths: ['comments.list', 'comments.create', 'comments.edit'],
    run: async (w, c) => {
      const body = `${plainOf(w, c)} said`;
      const made = await ask(c, 'comments.create', { body });
      const { entry } = made.data as { entry?: { id: string } };
      const edit = { id: entry?.id ?? newId(), body: `${body} again` };
      return [
        shows('written', made, body),
        shows('changed', await c.call('comments.edit', edit), body),
        shows('the list', await ask(c, 'comments.list'), body),
      ];
    },
  },
  {
    name: 'notices and their mails',
    paths: ['notifications.list', 'emailLog.list'],
    run: async (w, c) => {
      const since = Date.now();
      // Somebody else writes to the caller about the record.
      const other = callerOf(w, c.home === w.b ? 'stranger' : c.who === 'user' ? 'admin' : 'user');
      const session =
        c.home === w.b ? { ...other, call: callOfDual(w) } : (other as Pick<Caller, 'call'>);
      good(
        'comments.create',
        await session.call('comments.create', {
          ...{ typeId: c.home.ids.sharedTypeId, recordId: c.home.ids.recordId },
          body: `${plainOf(w, c)} for @[${c.userId}]`,
        }),
      );
      await runJobs(c.home);
      return [
        shows('the notices', await c.call('notifications.list', {}), plainOf(w, c)),
        shows('the mails', await mailsTo(c.email, since), plainOf(w, c)),
        seen('the log of mails', await ask(c, 'emailLog.list')),
      ];
    },
  },
  {
    name: 'the copy on a device',
    paths: ['device.open', 'offline.policy'],
    run: async (w, c) => {
      const shown = [shows('device.open', await ask(c, 'device.open'), c.home.ids.sharedTypeId)];
      // What the device then keeps are rows of the list.
      const rows = await ask(c, 'records.list', { limit: 200 });
      return [
        ...shown,
        shows('the rows', rows, plainOf(w, c)),
        ...(await askAll(c, ['offline.policy'])),
      ];
    },
  },
  {
    name: 'the answer to a device that was offline',
    paths: ['offline.enroll', 'offline.check'],
    run: async (w, c) => {
      const enrolled = await c.call('offline.enroll', { label: 'Canary device' });
      const { sharedTypeId: typeId, recordId: id } = c.of.ids;
      const checked = await c.call('offline.check', {
        deviceId: idIn(enrolled, 'deviceId'),
        items: [{ typeId, id, version: 0 }],
      });
      return [seen('enrolled', enrolled), shows('what changed', checked, plainOf(w, c))];
    },
  },
  {
    name: 'a workflow the caller starts, its notices, its mails and its approval',
    paths: [
      ...['workflows.start', 'workflows.runGet', 'workflows.runs', 'workflows.list'],
      ...['approvals.list', 'approvals.get', 'approvals.decide'],
    ],
    run: async (w, c) => {
      const since = Date.now();
      const { workflowId } = w;
      const started = await ask(c, 'workflows.start', { workflowId });
      await runJobs(c.home);
      const run = await c.call('workflows.runGet', { runId: idIn(started, 'runId') });
      const open = await c.call('approvals.list', { filter: 'open' });
      const items = (open.data as { items?: { id: string; record: unknown }[] }).items ?? [];
      const id = items.find((item) => textOf(item).includes(plainOf(w, c)))?.id ?? newId();
      const approval = await c.call('approvals.get', { id });
      const decided = await c.call('approvals.decide', {
        ...{ id, decision: 'approve', commandId: newId() },
      });
      await runJobs(c.home);
      return [
        seen('started', started),
        shows('the run', run, plainOf(w, c)),
        shows('the runs', await c.call('workflows.runs', { workflowId }), plainOf(w, c)),
        shows('the approvals', open, plainOf(w, c)),
        shows('the approval', approval, plainOf(w, c)),
        seen('the decision', decided),
        seen('the workflows', await c.call('workflows.list')),
        shows('the notices', await c.call('notifications.list', {}), plainOf(w, c)),
        shows('the mails', await mailsTo(c.email, since), plainOf(w, c)),
        shows('the mail outside', await mailsTo(outsideAddress(c.home), since), plainOf(w, c)),
      ];
    },
  },
  {
    name: 'the reporting copy',
    paths: ['records.exportCsv', 'records.totals', 'reports.export'],
    run: async (w, c) => {
      const name = `erp_rep_canary_${hex(12)}`;
      for (const [key, value] of Object.entries(reportingStandInEnv('main', name))) {
        vi.stubEnv(key, value);
      }
      try {
        const groupBy = { field: NAME_OF(c) };
        const csv = await ask(c, 'records.exportCsv');
        const totals = await ask(c, 'records.totals', { groupBy, fresh: true });
        const outputId = idIn(await ask(c, 'reports.export'), 'outputId');
        await runJobs(c.home);
        // The pool of the copy has its connection: the reads above did not fall back.
        const open = await withConn('migrator', 'tenant', (conn) =>
          conn.query('select application_name from pg_stat_activity where application_name = $1', [
            name,
          ]),
        );
        return [
          shows('the CSV', csv, plainOf(w, c)),
          shows('the totals', totals, plainOf(w, c)),
          shows('the workbook', await outputText(c, outputId), plainOf(w, c)),
          shows('the connections of the copy', open, name),
        ];
      } finally {
        vi.unstubAllEnvs();
        await endReportingPools();
      }
    },
  },
  {
    name: 'data sources and what they ask outside',
    paths: ['dataSources.rows', 'importSchedules.preview'],
    run: async (w, c) => {
      const from = w.outside.requests.length;
      const rows = await ask(c, 'dataSources.rows');
      const preview = await ask(c, 'importSchedules.preview');
      const sent = sentOutside(w, sourceHost(c.home), from);
      return [
        shows('the rows', rows, plainOf(w, c)),
        shows('the preview', preview, plainOf(w, c)),
        shows('what was asked', sent, sourceHost(c.home)),
      ];
    },
  },
  {
    name: 'the AI chat: what the model is given, each tool and the answer',
    paths: [
      ...['ai.ask', 'ai.converse', 'ai.conversationGet', 'ai.conversationList'],
      ...['ai.actionConfirm', 'aiBuilder.propose'],
    ],
    run: async (w, c) => {
      const { sharedTypeId: typeId, recordId, uniqueFieldId } = c.of.ids;
      await refresh(c.of);
      const text = `canary question ${hex(12)}`;
      const tool = (name: string, input: unknown): MockStep => ({ toolCalls: [{ name, input }] });
      const values = { [uniqueFieldId]: `code ${hex(10)}` };
      const expectedVersion = c.of.ids.recordVersion;
      const groupBy = { field: NAME_OF(c) };
      const look = [
        tool('describe_schema', {}),
        tool('list_records', { typeId, limit: 20 }),
        tool('totals', { typeId, groupBy, measures: [{ fn: 'count' }] }),
      ];
      const propose = [
        tool('list_workflows', {}),
        tool('propose_update', { typeId, id: recordId, expectedVersion, values }),
      ];
      setMockFixtures([
        { match: `${text} once`, steps: [...look, { text: 'Looked.' }] },
        { match: text, steps: [...look, ...propose, { text: 'Looked and proposed.' }] },
        // The builder's question of the isolation inputs: the model asks for the draft.
        {
          match: 'Add a short welcome text',
          steps: [tool('describe_draft', {}), { text: 'Read the draft.' }],
        },
      ]);
      const parts: Part[] = [];
      try {
        const messages = [{ role: 'user', content: `${text} once` }];
        const asked = await heardByModel(async () => {
          parts.push(seen('the answer', await c.call('ai.ask', { messages })));
        });
        let said: Answer = { status: 0, data: null };
        const conversed = await heardByModel(async () => {
          said = await c.call('ai.converse', { conversationId: null, messageId: newId(), text });
        });
        const id = idIn(said, 'conversationId');
        const proposalId = /"proposalId":"([^"]+)"/.exec(textOf(said))?.[1] ?? newId();
        const built = await heardByModel(async () => {
          parts.push(seen('the builder', await ask(c, 'aiBuilder.propose')));
        });
        parts.push(
          shows('the model, once', asked, plainOf(w, c)),
          shows('the model, in a conversation', conversed, plainOf(w, c)),
          shows('the model of the builder', built, c.home.sentinel),
          seen('the conversation', said),
          seen('the stored one', await c.call('ai.conversationGet', { id })),
          seen('the conversations', await c.call('ai.conversationList', {})),
          shows(
            'the proposal confirmed',
            await c.call('ai.actionConfirm', { proposalId }),
            c.home.ids.recordId,
          ),
        );
      } finally {
        setMockFixtures([]);
      }
      return parts;
    },
  },
  {
    name: 'the configuration of others',
    paths: ['config.resolved'],
    who: OTHERS,
    run: async (_w, c) => [
      shows('config.resolved', await c.call('config.resolved'), `${c.home.sentinel} page`),
    ],
  },
  {
    name: 'me and the counts of the frame',
    paths: ['me.get'],
    run: async (w, c) => [shows('me.get', await c.call('me.get'), w.world.shared.roleId)],
  },
  {
    name: 'the member page',
    paths: [
      ...['members.list', 'people.list', 'access.explain', 'org.membershipGet'],
      ...['org.unitsList', 'org.groupsList', 'staffAccess.list'],
    ],
    run: async (_w, c) => [
      shows('members.list', await c.call('members.list'), c.home.spareEmail),
      shows(
        'people.list',
        await c.call('people.list', { ids: [c.home.ids.spareId, c.of.ids.spareId] }),
        c.home.ids.spareId,
      ),
      shows(
        'access.explain',
        await ask(c, 'access.explain', { userId: c.of.ids.spareId }),
        c.home.ids.nameFieldId,
      ),
      seen('org.membershipGet', await c.call('org.membershipGet', { userId: c.of.ids.spareId })),
      ...(await askAll(c, ['org.unitsList', 'org.groupsList'])),
      // Its isolation input starts behind the only visit there is, and would answer none.
      shows(
        'the visits of staff',
        await c.call('staffAccess.list', {}),
        `${c.home.sentinel} staff`,
      ),
    ],
  },
  {
    name: 'the own fields and own values of somebody else',
    paths: [
      ...['personal.fields.list', 'personal.fields.create', 'personal.fields.update'],
      ...['personal.fields.remove', 'personal.fields.restore'],
      ...['personal.values.get', 'personal.values.set'],
    ],
    who: OTHERS,
    run: async (w, c) => {
      const { sharedTypeId: typeId, recordId } = c.of.ids;
      const [first] = w.own as [OwnValue];
      const field = { id: first.fieldId };
      const label = `${c.home.sentinel} own field ${hex(6)}`;
      const own = { typeId: c.home.ids.sharedTypeId, type: 'text', label, commandId: newId() };
      return [
        shows('made', await c.call('personal.fields.create', own), label),
        shows('the fields', await c.call('personal.fields.list', {}), label),
        seen('the values', await c.call('personal.values.get', { typeId, recordIds: [recordId] })),
        denied('renamed', await c.call('personal.fields.update', { ...field, label })),
        denied('taken away', await c.call('personal.fields.remove', field)),
        denied('given back', await c.call('personal.fields.restore', { id: w.removed.fieldId })),
        denied(
          'written',
          await c.call('personal.values.set', {
            ...{ typeId, recordId, values: { [first.fieldId]: 'somebody else' } },
          }),
        ),
      ];
    },
  },
  {
    name: 'the API key',
    paths: ['publicApi.schema', 'publicApi.self'],
    who: ['api key'],
    run: async (w, c) => [
      shows('the schema', await c.call('publicApi.schema'), c.home.ids.sharedTypeId),
      shows('the key', await c.call('publicApi.self'), w.apiKey.id),
      // No key reaches the own fields, under any name.
      ...(await Promise.all(
        ['personal.fields.list', 'personal.values.get', 'config.resolved'].map(async (path) =>
          denied(path, await c.call(path, {})),
        ),
      )),
    ],
  },
  {
    name: 'a shared screen, as a link and as a copy by mail',
    paths: ['screens.check', 'screens.share', 'screens.sharedGet', 'screens.sharedList'],
    run: async (w, c) => {
      const since = Date.now();
      const screen = screenOf(c);
      const guest = `guest.${hex(10)}@outside.example.test`;
      const link = await c.call('screens.share', {
        ...{ screen, title: plainOf(w, c), to: 'link', kind: 'link', commandId: newId() },
      });
      // Somebody else of the workspace opens it.
      const reader = c.who === 'user' ? callerOf(w, 'colleague') : c;
      let copy: Answer = { status: 0, data: null };
      const pages = await pagesDuring(async () => {
        copy = await c.call('screens.share', {
          ...{ screen, title: plainOf(w, c), to: 'email', kind: 'copy', emails: [guest] },
          commandId: newId(),
        });
        await runJobs(c.home);
      });
      return [
        shows('checked', await c.call('screens.check', { screen }), c.home.ids.nameFieldId),
        seen('the link', link),
        shows('opened', await reader.call('screens.sharedGet', { id: idIn(link) }), plainOf(w, c)),
        shows('the list', await c.call('screens.sharedList', { limit: 50 }), plainOf(w, c)),
        seen('the copy', copy),
        shows('the pages of the copy', pages, plainOf(w, c)),
        shows('the mail of the copy', await mailsTo(guest, since), guest),
      ];
    },
  },
  {
    name: 'the files of the record',
    paths: ['files.info', 'files.download', 'files.pending'],
    run: async (_w, c) => [
      shows('files.info', await ask(c, 'files.info'), c.home.ids.attachmentFileId),
      shows('files.download', await ask(c, 'files.download'), '"url"'),
      ...(await askAll(c, ['files.pending'])),
    ],
  },
  {
    name: 'the customer portal',
    paths: [
      ...['portal.me', 'portal.config', 'portal.linkOpen', 'portal.profileSet'],
      ...['portal.records.list', 'portal.records.get', 'portal.records.totals'],
      ...['portal.records.labels', 'portal.records.computed', 'portal.records.create'],
      ...['portal.records.update', 'portal.records.remove'],
      ...['portal.files.info', 'portal.files.download'],
    ],
    who: ['portal'],
    run: async (w, c) => {
      const name = { values: { [NAME_OF(c)]: plainOf(w, c) } };
      const paths = ['list', 'get', 'totals', 'labels'];
      const byLink = portalApp().asLink(c.home.portalLink.token, c.home.ids.portalHost);
      return [
        shows('changed', await ask(c, 'portal.records.update', name), plainOf(w, c)),
        ...(await showAll(
          c,
          paths.map((path) => `portal.records.${path}`),
          plainOf(w, c),
        )),
        ...(await askAll(c, [
          ...['portal.me', 'portal.config', 'portal.profileSet'],
          ...['portal.records.computed', 'portal.records.create', 'portal.records.remove'],
          ...['portal.files.info', 'portal.files.download'],
        ])),
        // Who is signed in has no link; who has one opens it.
        denied('no link', await ask(c, 'portal.linkOpen')),
        seen('a link', await byLink.call('portal.linkOpen')),
        seen('the pages of a link', await byLink.call('portal.config')),
      ];
    },
  },
  {
    name: 'who of the customers stands for a record, and the links to it',
    paths: [
      ...['portalUsers.list', 'portalUsers.invite', 'portalUsers.update'],
      ...['portalUsers.disable', 'portalUsers.enable'],
      ...['portalLinks.options', 'portalLinks.create', 'portalLinks.list', 'portalLinks.revoke'],
    ],
    run: async (w, c) => {
      const invited = await ask(c, 'portalUsers.invite');
      const user = invited.data as { id?: string; version?: number };
      const id = user.id ?? newId();
      const link = await ask(c, 'portalLinks.create');
      const { link: made } = link.data as { link?: { id: string } };
      const renamed = { id, version: user.version ?? 1, name: 'Canary customer' };
      return [
        shows('invited', invited, plainOf(w, c)),
        shows('the customers', await ask(c, 'portalUsers.list'), plainOf(w, c)),
        shows('renamed', await c.call('portalUsers.update', renamed), plainOf(w, c)),
        shows('shut out', await c.call('portalUsers.disable', { id }), plainOf(w, c)),
        seen('let in', await c.call('portalUsers.enable', { id })),
        seen('the options', await ask(c, 'portalLinks.options')),
        shows('a link', link, plainOf(w, c)),
        shows('the links', await ask(c, 'portalLinks.list'), plainOf(w, c)),
        seen('taken back', await c.call('portalLinks.revoke', { id: made?.id ?? newId() })),
      ];
    },
  },
  {
    name: 'the inbox, what it sends to the customer, and its leads',
    paths: [
      'inbox.messages.approveDraft',
      ...['inbox.conversations.list', 'inbox.conversations.get', 'inbox.conversations.assign'],
      ...['inbox.conversations.setStatus', 'inbox.conversations.replyOptions'],
      ...['inbox.messages.list', 'inbox.messages.send', 'inbox.messages.retry'],
      ...['inbox.leads.list', 'inbox.leads.timeline'],
      ...['inbox.leads.suggestions.list', 'inbox.leads.assessment.get', 'inbox.leads.assessNow'],
    ],
    who: [...DESK, 'user', 'stranger', 'stranger with their ids'],
    run: async (_w, c) => {
      const row = ['conversations.list', 'conversations.get', 'messages.list', 'leads.list'];
      const { tenantId } = c.home.ids;
      const text = `${c.home.sentinel} reply ${hex(8)}`;
      const gone: string[] = [];
      const asked: string[] = [];
      // A message waits for those before it in its conversation, so each is sent before the next.
      const sendAll = async () => {
        const transport = new MemoryTestTransport();
        sendHooks.testTransport = transport;
        modelHooks.languageModel = new MockLanguageModelV4({
          doGenerate: async () =>
            callTools({ name: 'record_lead_facts', input: { facts: [] } }) as never,
        });
        try {
          asked.push(await heardByModel(() => runJobs(c.home)));
        } finally {
          sendHooks.testTransport = null;
          modelHooks.languageModel = null;
        }
        gone.push(textOf(transport.deliveries));
      };
      const parts = await showAll(
        c,
        row.map((path) => `inbox.${path}`),
        c.home.sentinel,
      );
      parts.push(
        shows('assigned', await ask(c, 'inbox.conversations.assign'), '"row"'),
        shows('pending', await ask(c, 'inbox.conversations.setStatus'), '"row"'),
        shows('sent', await ask(c, 'inbox.messages.send', { text }), text),
        shows('the timeline', await ask(c, 'inbox.leads.timeline'), text),
        ...(await askAll(c, [
          ...['inbox.conversations.replyOptions', 'inbox.leads.suggestions.list'],
          ...['inbox.leads.assessment.get', 'inbox.leads.assessNow'],
        ])),
      );
      // A lead is assessed once a minute at most: the caller before this one was an hour ago.
      await asTableOwner(
        tenantId,
        `update tenant.inbox_lead_assessments set last_run_at = last_run_at - interval '1 hour'
          where tenant_id = $1::uuid`,
        [tenantId],
      );
      await sendAll();
      // The message that failed is sent again once; then it is none that failed.
      const again = await ask(c, 'inbox.messages.retry');
      parts.push({ ...seen('sent again', again), refused: 'perhaps' });
      if (again.status === 200) await sendAll();
      // A second reply waits as the AI's drafts do, until a member lets it go.
      const draft = `${c.home.sentinel} draft ${hex(8)}`;
      const written = await ask(c, 'inbox.messages.send', { text: draft });
      const { row: made } = (written.data ?? {}) as { row?: { id: string } };
      const messageId = made?.id ?? newId();
      await asTableOwner(
        tenantId,
        `update tenant.inbox_messages set state = 'draft'
          where tenant_id = $1::uuid and message_id = $2::uuid`,
        [tenantId, messageId],
      );
      const approved = await c.call('inbox.messages.approveDraft', { messageId });
      if (approved.status === 200) await sendAll();
      parts.push(
        shows('the draft approved', approved, '"queued"'),
        shows('what the customer gets', gone.join('\n'), text),
        shows('the draft the customer gets', gone.join('\n'), draft),
        shows('the model that assesses the lead', asked.join('\n'), text),
        ...(await showAll(c, ['inbox.leads.list'], c.home.sentinel)),
      );
      return parts;
    },
  },
  {
    name: 'the calendar of meetings',
    paths: ['schedule.slots', 'schedule.book', 'schedule.cancel', 'schedule.bookings.upcoming'],
    run: async (w, c) => {
      const customer = { name: plainOf(w, c), email: 'customer@example.test' };
      const booked = await ask(c, 'schedule.book', { customer });
      const upcoming = await c.call('schedule.bookings.upcoming', { limit: 50 });
      const bookingId = idIn(booked);
      return [
        shows('booked', booked, plainOf(w, c)),
        shows('upcoming', upcoming, '"rows":[{'),
        shows('cancelled', await c.call('schedule.cancel', { bookingId }), plainOf(w, c)),
        ...(await askAll(c, ['schedule.slots'])),
      ];
    },
  },
];

/**
 * The feed from `cursor` on, until it names the record: what a transaction wrote is in it once no
 * older transaction of the database is open. In another tenant it names none: one reading then.
 */
async function feedWith(c: Caller, cursor: string, recordId: string): Promise<Answer> {
  for (let n = 0; ; n++) {
    const answer = await c.call('changes.since', { cursor });
    if (c.home !== c.of || n === 200 || textOf(answer).includes(recordId)) return answer;
    // No answer of the feed (a refusal, an empty one): waiting changes nothing.
    if (typeof (answer.data as { cursor?: unknown } | null)?.cursor !== 'string') return answer;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/** The member of both tenants at work in the second: somebody else than its owner. */
const callOfDual =
  (w: CanaryWorld): Caller['call'] =>
  async (path, input) => {
    const { email } = w.world.dual;
    dual ??= signInAs(email, w.b.ids.host);
    return callAs(w.app, { host: w.b.ids.host, cookie: (await dual).cookie }, path, input);
  };
let dual: Promise<TestSession> | undefined;

// ---------- what answers no record data ----------

const no = (why: string) => `answers no record data: ${why}`;
/**
 * The procedures no way runs, a path or a group (`name.*`), each with its reason. The test also
 * runs every one of them that reads, as the colleague and as the admin, and searches the answer.
 */
export const LEFT_OUT: Readonly<Record<string, string>> = {
  'ai.actionDismiss': no('the state of a proposal'),
  'ai.conversationRemove': no('ok'),
  'apiKeys.*': no('the keys of the workspace and how often each was used'),
  'assistant.*': no('the two settings of the caller'),
  'assistantFiles.*': no('the name and state of a file the caller gave the assistant'),
  'billing.*': no('the plan, the price and the payer'),
  'branding.*': no('the name and logo of the workspace'),
  'builder.*': no('the configuration, which the own fields of a member are no part of'),
  'comments.remove': no('ok'),
  'connections.*': no('connections to outside systems, and method, path and status of their calls'),
  'design.*': no('the look of the workspace'),
  'device.settingsGet': no('the mode of the copy on a device'),
  'device.settingsSet': no('the mode of the copy on a device'),
  'domains.*': no('the addresses of the workspace'),
  'emailDomains.*': no('the domains mail is sent from'),
  'emailSenders.*': no('the senders of mail'),
  'emailSettings.*': no('the settings of mail; the test mail has a fixed text'),
  'emailSuppressions.*': no('whether an address takes no mail'),
  'files.uploadComplete': no('the state of a file the caller sends'),
  'files.uploadStart': no('where the caller sends a file'),
  'finance.*': no('tax set-up, closed periods and looked-up VAT numbers'),
  'formulas.*': no('formulas of the configuration and how far their calculation is'),
  'importSchedules.create': no('the id and state of a schedule'),
  'importSchedules.list': no('the schedules: where from, which field to which, counts'),
  'importSchedules.pause': no('the id and state of a schedule'),
  'importSchedules.remove': no('ok'),
  'importSchedules.resume': no('the id and state of a schedule'),
  'importSchedules.runNow': no('ok; its job takes rows in and sends none'),
  'importSchedules.update': no('the id and state of a schedule'),
  'inbox.ai.settings.*': no('the settings of the assistant of the inbox'),
  'inbox.channels.*': no('the channels and their set-up'),
  'inbox.conversations.release': no('the state of a conversation; no AI replies in this world'),
  'inbox.conversations.takeOver': no('the state of a conversation'),
  'inbox.leads.markRead': no('nothing'),
  'inbox.leads.merge': no('the state of a suggestion'),
  'inbox.leads.settings.*': no('the settings of the leads'),
  'inbox.leads.suggestions.accept': no('the state of a suggestion'),
  'inbox.leads.suggestions.dismiss': no('the state of a suggestion'),
  'inbox.messages.discardDraft': no('nothing'),
  'inbox.settings.*': no('which types the inbox uses'),
  'inbox.test.receive': no('the id of a message the caller wrote'),
  'inbox.whatsapp.templates.*': no('the message templates of the channel'),
  'inbox.widget.*': no('the set-up of a channel'),
  'intake.*': no('the rows of a file the caller brought, before they are records, and counts'),
  'knowledge.*': no('what the company wrote about itself'),
  'limits.*': no('counts of what was used'),
  'members.invite': no('an invitation'),
  'members.remove': no('the id of the member'),
  'members.revokeInvitation': no('the id of the invitation'),
  'members.setRoles': no('the roles of a member'),
  'money.*': no('currencies, rates, legal entities and number series'),
  'notifications.archive': no('a count'),
  'notifications.defaultsGet': no('which kinds of notices are on'),
  'notifications.defaultsSet': no('ok'),
  'notifications.markRead': no('a count'),
  'notifications.prefsGet': no('which kinds of notices the caller wants'),
  'notifications.prefsSet': no('ok'),
  'notifications.test': no('ok; the notice has a fixed text'),
  'offline.deviceRevoke': no('the id of a device'),
  'offline.devices': no('the devices of the caller'),
  'offline.devicesAll': no('the devices of the members'),
  'offline.settingsGet': no('who may work offline, and the filters of the configuration'),
  'offline.settingsSet': no('who may work offline, and the filters of the configuration'),
  'offline.workingSetRemove': no('the filters of the configuration'),
  'offline.workingSetSet': no('the filters of the configuration'),
  'org.groupMembersSet': no('the members of a group'),
  'org.groupSave': no('a group'),
  'org.membershipSet': no('the units of a member'),
  'org.unitSave': no('a unit'),
  'payments.*': no('the payment account, and the sums of a payment'),
  'portalDomains.*': no('the addresses of the customer portal'),
  'portalSettings.*': no('the settings of the customer portal'),
  'portalUsers.remove': no('that the customer was removed'),
  'portalUsers.resendInvitation': no('that the invitation was sent; it names no record'),
  'portalUsers.resetSignIn': no('that the sign-in was reset'),
  'portalUsers.sessionsEnd': no('a count'),
  'push.*': no('ok; what is pushed has no text at all'),
  'records.importCancel': no('the state of an import'),
  'records.uniqueRecheck': no('the state of a check'),
  'schedule.calendars.*': no('the calendars of an outside account'),
  'schedule.calendly.*': no('the link to an outside account'),
  'schedule.settings.*': no('the hours and rules of meetings'),
  'screens.sharedRevoke': no('the id and time of the taking back'),
  'settings.*': no('the settings of the modules'),
  'shell.*': no('what a module costs'),
  'signin.*': no('how the members sign in'),
  'signup.*': no('the sign-up of a new workspace'),
  'tenants.*': no('the workspaces of the caller'),
  'voice.*': no('what the caller said or gave to be said, and the length of a recording'),
  'webhooks.create': no('the id and secret of an endpoint'),
  'webhooks.events': no('the names of the events'),
  'webhooks.list': no('the endpoints and counts'),
  'webhooks.remove': no('ok'),
  'webhooks.rotateSecret': no('the secret of an endpoint'),
  'webhooks.update': no('the version of an endpoint'),
  'workflowHooks.*': no('the addresses a workflow is called at'),
  'workflows.cancel': no('that the run was stopped'),
  'workflows.check': no('what is wrong with a workflow somebody writes'),
  'workflows.retry': no('ok; the run goes on with the steps of the way of a workflow'),
};

/** Whether the entry of `LEFT_OUT` names the procedure. */
export const names = (entry: string, path: string): boolean =>
  entry.endsWith('.*') ? path.startsWith(entry.slice(0, -1)) : entry === path;
