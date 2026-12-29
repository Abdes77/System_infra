// Set-up of the suites of the send job (step TAS5S07r): a CRM workspace with roles that differ in
// what they may export, shares of deals, the job defined with a `cut` of the test, runs of the job
// through the queue or by hand, and a stand-in for the mail provider that keeps key and payload.
import { mkdtempSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BlockNode, ConfigObject } from '@erp/config';
import { commitChange, getTenantDb, type Json, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { enqueueJob, type JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import {
  createAttributeCache,
  createRoleCache,
  saveOrgUnit,
  setMembership,
  setUserRoles,
} from '@erp/permissions/server';
import { vi } from 'vitest';
import { permissionsVersion } from '../../src/context.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import type { ScreenTree } from '../../src/share/page.ts';
import type { CutForSender } from '../../src/share/send.ts';
import {
  createShare,
  type NewShare,
  readShare,
  SCREENS_SHARE_SEND_JOB,
  type ShareRecipient,
  type ShareRow,
} from '../../src/share/store.ts';
import {
  accessOf,
  grantFeatures,
  inTenant,
  type PrintWorkspace,
  printWorkspace,
  republish,
} from '../print/support.ts';
import { AMOUNT, DEAL, inChange, NAME, STAGE } from '../reports/support.ts';
import { newCopy, newShare, personActor, screenBlock, screenTree } from './support.ts';

const seedActor = { userId: null, staffId: null, requestId: 'share-send-seed' };
const allow = { allow: true };
const wonOnly = { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } };
const role = (id: string, key: string, rule: object): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: { [DEAL]: { read: allow, ...rule } } },
  }) as ConfigObject;

/** Roles over deals; all but `placed` read every deal. */
export const ROLES = {
  /** No `export` rule: exports what it reads. */
  plain: newId(),
  won: newId(),
  none: newId(),
  /** Never sees an amount. */
  hiding: newId(),
  /** Reads the deals whose `BRANCH` is a unit of the member. */
  placed: newId(),
};
/** The unit of a deal. */
export const BRANCH = newId();
const objects = (plainExport?: object): ConfigObject[] => [
  role(ROLES.plain, 'x_send_plain', plainExport ? { actions: { export: plainExport } } : {}),
  role(ROLES.won, 'x_send_won', { actions: { export: { allow: true, when: wonOnly } } }),
  role(ROLES.none, 'x_send_none', { actions: { export: { allow: false } } }),
  role(ROLES.hiding, 'x_send_hiding', { fields: { [AMOUNT]: 'hidden' } }),
  {
    id: BRANCH,
    kind: 'field',
    key: 'x_send_branch',
    rev: 1,
    body: { typeId: DEAL, type: 'orgUnit', name: { en: 'Branch' }, order: 200 },
  } as ConfigObject,
  // With a role variable in use, attributes are part of everybody's rights, whoever holds it.
  role(ROLES.placed, 'x_send_placed', {
    read: {
      allow: true,
      when: {
        v: 1,
        root: { op: 'in', left: { field: BRANCH }, right: [{ var: 'user.orgUnitsBelow' }] },
      },
    },
  }),
];

/** A workspace that may share and export; its `sales` member shares and holds `ROLES.plain`. */
export async function sendWorkspace(): Promise<PrintWorkspace> {
  const ws = await printWorkspace(objects());
  await grantFeatures(ws.tenantId, [
    'assistant.share',
    'assistant.screens',
    'records.csv',
    'notifications.inbox',
  ]);
  await holdRoles(ws, ws.members.sales.userId, [ROLES.plain]);
  return ws;
}
/** Runs what the set-up queued, so that the cases count only their own runs. */
export const settleJobs = (ws: PrintWorkspace) => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
/** Forgets what waits to be queued: the jobs of shares a case ran by hand. */
export const dropQueued = (ws: PrintWorkspace) =>
  withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
  );
export async function closeSend(ws: PrintWorkspace | undefined): Promise<void> {
  await closeJobsHarness();
  if (ws) {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]),
    );
    await dropQueued(ws);
  }
  resetJobs();
}

export const holdRoles = (ws: PrintWorkspace, userId: string, roleIds: string[]) =>
  setUserRoles(ws.db, seedActor, userId, roleIds);
/** Publishes `rule` as the export rule of `ROLES.plain`; none takes it away again. */
export const publishPlainExport = (ws: PrintWorkspace, rule?: object) =>
  republish(ws, objects(rule));
/** Publishes the objects with another label for the field `BRANCH`: no right of anybody changes. */
export const publishBranchLabel = (ws: PrintWorkspace, label: string) =>
  republish(
    ws,
    objects().map((o) =>
      o.id === BRANCH ? ({ ...o, body: { ...o.body, name: { en: label } } } as ConfigObject) : o,
    ),
  );
/** Puts a member into a new unit, whose id it gives: their attributes change, their roles do not. */
export async function moveToNewUnit(ws: PrintWorkspace, userId: string): Promise<string> {
  const { id } = await saveOrgUnit(ws.db, seedActor, {
    parentId: null,
    kind: 'department',
    name: { en: `Unit ${newId().slice(-8)}` },
  });
  await setMembership(ws.db, seedActor, userId, [{ orgUnitId: id, isPrimary: true }]);
  return id;
}

// ---------- deals and screens ----------

/** A deal of `mark`; its id. */
export async function deal(
  ws: PrintWorkspace,
  mark: string,
  name: string,
  stage = 'won',
  amount = 100000,
): Promise<string> {
  const admin = await accessOf(ws, ws.members.admin.userId);
  const values = {
    [NAME]: `${mark} ${name}`,
    [STAGE]: stage,
    [AMOUNT]: { amount, currency: 'EUR' },
  };
  return (await admin.store.create(DEAL, { values })).id;
}
/** Changes values of a deal. */
export async function setDeal(
  ws: PrintWorkspace,
  id: string,
  values: { [fieldId: string]: Json },
): Promise<void> {
  const admin = await accessOf(ws, ws.members.admin.userId);
  const { version } = await admin.store.get(DEAL, id);
  await admin.store.update(DEAL, id, { expectedVersion: version, values });
}
export const setStage = (ws: PrintWorkspace, id: string, stage: string) =>
  setDeal(ws, id, { [STAGE]: stage });
export async function removeDeal(ws: PrintWorkspace, id: string): Promise<void> {
  const admin = await accessOf(ws, ws.members.admin.userId);
  const { version } = await admin.store.get(DEAL, id);
  await admin.store.remove(DEAL, id, { expectedVersion: version });
}

/** Every deal of `mark`: a list with names and amounts, their number and their sum. */
export function dealScreen(mark: string): Json {
  const filter = {
    v: 1,
    root: { op: 'startsWith', left: { field: NAME }, right: { value: mark } },
  };
  const tree = screenTree([
    screenBlock('list', {
      typeId: DEAL,
      filter,
      columns: [{ field: NAME }, { field: AMOUNT }],
      sort: [{ field: NAME, dir: 'asc' }],
    }),
    screenBlock('figure', {
      typeId: DEAL,
      filter,
      measure: { fn: 'count' },
      label: { en: 'Number of deals' },
    }),
    screenBlock('figure', {
      typeId: DEAL,
      filter,
      measure: { fn: 'sum', field: AMOUNT },
      label: { en: 'Sum of deals' },
    }),
  ]);
  return { format: 1, ...tree } as unknown as Json;
}

const typesOf = (node: BlockNode): string[] => {
  const { typeId } = (node.settings ?? {}) as { typeId?: unknown };
  return [
    ...(typeof typeId === 'string' ? [typeId] : []),
    ...(node.children ?? []).flatMap(typesOf),
  ];
};
/** A `cut` that leaves the screen whole and names its record types. */
export const wholeScreen: CutForSender = async (_access, _features, screen) => {
  const tree = screen as unknown as ScreenTree;
  return { screen: tree, removed: 0, typeIds: [...new Set(typesOf(tree.root))] };
};

// ---------- shares ----------

/** The number of the person's rights at this moment, as `screens.share` puts it into the row. */
export async function versionOf(ws: PrintWorkspace, userId: string): Promise<number> {
  const found = await recipientAccess(ws.db, ws.tenantId, userId, newId(), null, {
    roles: createRoleCache(),
    attributes: createAttributeCache(),
  });
  if (!found) throw new Error('no member');
  const { config, configVersion, attributesHash } = found.access;
  return permissionsVersion(config.heldRoleIds, configVersion, attributesHash);
}
/** An address nobody else has. */
export const outsider = (who = 'guest') => `${who}-${newId()}@mail.test`;

export const shareLink = async (
  ws: PrintWorkspace,
  addresses: string[],
  over: Partial<NewShare> = {},
  userId = ws.members.sales.userId,
): Promise<string> =>
  (await createShare(ws.db, personActor(userId), newShare({ addresses, ...over }))).id;
export const shareCopy = async (
  ws: PrintWorkspace,
  mark: string,
  addresses: string[],
  over: Partial<NewShare> = {},
  userId = ws.members.sales.userId,
): Promise<string> => {
  const permissionsVersion = await versionOf(ws, userId);
  const share = newCopy({ screen: dealScreen(mark), permissionsVersion, addresses, ...over });
  return (await createShare(ws.db, personActor(userId), share)).id;
};

export async function rowOf(ws: PrintWorkspace, id: string): Promise<ShareRow> {
  const row = await readShare(ws.db, id);
  if (!row) throw new Error('no share');
  return row;
}
export const statesOf = async (ws: PrintWorkspace, id: string) =>
  (await rowOf(ws, id)).recipients.map((r) => r.state);
/** Sets columns of the share, as time or another command would. */
export const setShare = (ws: PrintWorkspace, id: string, set: string, params: unknown[] = []) =>
  inTenant(
    ws.tenantId,
    `update tenant.shared_screens set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
    [ws.tenantId, id, ...params],
  );
/** Overwrites members of one recipient. */
export async function setRecipient(
  ws: PrintWorkspace,
  id: string,
  n: number,
  over: Partial<ShareRecipient>,
): Promise<void> {
  const recipients = (await rowOf(ws, id)).recipients.map((r) =>
    r.n === n ? { ...r, ...over } : r,
  );
  await setShare(ws, id, 'recipients = $3::jsonb', [JSON.stringify(recipients)]);
}
/** Ends every lease of the share, as a minute of waiting does. */
export async function endLeases(ws: PrintWorkspace, id: string): Promise<void> {
  for (const r of (await rowOf(ws, id)).recipients) {
    if (r.leaseUntil) await setRecipient(ws, id, r.n, { leaseUntil: ago(1000) });
  }
}
export const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

export interface Told {
  kind: string;
  user_id: string;
  subject: { shareId?: string; sent?: number; notSent?: number };
}
/** The notifications about one share. */
export const toldOf = async (ws: PrintWorkspace, id: string) =>
  (
    await inTenant<Told>(
      ws.tenantId,
      `select kind, user_id::text as user_id, subject from tenant.notifications
        where tenant_id = $1::uuid and kind like 'screens.share.%' order by created_at`,
      [ws.tenantId],
    )
  ).filter((n) => n.subject.shareId === id);
/** The rows of the message log for one share, in the order of its recipients. */
export const logOf = (ws: PrintWorkspace, id: string) =>
  inTenant<{ id: string; recipient: string; audience: string; status: string; kind: string }>(
    ws.tenantId,
    `select id::text as id, recipient, audience, status, kind from tenant.email_messages
      where tenant_id = $1::uuid and ref_kind = 'shared_screen' and ref_id = $2
      order by idempotency_key`,
    [ws.tenantId, id],
  );

// ---------- runs ----------

/** Runs the queue of the workspace; what became of the send job's runs, in order. */
export const runQueue = async (ws: PrintWorkspace) =>
  (await runJobsUntilIdle({ tenantIds: [ws.tenantId] }))
    .filter((r) => r.job === SCREENS_SHARE_SEND_JOB)
    .map((r) => r.outcome);
/** Queues the send job of a share once more, as a new event. */
export const queueAgain = (ws: PrintWorkspace, id: string) =>
  inChange(ws, (tx) => enqueueJob(tx, SCREENS_SHARE_SEND_JOB, { shareId: id }));

/** The context of one run by hand; `over` sets the attempt or a signal. */
export function runContext(
  ws: PrintWorkspace,
  id: string,
  over: Partial<JobContext> = {},
): JobContext {
  const event = newId();
  return {
    job: SCREENS_SHARE_SEND_JOB,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db: ws.db,
    actor: { userId: null, staffId: null, requestId: `job:${event}` },
    event: {
      id: event,
      topic: `job.${SCREENS_SHARE_SEND_JOB}`,
      payload: { shareId: id },
      createdAt: new Date(),
    },
    idempotencyKey: `${SCREENS_SHARE_SEND_JOB}:${event}`,
    commit: (change) => commitChange(ws.db, change),
    ...over,
  };
}

/**
 * A database handle for one run whose lists of the records named `mark` cannot be read: the
 * statement of such a list throws `error`, everything else goes to the database. `failed` counts
 * those statements, and `lists` holds the text of the names in every list that was read.
 */
export function listFails(
  ws: Pick<PrintWorkspace, 'tenantId'>,
  mark: string,
  error: Error,
): { db: TenantDb; failed: () => number; lists: string[] } {
  // A handle of its own, changed in place: a copy of a handle could not write.
  const db = getTenantDb(ws.tenantId);
  const read = db.read.bind(db);
  const lists: string[] = [];
  let failed = 0;
  db.read = (fn) =>
    read((tx) =>
      fn({
        ...tx,
        query: async (text, params) => {
          // The statement of a page of `store.list`; the filter's text is one of its parameters.
          if (text.includes('as p(id, plan_pos)')) {
            const asked = JSON.stringify(params ?? []);
            if (asked.includes(mark)) {
              failed += 1;
              throw error;
            }
            lists.push(asked);
          }
          return tx.query(text, params);
        },
      }),
    );
  return { db, failed: () => failed, lists };
}

/**
 * A renderer on this machine that does `work` before it answers with a PDF. Every render of the
 * process goes to it until the environment is put back; `made` counts them.
 */
export async function rendererThat(
  work: () => Promise<unknown>,
): Promise<{ made: () => number; close: () => Promise<void> }> {
  let made = 0;
  const server = createServer((req, res) => {
    req.resume();
    req.on('end', async () => {
      made += 1;
      const status = await work().then(
        () => 200,
        () => 500,
      );
      res.writeHead(status, { 'content-type': 'application/pdf' });
      res.end('%PDF-1.7\n');
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  vi.stubEnv('PDF_RENDERER_URL', `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  const close = () =>
    new Promise<void>((done) => {
      server.close(() => done());
      server.closeAllConnections();
    });
  return { made: () => made, close };
}

// ---------- the bill ----------

const DAY_MS = 86_400_000;
const platformSql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const setBilling = (
  ws: PrintWorkspace,
  b: { offer?: string; trialEndsAt?: Date; pastDueSince?: Date } = {},
) =>
  platformSql(
    `insert into platform.tenant_billing
       (tenant_id, past_due_since, trial_ends_at, trial_offer_id, updated_at)
     values ($1::uuid, $2, $3, $4, now())
     on conflict (tenant_id) do update
       set past_due_since = $2, trial_ends_at = $3, trial_offer_id = $4, updated_at = now()`,
    [ws.tenantId, b.pastDueSince ?? null, b.trialEndsAt ?? null, b.offer ?? null],
  );
/** Runs `work` while the workspace is on a trial whose offer takes `off` away. */
export async function onTrialWithout(
  ws: PrintWorkspace,
  off: readonly string[],
  work: () => Promise<void>,
): Promise<void> {
  const offer = newId();
  await platformSql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, features_off, limits, created_by)
     values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3, '{}'::jsonb, $4::uuid)`,
    [offer, `tas5s22-${offer.slice(-12)}`, [...off], newId()],
  );
  await setBilling(ws, { offer, trialEndsAt: new Date(Date.now() + 10 * DAY_MS) });
  try {
    await work();
  } finally {
    await setBilling(ws);
    await platformSql('delete from platform.trial_offers where id = $1::uuid', [offer]);
  }
}
/**
 * Runs `work` while the workspace is read-only for a bill 15 days overdue; its policy leaves the
 * features `kept`, or every feature when that is null.
 */
export async function readOnlyWith(
  ws: PrintWorkspace,
  kept: readonly string[] | null,
  work: () => Promise<void>,
): Promise<void> {
  const policy = `tas5s22-${newId().slice(-12)}`;
  const setPolicy = (key: string | null) =>
    platformSql(
      'update platform.tenant_overrides set billing_policy = $2 where tenant_id = $1::uuid',
      [ws.tenantId, key],
    );
  await platformSql(
    'insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2)',
    [policy, kept && [...kept]],
  );
  await setPolicy(policy);
  await setBilling(ws, { pastDueSince: new Date(Date.now() - 15 * DAY_MS) });
  try {
    await work();
  } finally {
    await setBilling(ws);
    await setPolicy(null);
    await platformSql('delete from platform.billing_policy where key = $1', [policy]);
  }
}

/** Runs `work` while a bill of the workspace is so many days overdue. */
export async function overdueFor(
  ws: PrintWorkspace,
  days: number,
  work: () => Promise<void>,
): Promise<void> {
  await setBilling(ws, { pastDueSince: new Date(Date.now() - days * DAY_MS) });
  try {
    await work();
  } finally {
    await setBilling(ws);
  }
}
/** Runs `work` while the trial of the workspace is over since a day. */
export async function trialOver(ws: PrintWorkspace, work: () => Promise<void>): Promise<void> {
  await setBilling(ws, { trialEndsAt: new Date(Date.now() - DAY_MS) });
  try {
    await work();
  } finally {
    await setBilling(ws);
  }
}

/** The environment of a run: a sender, a fresh fake inbox and no provider key. */
export function mailEnv(): void {
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('FALLBACK_EMAIL_DOMAIN', undefined);
  vi.stubEnv('EMAIL_FROM', 'Platform <platform@example.test>');
  vi.stubEnv('FAKE_INBOX_DIR', mkdtempSync(join(tmpdir(), 'inbox-share-')));
}

// ---------- the provider ----------

/** One request that reached the provider. */
export interface Arrived {
  key: string;
  payload: string;
  to: string;
}
type Answer = (res: ServerResponse, request: Arrived) => void;

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
};
export const status =
  (code: number): Answer =>
  (res) =>
    json(res, code, { statusCode: code, name: 'an_error' });

/**
 * A provider on this machine that keeps key and payload as Resend does: a repeat answers the first
 * id, another payload 409 `invalid_idempotent_request`, a call beside a running one 409
 * `concurrent_idempotent_requests`.
 */
export class Provider {
  /** The mails that went out, one for each key. */
  readonly out = new Map<string, Arrived & { id: string }>();
  readonly running = new Set<string>();
  arrived: Arrived[] = [];
  /** The names of the conflicts it answered. */
  conflicts: string[] = [];
  /** Answers in the place of the rules. */
  override: Answer | null = null;
  #server: Server | null = null;
  #base = '';

  /** Takes the mail, unless the key is known; the id it has. */
  accept(request: Arrived): string {
    const mail = this.out.get(request.key) ?? { ...request, id: `re_${newId()}` };
    this.out.set(request.key, mail);
    return mail.id;
  }
  readonly keeping: Answer = (res, request) => {
    const known = this.out.get(request.key);
    const conflict = this.running.has(request.key)
      ? 'concurrent_idempotent_requests'
      : known && known.payload !== request.payload
        ? 'invalid_idempotent_request'
        : null;
    if (conflict) {
      this.conflicts.push(conflict);
      return json(res, 409, { statusCode: 409, name: conflict });
    }
    json(res, 200, { id: this.accept(request) });
  };
  /** The addresses of the mails that went out. */
  addresses(): string[] {
    return [...this.out.values()].map((mail) => mail.to).sort();
  }

  /** Where it listens, once it is open. */
  get url(): string {
    return this.#base;
  }
  async open(): Promise<void> {
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const payload = Buffer.concat(chunks).toString('utf8');
        const to = String([(JSON.parse(payload) as { to: string | string[] }).to].flat()[0]);
        const request = { key: String(req.headers['idempotency-key']), payload, to };
        this.arrived.push(request);
        (this.override ?? this.keeping)(res, request);
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    this.#server = server;
    this.#base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }
  /** Empties it and sends every provider call of the process to it. */
  use(): void {
    this.out.clear();
    this.running.clear();
    this.arrived = [];
    this.conflicts = [];
    this.override = null;
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
    vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
      realFetch(String(url).replace('https://api.resend.com', this.#base), init),
    );
  }
  async close(): Promise<void> {
    const server = this.#server;
    await new Promise<void>((done) => {
      if (!server) return done();
      server.close(() => done());
      server.closeAllConnections();
    });
  }
}
const realFetch = globalThis.fetch;
