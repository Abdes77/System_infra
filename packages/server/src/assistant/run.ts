// The second door to the client API (docs/design/part-46.md D2 and 4.1): `runAction` runs one
// procedure inside the server as the signed-in user of `ctx`, behind the same gate and through the
// same handler as a request of `/api/rpc/*`. No model is called here.
//
// What it trusts its caller for:
// - The word `approval`. `confirmed` must mean that this user confirmed exactly this stored input,
//   `permit` that `decide` said `run`; who stores, confirms and decides keeps that true. A `read`
//   row needs neither: run it with `none`, which also works while staff has saves asked.
// - A fresh `ctx`: the features, the roles and the session are those of the request it came from.
// - The limits a request is charged for (request rate, the cap on database work set per request).
import { contract, contractToJson, type JsonValue, type ProcedureMeta } from '@erp/api-contract';
import { isDbUnavailable } from '@erp/db';
import {
  type AnyProcedure,
  call,
  getRouter,
  isProcedure,
  ORPCError,
  type Router,
  ValidationError,
} from '@orpc/server';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER } from '../context.ts';
import { neutral } from '../knowledge/model.ts';
import type { RequestContext, TenantContext } from '../middleware/context.ts';
import { serviceUnavailableError } from '../middleware/errors.ts';
import { type GateDeps, type GateRefusal, gateProcedure } from '../middleware/gate.ts';
import { hostingRefusal, logDatabaseMismatch } from '../middleware/hosting.ts';
import { busyRefusal, reportable } from '../middleware/procedure-errors.ts';
import { type ErrorReporter, reportError } from '../middleware/report.ts';
// Read inside the functions only: a procedure may call this file, which makes the import a circle.
import { procedures } from '../procedures/index.ts';
import { type AssistantMode, assistantMode } from './mode.ts';
import { idsOf, mergeGrounds } from './rules/grounds.ts';
import { type ActionClass, type ActionRule, type Grounds, ruleOf } from './rules/index.ts';
import { visibleText } from './unseen.ts';

export type ActionResult =
  | { ok: true; output: unknown; grounds: Grounds | 'overflow' }
  | { ok: false; code: string; issues?: unknown };
/** Who allowed the run: nobody, the user for exactly this input, or a permit (`decide`: `run`). */
export type Approval = 'none' | 'confirmed' | 'permit';
export interface RunDeps {
  /** The handlers; default those of the client API. */
  router?: Router<never, RequestContext>;
  /** Receives every error answered as `INTERNAL`; default `reportError`. */
  report?: ErrorReporter;
  holdsGrant?: GateDeps['holdsGrant'];
  /** The mode staff set for everyone; default the one of this process. */
  mode?: typeof assistantMode;
}

type OfferedRule = Exclude<ActionRule, { class: 'never' }>;
type OfferedClass = Exclude<ActionClass, 'never'>;
/** An action the assistant may offer: its row, and what the contract says of its procedure. */
export interface OfferedAction {
  rule: OfferedRule;
  meta: ProcedureMeta;
  /** The JSON Schema of the input; null for a procedure without one. */
  input: JsonValue;
}

let described: ReadonlyMap<string, Pick<OfferedAction, 'meta' | 'input'>> | undefined;
/** Every procedure of the contract by its path, described once per process. */
export function contractProcedures() {
  described ??= new Map(
    contractToJson(contract).procedures.map((p) => [
      p.path,
      { meta: p.meta as unknown as ProcedureMeta, input: p.input },
    ]),
  );
  return described;
}

/**
 * The action of a path; null without a row, with a row of class `never`, and for a procedure that
 * is not of scope `tenant` or loads its access itself. A caller must not tell these apart: the
 * assistant refuses, it does not describe.
 */
export function offeredAction(path: string): OfferedAction | null {
  const rule = ruleOf(path);
  if (rule === undefined || rule.class === 'never') return null;
  const procedure = contractProcedures().get(path);
  // The gate judges neither (its head comment); the request path does before it.
  if (procedure?.meta.scope !== 'tenant' || procedure.meta.access !== undefined) return null;
  return { rule, ...procedure };
}

/**
 * Whether the assistant does nothing for a context: support staff in the workspace, a preview
 * (either header, whatever it says), a program with an API key, or no member of a tenant (a portal
 * visitor).
 */
export function outsideAssistant(ctx: TenantContext): boolean {
  if (!ctx.user || !ctx.tenant || !ctx.store || ctx.apiKey) return true;
  if (ctx.actor.staffId) return true;
  return ctx.headers.has(PREVIEW_HEADER) || ctx.headers.has(PREVIEW_ROLES_HEADER);
}

function approves(approval: Approval, rule: OfferedRule): boolean {
  switch (approval) {
    case 'confirmed':
      return true;
    case 'permit':
      // A `write` row without `covers` is one no permit can name, so none allows it.
      return rule.class === 'read' || (rule.class === 'write' && rule.covers !== undefined);
    case 'none':
      return rule.class === 'read';
    default:
      return false;
  }
}

/** Why the mode staff set for everyone stops this run; null when it does not. */
function stopOf(mode: AssistantMode, approval: Approval, rowClass: OfferedClass): string | null {
  switch (mode) {
    case 'on':
      return null;
    case 'ask_always':
      return approval === 'permit' ? 'NOT_APPROVED' : null;
    case 'read_only':
      return rowClass === 'read' ? null : 'ASSISTANT_OFF';
    default:
      return 'ASSISTANT_OFF';
  }
}

const refusal = (code: string, issues?: unknown): ActionResult =>
  issues === undefined ? { ok: false, code } : { ok: false, code, issues };

/**
 * What an error of the contract says beside its code; never its message, and never the stored
 * record a refused save answers (`current`): a failure names no `grounds`, so whoever keeps it
 * would keep values of a record nobody checks again. The record is read again instead.
 */
function issuesOf(error: ORPCError<string, unknown>): unknown {
  // The schema refused the input: the cause holds the input itself, the messages may quote it.
  if (error.cause instanceof ValidationError) {
    return error.cause.issues.map((issue) => ({
      path: (issue.path ?? [])
        .map((part) => String(typeof part === 'object' ? part.key : part))
        .join('.'),
      code: 'code' in issue && typeof issue.code === 'string' ? issue.code : 'invalid',
    }));
  }
  if (error.code === 'VALIDATION') return (error.data as { issues?: unknown } | undefined)?.issues;
  if (error.code !== 'CONFLICT') return error.data;
  const { current: _, ...rest } = (error.data ?? {}) as Record<string, unknown>;
  return Object.keys(rest).length === 0 ? undefined : rest;
}

/** Hands an error to the reporter; never awaited, and a failing reporter changes nothing. */
function reported(error: unknown, requestId: string, report: ErrorReporter): void {
  try {
    Promise.resolve(report(error, { requestId })).catch(() => {});
  } catch {
    // A reporter that throws at once changes no answer either.
  }
}

/** The gate did not let the user call a procedure. */
export class GateRefusedError extends Error {
  constructor(readonly refusal: GateRefusal) {
    super(`refused: ${refusal.code}`);
    this.name = 'GateRefusedError';
  }
}

/** The answer for what the gate or the handler threw, as `procedureErrors` has it for a request. */
function failure(thrown: unknown, requestId: string, report: ErrorReporter): ActionResult {
  if (thrown instanceof GateRefusedError) return refusal(thrown.refusal.code, thrown.refusal.data);
  const moving = hostingRefusal(thrown);
  if (moving) return refusal('TENANT_MOVING', moving);
  logDatabaseMismatch(thrown);
  const error = busyRefusal(thrown) ?? thrown;
  if (error instanceof ORPCError && !reportable(error)) return refusal(error.code, issuesOf(error));
  reported(error, requestId, report);
  if (isDbUnavailable(error)) {
    const lost = serviceUnavailableError();
    return refusal(lost.code, lost.data);
  }
  return refusal('INTERNAL');
}

/**
 * The answer of the procedure `path` to the user of `ctx`: behind the gate and through the same
 * handler as a request. It throws `GateRefusedError`, and whatever the handler throws.
 */
export async function callAsUser(
  ctx: TenantContext,
  path: string,
  meta: ProcedureMeta,
  input: unknown,
  deps: Pick<RunDeps, 'router' | 'holdsGrant'> = {},
): Promise<unknown> {
  // A copy, as every request has a context of its own: what a handler sets on it is not there
  // for the next action.
  const context: TenantContext = { ...ctx };
  const refused = await gateProcedure(context, meta, { holdsGrant: deps.holdsGrant });
  if (refused) throw new GateRefusedError(refused);

  const segments = path.split('.');
  const procedure = getRouter(deps.router ?? procedures, segments);
  // A procedure of the contract without a handler: the request path does not find it either.
  if (!isProcedure(procedure)) throw new ORPCError('NOT_FOUND');
  return call(procedure as AnyProcedure, input, { context, path: segments });
}

/**
 * Runs the action `path` with `input` as the user of `ctx`. It never throws: every refusal and
 * every failure is `{ ok: false, code }`. The head comment says what `approval` promises.
 */
export async function runAction(
  ctx: TenantContext,
  path: string,
  input: unknown,
  approval: Approval,
  deps: RunDeps = {},
): Promise<ActionResult> {
  if (outsideAssistant(ctx)) return refusal('FORBIDDEN');

  const action = offeredAction(path);
  if (action === null) return refusal('NOT_FOUND');
  const { rule, meta } = action;

  if (!approves(approval, rule)) return refusal('NOT_APPROVED');

  try {
    const stop = stopOf(await (deps.mode ?? assistantMode)(), approval, rule.class);
    if (stop !== null) return refusal(stop);

    // Whoever calls gives the answer to a model: a handler that has to know reads `toModel`, also
    // in the context with the access read again (`freshAccess`).
    const again = ctx.freshAccess;
    const freshAccess = again && (async () => ({ ...(await again()), toModel: true }));
    let told: Grounds | undefined;
    const tellRecords = (typeId: string, ids: readonly string[]) => {
      told = mergeGrounds(told ?? {}, idsOf(typeId, ids));
    };
    const context = { ...ctx, toModel: true, freshAccess, tellRecords };
    const output = await callAsUser(context, path, meta, input, deps);
    return { ok: true, output, grounds: groundsOfRun(action, output, input, told) };
  } catch (thrown) {
    return failure(thrown, ctx.requestId, deps.report ?? reportError);
  }
}

/**
 * The records an output holds; what a save answers can hold a record nobody named. A stored answer
 * is shown again after its records were checked, and nothing checks a grant again: what stands
 * behind one is therefore `overflow`, whatever the row says.
 */
function groundsOfRun(
  { rule, meta }: OfferedAction,
  output: unknown,
  input: unknown,
  told: Grounds | undefined,
): Grounds | 'overflow' {
  if (rule.class !== 'read' || meta.grant !== undefined) return 'overflow';
  if (rule.grounds === 'none') return {};
  return rule.grounds === 'overflow' ? 'overflow' : rule.grounds(output, input, told);
}

/** The most characters of one text, and of the whole, that a model is given of an output. */
const MODEL_TEXT_MAX = 500;
const MODEL_OUTPUT_MAX = 8_000;
const TEXT_MARK = '…';
const OUTPUT_MARK = '… [cut: the output is longer]';

/** At most `max` characters, `mark` (its end when cut) included; never half a surrogate pair. */
export function cutText(value: string, max: number, mark = ''): string {
  if (value.length <= max) return value;
  const end = max - mark.length;
  const last = value.charCodeAt(end - 1);
  return value.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end) + mark;
}

const modelText = (value: string): string =>
  cutText(visibleText(neutral(value)), MODEL_TEXT_MAX, TEXT_MARK);

/** The members of an object with the keys a model is given; two that became equal are both kept. */
function modelMembers(value: object): Record<string, unknown> {
  const out = new Map<string, unknown>();
  for (const [name, member] of Object.entries(value)) {
    const key = modelText(name);
    let free = key;
    for (let n = 2; out.has(free); n += 1) free = `${key} (${n})`;
    out.set(free, member);
  }
  return Object.fromEntries(out);
}

/**
 * An output as JSON text for a model: every text and every key without `<`, `>` and half
 * characters, with what a person would not see as an escape, and cut to 500 characters, the whole cut to 8,000 with a mark at its end.
 */
export function forModel(output: unknown): string {
  const json = JSON.stringify(output, (_key, value: unknown) => {
    if (typeof value === 'string') return modelText(value);
    if (typeof value === 'bigint') return String(value);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
    return modelMembers(value);
  });
  // `undefined`, the answer of a procedure that says nothing, has no JSON text.
  return cutText(json ?? 'null', MODEL_OUTPUT_MAX, OUTPUT_MARK);
}
