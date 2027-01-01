// Incoming calls of a workflow (docs/design/part-08.md 2.39): the endpoints of `tenant.workflow_hooks`
// and the receipt of one signed call. An endpoint is a row with its own secret box (sealed with
// `sealSecrets(tenantId, <hook id>, { secret })`), so the secret is never stored or logged in clear
// and is shown once, by `createHook` and `rotateHook`. `receiveHook` is what the route
// `POST /api/hooks/:hookId` (../routes/hooks.ts) calls; its order: a body over 64 kB is `413`;
// then the tenant of the host, the hook, its published enabled webhook workflow, the keys
// `workflows.core` and `workflows.incoming`, the signature (`verifyWebhookSignature` of
// ./hook-signature.ts) and a JSON object body, else `404`; then, in one commit, a digest seen
// before is a replay (`404`), the receipt is written with the run `startRun` starts, and more than
// 120 accepted calls of the endpoint in the last minute is `429` (all rolled back). Every `404` is
// the same.
import {
  type Actor,
  commitChange,
  getTenantDb,
  type Json,
  type TenantDb,
  ValidationError,
} from '@erp/db';
import { NotFoundError } from '@erp/records';
import type { WorkflowBody } from '@erp/workflow';
import {
  openSecrets,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
} from '../connectors/secret-box.ts';
import { type RuntimeReader, runtimeReader } from '../middleware/tenant-state.ts';
import type { RightsCheck } from './caller-holder.ts';
import { generateSigningSecret, verifyWebhookSignature } from './hook-signature.ts';
import { publishedConfig } from './principal.ts';
import { isStartable, startRun } from './runs.ts';

/** The largest body of an incoming call, in bytes (64 kB). */
export const MAX_HOOK_BODY_BYTES = 65_536;
/** The accepted calls of one endpoint in one minute; the next is `429`. */
export const HOOK_CALLS_PER_MINUTE = 120;
/** The feature keys an incoming call needs besides the workflow's own. */
export const HOOK_FEATURES = ['workflows.core', 'workflows.incoming'] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Test seam: the reader of the tenant's state `receiveHook` uses (null: the shared one). */
export const hookReceiveHooks: { runtime: RuntimeReader | null } = { runtime: null };
const sharedRuntime = runtimeReader();

const noCheck = async (): Promise<void> => {};

/** What `listHooks` shows of an endpoint: never the secret or its box. */
export interface HookSummary {
  id: string;
  workflowId: string;
  createdAt: string;
  createdBy: string | null;
  rotatedAt: string | null;
  disabledAt: string | null;
}

const iso = (v: unknown): string | null => (v ? new Date(v as string | Date).toISOString() : null);

/** Seals the secret for the endpoint `hookId`; missing master keys refuse the change. */
function sealHook(tenantId: string, hookId: string, secret: string): SecretBox {
  try {
    return sealSecrets(tenantId, hookId, { secret });
  } catch (error) {
    if (error instanceof SecretsUnavailableError) {
      throw new ValidationError([{ path: 'secret', code: 'secrets_unavailable' }]);
    }
    throw error;
  }
}

/**
 * Adds the endpoint `id` of the workflow `workflowId` with a new secret (audit and event
 * `workflow.hook.create`, no secret in either) and returns the secret: the one time it is shown.
 * An id that is not a UUID is `ValidationError` `invalid`, an id in use `id_taken`. Who may add
 * one, and whether the workflow is a published webhook workflow, is the caller's check `may`, asked
 * in the transaction.
 */
export async function createHook(
  db: TenantDb,
  actor: Actor,
  input: { id: string; workflowId: string },
  may: RightsCheck,
): Promise<{ id: string; workflowId: string; secret: string; createdAt: string }> {
  const issues = [
    ...(UUID.test(input.id) ? [] : [{ path: 'id', code: 'invalid' }]),
    ...(UUID.test(input.workflowId) ? [] : [{ path: 'workflowId', code: 'invalid' }]),
  ];
  if (issues.length > 0) throw new ValidationError(issues);
  const id = input.id.toLowerCase();
  const workflowId = input.workflowId.toLowerCase();
  const secret = generateSigningSecret();
  const box = sealHook(db.tenantId, id, secret);
  const createdAt = await commitChange(db, {
    actor,
    action: 'workflow.hook.create',
    object: { kind: 'workflow_hook', id },
    authorize: may,
    validate: noCheck,
    async apply(tx) {
      const [row] = await tx.query<{ created_at: string | Date }>(
        `insert into tenant.workflow_hooks (tenant_id, id, workflow_id, secret_box, created_by)
         values ($1::uuid, $2::uuid, $3::uuid, $4::jsonb, $5::uuid)
         on conflict do nothing
         returning created_at`,
        [tx.tenantId, id, workflowId, JSON.stringify(box), actor.userId],
      );
      if (!row) throw new ValidationError([{ path: 'id', code: 'id_taken' }]);
      return iso(row.created_at) as string;
    },
    audit: () => ({ hookId: id, workflowId }),
    events: () => [{ topic: 'workflow.hook.create', payload: { hookId: id, workflowId } }],
  });
  return { id, workflowId, secret, createdAt };
}

/**
 * Gives the endpoint `id` a new secret (audit and event `workflow.hook.rotate`) and returns it:
 * the old one is refused from now on. An unknown or removed endpoint, or one of another workflow
 * than `workflowId`, is `NotFoundError`. Who may is the caller's check `may` of that workflow,
 * asked in the transaction.
 */
export async function rotateHook(
  db: TenantDb,
  actor: Actor,
  { id: given, workflowId }: { id: string; workflowId: string },
  may: RightsCheck,
): Promise<{ id: string; secret: string; rotatedAt: string }> {
  if (!UUID.test(given)) throw new NotFoundError('unknown workflow hook');
  const id = given.toLowerCase();
  const secret = generateSigningSecret();
  const box = sealHook(db.tenantId, id, secret);
  const done = await commitChange(db, {
    actor,
    action: 'workflow.hook.rotate',
    object: { kind: 'workflow_hook', id },
    authorize: may,
    validate: noCheck,
    async apply(tx) {
      const [row] = await tx.query<{ rotated_at: string | Date }>(
        `update tenant.workflow_hooks set secret_box = $3::jsonb, rotated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid and workflow_id = $4::uuid
            and disabled_at is null
        returning rotated_at`,
        [tx.tenantId, id, JSON.stringify(box), workflowId],
      );
      if (!row) throw new NotFoundError('unknown workflow hook');
      return { rotatedAt: iso(row.rotated_at) as string };
    },
    audit: () => ({ hookId: id, workflowId }),
    events: () => [{ topic: 'workflow.hook.rotate', payload: { hookId: id, workflowId } }],
  });
  return { id, secret, rotatedAt: done.rotatedAt };
}

/** The workflow of the endpoint `id`; null for an unknown or removed one. */
export async function hookWorkflow(db: TenantDb, id: string): Promise<string | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.read((tx) =>
    tx.query<{ workflow_id: string }>(
      `select workflow_id::text as workflow_id from tenant.workflow_hooks
        where tenant_id = $1::uuid and id = $2::uuid and disabled_at is null`,
      [tx.tenantId, id],
    ),
  );
  return row?.workflow_id ?? null;
}

/**
 * Removes the endpoint `id`: `disabled_at` is set (audit and event `workflow.hook.remove`), and
 * every call to it is `404` from then on. An unknown or removed endpoint is `NotFoundError`.
 */
export async function removeHook(db: TenantDb, actor: Actor, given: string): Promise<void> {
  if (!UUID.test(given)) throw new NotFoundError('unknown workflow hook');
  const id = given.toLowerCase();
  await commitChange(db, {
    actor,
    action: 'workflow.hook.remove',
    object: { kind: 'workflow_hook', id },
    authorize: noCheck,
    validate: noCheck,
    async apply(tx) {
      const [row] = await tx.query<{ workflow_id: string }>(
        `update tenant.workflow_hooks set disabled_at = now()
          where tenant_id = $1::uuid and id = $2::uuid and disabled_at is null
        returning workflow_id::text as workflow_id`,
        [tx.tenantId, id],
      );
      if (!row) throw new NotFoundError('unknown workflow hook');
      return { workflowId: row.workflow_id };
    },
    audit: (r) => ({ hookId: id, workflowId: r.workflowId }),
    events: (r) => [
      { topic: 'workflow.hook.remove', payload: { hookId: id, workflowId: r.workflowId } },
    ],
  });
}

/** The tenant's endpoints (of one workflow when `workflowId` is given), oldest first. */
export async function listHooks(
  db: TenantDb,
  filter: { workflowId?: string } = {},
): Promise<HookSummary[]> {
  if (filter.workflowId !== undefined && !UUID.test(filter.workflowId)) return [];
  const rows = await db.read((tx) =>
    tx.query<Record<string, unknown>>(
      `select id::text as id, workflow_id::text as workflow_id, created_at,
              created_by::text as created_by, rotated_at, disabled_at
         from tenant.workflow_hooks
        where tenant_id = $1::uuid and ($2::uuid is null or workflow_id = $2::uuid)
        order by created_at, id`,
      [tx.tenantId, filter.workflowId ?? null],
    ),
  );
  return rows.map((r) => ({
    id: r.id as string,
    workflowId: r.workflow_id as string,
    createdAt: iso(r.created_at) as string,
    createdBy: (r.created_by as string | null) ?? null,
    rotatedAt: iso(r.rotated_at),
    disabledAt: iso(r.disabled_at),
  }));
}

/** One incoming call as the route hands it over. */
export interface HookCall {
  /** The tenant of the request's host; null on a host without one. */
  tenantId: string | null;
  hookId: string;
  /** The `x-erp-signature` header, null when absent. */
  signature: string | null;
  body: ReadableStream<Uint8Array> | null;
  requestId: string;
}

/** What the route answers: `202 { runId }`, else a status with nothing more. */
export type HookAnswer = { status: 202; runId: string } | { status: 404 | 413 | 429 };

const NOT_FOUND: HookAnswer = { status: 404 };

/** The body's bytes, reading at most one byte past the limit; null when it is larger. */
async function readLimited(
  body: ReadableStream<Uint8Array> | null,
  limit: number,
): Promise<Uint8Array | null> {
  if (body === null) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const kept = value.subarray(0, limit + 1 - size);
    chunks.push(kept);
    size += kept.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

type WebhookInput = { name: string; type: 'text' | 'number' | 'boolean' | 'date' };

/** The declared inputs of the published, enabled webhook workflow `workflowId`; else null. */
async function webhookInputs(tenantId: string, workflowId: string): Promise<WebhookInput[] | null> {
  const published = await publishedConfig(tenantId);
  const found = published?.effective.objects.find(
    (o) => o.kind === 'workflow' && o.id === workflowId,
  );
  if (found?.kind !== 'workflow') return null;
  const body: WorkflowBody = found.body;
  return isStartable(body, 'webhook') ? body.trigger.inputs : null;
}

/**
 * Text PostgreSQL's `jsonb` does not store: a NUL character, or half of a surrogate pair. Such a
 * value is not of the type `text` and is dropped, never a failed statement.
 */
function unstorable(text: string): boolean {
  return text.includes('\u0000') || /\p{Cs}/u.test(text);
}

/** Whether `value` is of the declared type (a date as `YYYY-MM-DD` of a real day). */
function fits(type: WebhookInput['type'], value: unknown): boolean {
  switch (type) {
    case 'text':
      return typeof value === 'string' && !unstorable(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'date': {
      if (typeof value !== 'string' || !DATE.test(value)) return false;
      const day = new Date(`${value}T00:00:00.000Z`);
      return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
    }
  }
}

/** The declared inputs read from the top level of the body, kept when of their type. */
export function keptInputs(
  body: Record<string, unknown>,
  inputs: readonly WebhookInput[],
): Record<string, Json> {
  const kept: [string, Json][] = [];
  for (const { name, type } of inputs) {
    if (!Object.hasOwn(body, name)) continue;
    const value = body[name];
    if (fits(type, value)) kept.push([name, value as Json]);
  }
  return Object.fromEntries(kept);
}

/** The largest `input` of a run, as the text PostgreSQL writes it (`workflow_runs_input_size`). */
const MAX_RUN_INPUT_BYTES = 65_536;
const RUN_INPUT_CHECK = 'workflow_runs_input_size';

/** Whether a statement failed on the run's `input` size check (the driver's `constraint_name`). */
function runInputTooLarge(error: unknown): boolean {
  const e = error as { code?: unknown; constraint_name?: unknown } | null;
  return e?.code === '23514' && e.constraint_name === RUN_INPUT_CHECK;
}

/**
 * Whether the kept inputs fit the run's `input` column. PostgreSQL writes `jsonb` with one space
 * after each `:` and `,`, so each member counts two bytes more than in `JSON.stringify`. It also
 * writes numbers without an exponent (`1e300` is 301 digits): what only the column's own check
 * finds is answered by `runInputTooLarge`.
 */
function fitsRunInput(input: Record<string, Json>): boolean {
  const members = Object.keys(input).length;
  return Buffer.byteLength(JSON.stringify(input)) + 2 * members <= MAX_RUN_INPUT_BYTES;
}

/** The body as a JSON object, else null. */
function jsonObject(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * The calls of this process inside their commit at once. `startRun` reads the published
 * configuration on a connection of its own while the call's transaction holds one; with more open
 * transactions than the tenant pool has connections, every one of them would wait for a
 * connection that only another of them could free. Four keeps two connections each within the
 * pool of ten, with room for every other request.
 */
const COMMITS_AT_ONCE = 4;
let inCommit = 0;
const waiting: (() => void)[] = [];

/** Runs `fn` when one of the `COMMITS_AT_ONCE` places is free; a freed place goes to the next. */
async function inTurn<T>(fn: () => Promise<T>): Promise<T> {
  if (inCommit < COMMITS_AT_ONCE) inCommit += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else inCommit -= 1;
  }
}

/** Thrown inside the commit of a call to roll it back with the answer's status. */
class HookRefusal extends Error {
  constructor(readonly status: 404 | 429) {
    super('incoming call refused');
  }
}

/**
 * Receives one incoming call (design 2.39) and says what to answer. Nothing is written for a
 * refused call but a call skipped for the month's run limit (`429`), which keeps its receipt and
 * the `skipped_limit` count. The secret is opened only here and never leaves this function.
 */
export async function receiveHook(call: HookCall): Promise<HookAnswer> {
  // 1. The body, at most 64 kB.
  const bytes = await readLimited(call.body, MAX_HOOK_BODY_BYTES);
  if (bytes === null) return { status: 413 };

  // 2. The tenant, the hook, its workflow, the keys, the signature and the body.
  const tenantId = call.tenantId;
  if (tenantId === null || !UUID.test(call.hookId)) return NOT_FOUND;
  const hookId = call.hookId.toLowerCase();
  const runtime = hookReceiveHooks.runtime ?? sharedRuntime;
  const state = await runtime.get(tenantId);
  if (state?.status !== 'active') return NOT_FOUND;
  const db = getTenantDb(tenantId);
  const [hook] = await db.read((tx) =>
    tx.query<{ workflow_id: string; secret_box: SecretBox }>(
      `select workflow_id::text as workflow_id, secret_box from tenant.workflow_hooks
        where tenant_id = $1::uuid and id = $2::uuid and disabled_at is null`,
      [tx.tenantId, hookId],
    ),
  );
  if (!hook) return NOT_FOUND;
  const workflowId = hook.workflow_id;
  const inputs = await webhookInputs(tenantId, workflowId);
  if (inputs === null) return NOT_FOUND;
  if (!HOOK_FEATURES.every((key) => state.features.includes(key))) return NOT_FOUND;
  let secret: string | undefined;
  try {
    secret = openSecrets(tenantId, hookId, hook.secret_box).secret;
  } catch {
    return NOT_FOUND;
  }
  if (typeof secret !== 'string' || secret === '') return NOT_FOUND;
  let text: string;
  try {
    // The bytes as sent: a byte-order mark is kept, bytes that are not UTF-8 are refused.
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return NOT_FOUND;
  }
  const checked = verifyWebhookSignature(secret, call.signature, text, new Date());
  if (!checked.ok) return NOT_FOUND;
  const body = jsonObject(text);
  if (body === null) return NOT_FOUND;
  const input = keptInputs(body, inputs);
  if (!fitsRunInput(input)) return { status: 413 };
  const digest = checked.digest;

  // 3 and 4. The rate, the replay, the receipt and the run, in one commit.
  try {
    const done = await inTurn(() =>
      commitChange<{ runId: string | null }>(db, {
        actor: { userId: null, staffId: null, requestId: call.requestId },
        action: 'workflow.hook.receive',
        object: { kind: 'workflow_hook', id: hookId },
        authorize: noCheck,
        validate: noCheck,
        async apply(tx) {
          // A digest seen before is a replay. The digest is an HMAC over the signed time, which
          // is accepted within 300 seconds of the clock, so a digest seen at all was seen within
          // the last 10 minutes. A second call with the same digest at the same moment waits for
          // this one and then finds it.
          const receipt = await tx.query(
            `insert into tenant.workflow_hook_receipts (tenant_id, hook_id, digest)
           values ($1::uuid, $2::uuid, $3)
           on conflict do nothing
           returning digest`,
            [tx.tenantId, hookId, digest],
          );
          if (receipt.length === 0) throw new HookRefusal(404);
          const started = await startRun(
            db,
            tx,
            {
              workflowId,
              trigger: { kind: 'webhook', receiptDigest: digest, input },
              startedBy: null,
              depth: 1,
            },
            { runtime },
          );
          if ('skipped' in started && started.skipped !== 'limit') throw new HookRefusal(404);
          // The endpoint's row is locked last, when nothing but this transaction's own statements
          // is left to run: the calls of one endpoint are counted one after another (each count
          // sees every receipt committed before it), and a call waiting for the lock never holds
          // back the one that has it. This call's own receipt is in the count.
          const locked = await tx.query(
            `select 1 from tenant.workflow_hooks
            where tenant_id = $1::uuid and id = $2::uuid and disabled_at is null for update`,
            [tx.tenantId, hookId],
          );
          if (locked.length === 0) throw new HookRefusal(404);
          const [counted] = await tx.query<{ calls: number }>(
            `select count(*)::int as calls from tenant.workflow_hook_receipts
            where tenant_id = $1::uuid and hook_id = $2::uuid
              and received_at > now() - interval '1 minute'`,
            [tx.tenantId, hookId],
          );
          if (Number(counted?.calls ?? 0) > HOOK_CALLS_PER_MINUTE) throw new HookRefusal(429);
          if ('skipped' in started) return { runId: null };
          await tx.query(
            `update tenant.workflow_hook_receipts set run_id = $4::uuid
            where tenant_id = $1::uuid and hook_id = $2::uuid and digest = $3`,
            [tx.tenantId, hookId, digest, started.runId],
          );
          return { runId: started.runId };
        },
        audit: (r) => ({ hookId, workflowId, runId: r.runId }),
        events: (r) =>
          r.runId === null
            ? [{ topic: 'workflow.run.skip', payload: { workflowId, reason: 'limit' } }]
            : [{ topic: 'workflow.run.start', payload: { workflowId, runId: r.runId } }],
      }),
    );
    return done.runId === null ? { status: 429 } : { status: 202, runId: done.runId };
  } catch (error) {
    if (error instanceof HookRefusal) return { status: error.status };
    if (runInputTooLarge(error)) return { status: 413 };
    throw error;
  }
}
