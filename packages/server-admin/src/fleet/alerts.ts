// The alert engine (track T11D, docs/design/part-11.md section 2.21, autobuild/steps/T11D-contract.md
// section 5). Platform conditions become alerts that reconcile: a rule (`defineAlertRule`) returns
// the conditions true now, each with a key; `evaluateRules` opens a new alert for a new key,
// updates `last_seen_at` and `params` of an open one, and resolves the rule's open alerts whose key
// it did not return. An acknowledged alert stays open until resolved; a resolved condition that
// comes back is a new row. The engine knows no rule: each track defines its own.
//
// Nothing from tenant data reaches an alert's words: every param is checked against the kind its
// rule declares (numbers, codes of a closed list, ids, days, months, times) before anything is
// written, and the title and body come only from the fleet catalog (`text.ts`).
//
// One open alert per key: `platform.alerts_open_key_idx` (unique on `key` where `resolved_at is
// null`) decides between two evaluators at once; the one that loses the insert updates the open
// row (`on conflict ... do update`). A key starts with its rule's code, so one rule never touches
// another rule's alert, and reconcile resolves only rows of the evaluated rule (column `rule`),
// within the restriction of the evaluation.
//
// Some alerts are written by the server of the clients, not by a rule: four by the payment events (migrations
// 5980, 5981 and 5987), which end by a person's decision made outside (a refund in Stripe),
// `billing_end_refused` (5994), `billing_price_untold` and `billing_price_refused` (4246: a price staff gave one
// company that it could not be told of, or that is not on its subscription), which also end by themselves, and
// `billing_price_differs` (4220), written when
// nothing was sold because the price at Stripe is not what our line says. `resolveAlertByHand` closes those
// and no other (`CLOSED_BY_PERSON`, by code). It marks the alert (param `resolvedBy`), which keeps the same
// condition from opening it again (migration 5982); one that ended by itself carries no mark.
// `billing_price_differs` is the exception: closed too early, it opens again at the next try to buy.
//
// Email: a newly opened `critical` or `warning` alert goes once to each address of `ALERT_EMAILS`
// as platform mail (`sendEmail`, `platform: true`, never a `tenantId`, so no `emails_sent` row),
// after its row is committed, with the idempotency key `alert:<alert id>:<address index>`.
// `notified_at` is set when every address was sent; a failed send leaves it null and the next
// evaluation of the still-open alert tries again (the key keeps the provider from sending twice).
// Of the alerts no rule evaluates only those of `MAILED_AS_WRITTEN` are mailed (`mailWrittenAlerts`).
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { QueueReader } from '@erp/db/queue-figures';
import { scrubError, sendEmail } from '@erp/server/adapters';
import { platformNoticeMessage, plausibleAddress } from '@erp/server/emails';
import { staffFallbackBaseUrl } from '../auth/instance.ts';
import { alertEmailText, alertText } from './text.ts';
import type { LeftOut } from './unreached.ts';

export type AlertSeverity = 'info' | 'warning' | 'critical';
export type AlertSubjectKind = 'platform' | 'database' | 'tenant' | 'rollout' | 'operation';
export type AlertParamKind =
  | 'uuid'
  | 'day'
  | 'month'
  | 'time'
  | 'count'
  | 'number'
  | 'databaseId'
  | 'code' // a code somebody else chose, a vendor say: letters, digits and _ only
  | readonly string[]; // a closed list of codes
export type AlertParam = number | string;

export interface AlertCondition {
  key: string;
  subjectId: string | null;
  params: Record<string, AlertParam>;
  /** Default: the rule's code. */
  code?: string;
}

export interface AlertRuleContext {
  now: Date;
  tenantIds?: readonly string[];
  databaseIds?: readonly string[];
  workerIds?: readonly string[];
  /** Only these rollouts (rules of subject kind `rollout`, T11ES02a). */
  rolloutIds?: readonly string[];
  queueOf?: (databaseId: string) => Promise<QueueReader>;
  /** Told each tenant database a rule left out because this process does not reach it. */
  leftOut?: LeftOut;
  /**
   * For a rule of subject kind `database` that could not ask this database: its conditions of the
   * other databases count, and the open alerts of this one are left as they are.
   */
  notReached?: (databaseId: string) => void;
}

export interface AlertRule {
  code: string;
  severity: AlertSeverity;
  subjectKind: AlertSubjectKind;
  everySeconds: number;
  params: Record<string, AlertParamKind>;
  /**
   * For a rule about databases that only some process can judge: the ids this one can speak for now.
   * The rule is evaluated with `databaseIds` set to them, and reconciles only their alerts.
   */
  speaksFor?(ctx: AlertRuleContext): readonly string[] | Promise<readonly string[]>;
  /**
   * Marks a rule that needs a tenant database to say something: the ids it is about. The `rules` part
   * then claims it per database, only those this process reaches, and evaluates it for one at a time
   * (`databaseIds`). A `platform` rule has one alert still: `databaseIds` is where it looks now, and
   * what it answers is about all of them.
   */
  databases?(ctx: AlertRuleContext): readonly string[] | Promise<readonly string[]>;
  evaluate(ctx: AlertRuleContext): Promise<AlertCondition[]>;
}

export interface Alert {
  id: string;
  key: string;
  rule: string;
  severity: AlertSeverity;
  code: string;
  subjectKind: AlertSubjectKind;
  subjectId: string | null;
  params: Record<string, AlertParam>;
  firstSeenAt: string;
  lastSeenAt: string;
  resolvedAt: string | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  notifiedAt: string | null;
  title: string;
  body: string;
  /** True when `resolveAlertByHand` closes it as it stands: open, and of `CLOSED_BY_PERSON`. */
  resolvable: boolean;
}

export interface AlertDeps {
  send?: typeof sendEmail;
  env?: Record<string, string | undefined>;
}

export interface EvaluateRulesOptions {
  rules: readonly AlertRule[];
  now: Date;
  tenantIds?: readonly string[];
  databaseIds?: readonly string[];
  workerIds?: readonly string[];
  /** Restricts the evaluation to these rollouts: `rollout` rules run and reconcile only them. */
  rolloutIds?: readonly string[];
  includePlatform?: boolean;
  /** Passed on to the rules (`AlertRuleContext.queueOf`). */
  queueOf?: (databaseId: string) => Promise<QueueReader>;
  /** Passed on to the rules (`AlertRuleContext.leftOut`). */
  leftOut?: LeftOut;
  deps?: AlertDeps;
}

export interface EvaluateRulesResult {
  opened: number;
  updated: number;
  resolved: number;
  /** Messages sent. */
  emailed: number;
}

const SEVERITIES: readonly AlertSeverity[] = ['info', 'warning', 'critical'];
const SUBJECT_KINDS: readonly AlertSubjectKind[] = [
  'platform',
  'database',
  'tenant',
  'rollout',
  'operation',
];
const NAMED_KINDS = [
  'uuid',
  'day',
  'month',
  'time',
  'count',
  'number',
  'databaseId',
  'code',
] as const;

/** A rule or alert code; also a code of a closed list and a param name (camelCase allowed). */
const CODE = /^[a-z][a-z0-9_]{0,59}$/;
const PARAM_NAME = /^[a-z][A-Za-z0-9]{0,39}$/;
const LIST_CODE = /^[a-z][a-z0-9_]{0,59}$/;
/** A key: the rule's code, then `:`-separated parts of ids, days or codes. */
const KEY_PART = /^[A-Za-z0-9_.-]{1,80}$/;
const KEY_MAX = 300;
/** A subject id: a uuid, a database id, or another id of the platform. */
const SUBJECT_ID = /^[A-Za-z0-9_.:-]{1,200}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const TIME =
  /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;
/** The form of `platform.databases.id`. */
const DATABASE_ID = /^[a-z0-9_]{1,63}$/;
const MAX_PARAMS = 20;
const ALERT_EMAILS_MAX = 50;

/** Severity order of the lists: critical first. */
const RANK: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };

const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

/** True when `day` is a calendar day (`2026-02-30` is not). */
function realDay(day: string): boolean {
  const t = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === day;
}

/** True when `value` fits `kind`. Free text never fits: every kind is a closed form. */
export function fitsParamKind(kind: AlertParamKind, value: unknown): boolean {
  if (Array.isArray(kind)) return typeof value === 'string' && kind.includes(value);
  switch (kind) {
    case 'uuid':
      return isUuid(value);
    case 'day':
      return typeof value === 'string' && DAY.test(value) && realDay(value);
    case 'month':
      return typeof value === 'string' && MONTH.test(value);
    case 'time':
      return (
        typeof value === 'string' &&
        TIME.test(value) &&
        realDay(value.slice(0, 10)) &&
        Number.isFinite(Date.parse(value))
      );
    case 'count':
      return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'databaseId':
      return typeof value === 'string' && DATABASE_ID.test(value);
    case 'code':
      return typeof value === 'string' && LIST_CODE.test(value);
    default:
      return false;
  }
}

function validKind(kind: unknown): kind is AlertParamKind {
  if (Array.isArray(kind)) {
    return (
      kind.length > 0 &&
      kind.length <= 100 &&
      kind.every((c) => typeof c === 'string' && LIST_CODE.test(c))
    );
  }
  return (NAMED_KINDS as readonly unknown[]).includes(kind);
}

/**
 * A rule of the alert engine, checked and frozen: a code (`[a-z][a-z0-9_]*`), a severity, the kind
 * of subject its alerts are about, how often it runs, the kind of each param its conditions carry
 * and `evaluate`. Throws TypeError for a definition that is not one.
 */
export function defineAlertRule(def: AlertRule): AlertRule {
  if (!def || typeof def !== 'object') throw new TypeError('alerts: a rule is an object');
  if (typeof def.code !== 'string' || !CODE.test(def.code) || def.code === 'unknown') {
    throw new TypeError('alerts: a rule code is [a-z][a-z0-9_]*, at most 60 characters');
  }
  if (!SEVERITIES.includes(def.severity)) {
    throw new TypeError(`alerts: rule ${def.code} has an unknown severity`);
  }
  if (!SUBJECT_KINDS.includes(def.subjectKind)) {
    throw new TypeError(`alerts: rule ${def.code} has an unknown subject kind`);
  }
  if (!Number.isSafeInteger(def.everySeconds) || def.everySeconds < 1) {
    throw new TypeError(`alerts: rule ${def.code} runs every whole number of seconds from 1`);
  }
  if (typeof def.evaluate !== 'function') {
    throw new TypeError(`alerts: rule ${def.code} has no evaluate`);
  }
  if (def.speaksFor !== undefined && def.subjectKind !== 'database') {
    throw new TypeError(`alerts: rule ${def.code} speaks for databases but is not about them`);
  }
  if (def.databases !== undefined && !['database', 'platform'].includes(def.subjectKind)) {
    throw new TypeError(`alerts: rule ${def.code} looks at databases but is not about them`);
  }
  const params: Record<string, AlertParamKind> = {};
  const names = Object.keys(def.params ?? {});
  if (names.length > MAX_PARAMS)
    throw new TypeError(`alerts: rule ${def.code} has too many params`);
  for (const name of names) {
    const kind = def.params[name];
    if (!PARAM_NAME.test(name) || !validKind(kind)) {
      throw new TypeError(`alerts: rule ${def.code} declares param ${JSON.stringify(name)} badly`);
    }
    params[name] = Array.isArray(kind) ? Object.freeze([...kind]) : kind;
  }
  return Object.freeze({
    code: def.code,
    severity: def.severity,
    subjectKind: def.subjectKind,
    everySeconds: def.everySeconds,
    params: Object.freeze(params),
    ...(def.speaksFor ? { speaksFor: def.speaksFor } : {}),
    ...(def.databases ? { databases: def.databases } : {}),
    evaluate: def.evaluate,
  });
}

/** A checked condition: what `raiseAlert` writes. */
interface CheckedCondition {
  key: string;
  code: string;
  subjectId: string | null;
  params: Record<string, AlertParam>;
}

/**
 * The condition checked against its rule, or a TypeError naming what is wrong (never a value):
 * the key starts with the rule's code; the code is a code; the subject id is an id; each param is
 * declared and fits its kind.
 */
function checkCondition(rule: AlertRule, condition: AlertCondition): CheckedCondition {
  if (!condition || typeof condition !== 'object') {
    throw new TypeError(`alerts: rule ${rule.code} returned a condition that is not an object`);
  }
  const { key, subjectId } = condition;
  const code = condition.code ?? rule.code;
  if (typeof code !== 'string' || !CODE.test(code) || code === 'unknown') {
    throw new TypeError(`alerts: rule ${rule.code} returned a condition with a bad code`);
  }
  const parts = typeof key === 'string' ? key.split(':') : [];
  if (
    typeof key !== 'string' ||
    key.length > KEY_MAX ||
    parts[0] !== rule.code ||
    !parts.slice(1).every((p) => KEY_PART.test(p))
  ) {
    throw new TypeError(`alerts: rule ${rule.code} returned a key that is not <code>[:<id>...]`);
  }
  if (!(subjectId === null || (typeof subjectId === 'string' && SUBJECT_ID.test(subjectId)))) {
    throw new TypeError(`alerts: rule ${rule.code} returned a subject id that is not an id`);
  }
  const raw = condition.params;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError(`alerts: rule ${rule.code} returned params that are not an object`);
  }
  const params: Record<string, AlertParam> = {};
  for (const name of Object.keys(raw)) {
    if (!Object.hasOwn(rule.params, name)) {
      throw new TypeError(
        `alerts: rule ${rule.code} did not declare param ${JSON.stringify(name)}`,
      );
    }
    const kind = rule.params[name] as AlertParamKind;
    const value = raw[name];
    if (!fitsParamKind(kind, value)) {
      throw new TypeError(`alerts: param ${name} of rule ${rule.code} does not fit its kind`);
    }
    params[name] = value as AlertParam;
  }
  return { key, code, subjectId: subjectId ?? null, params };
}

// ---- rows ----

type AlertRow = {
  id: string;
  key: string;
  rule: string;
  severity: AlertSeverity;
  code: string;
  subject_kind: AlertSubjectKind;
  subject_id: string | null;
  params: Record<string, AlertParam> | string;
  first_seen_at: Date | string;
  last_seen_at: Date | string;
  resolved_at: Date | string | null;
  acknowledged_at: Date | string | null;
  acknowledged_by: string | null;
  notified_at: Date | string | null;
  seen_key: string;
};

const COLUMNS = `id::text as id, key, rule, severity, code, subject_kind, subject_id, params,
  first_seen_at, last_seen_at, resolved_at, acknowledged_at, acknowledged_by::text as acknowledged_by,
  notified_at, to_char(last_seen_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as seen_key`;

const iso = (v: Date | string): string => new Date(v).toISOString();
const isoOrNull = (v: Date | string | null): string | null => (v === null ? null : iso(v));

/**
 * The alerts a person closes, by code: the rule that writes each and, where only one state of it is
 * a person's to settle, the param and value that say so. Everything else ends by itself, a code
 * that is not listed here included, so nobody closes an isolation or health alert by hand.
 */
const CLOSED_BY_PERSON: ReadonlyMap<
  string,
  { rule: string; when?: readonly [param: string, value: string] }
> = new Map([
  ['billing_duplicate', { rule: 'billing_duplicate', when: ['state', 'cancelled'] }],
  ['billing_duplicate_late', { rule: 'billing_duplicate', when: ['state', 'cancelled'] }],
  ['billing_unattached', { rule: 'billing_unattached' }],
  ['billing_unprovisioned', { rule: 'billing_unprovisioned', when: ['reason', 'address_taken'] }],
  ['billing_unmatched', { rule: 'billing_unmatched' }],
  // It ends by itself too, once Stripe has the end or nobody wishes it any more (migration 5994).
  ['billing_end_refused', { rule: 'billing_end_refused' }],
  // Nobody looks at Stripe by itself whether the price is right again (migration 4220).
  ['billing_price_differs', { rule: 'billing_price_differs' }],
  // Both end by themselves too, once the company was told, or pays the price or is not due for it (4246).
  ['billing_price_untold', { rule: 'billing_price_untold' }],
  ['billing_price_refused', { rule: 'billing_price_refused' }],
]);

/** True when an open alert of this rule, code and params is one a person closes. */
export function closedByPerson(
  alert: Pick<Alert, 'rule' | 'code'> & { params: Readonly<Record<string, unknown>> },
): boolean {
  const entry = CLOSED_BY_PERSON.get(alert.code);
  if (!entry || entry.rule !== alert.rule) return false;
  return !entry.when || alert.params[entry.when[0]] === entry.when[1];
}

function alertOf(row: AlertRow): Alert {
  const params = (typeof row.params === 'string' ? JSON.parse(row.params) : row.params) as Record<
    string,
    AlertParam
  >;
  const { title, body } = alertText(row.code, params);
  return {
    id: row.id,
    key: row.key,
    rule: row.rule,
    severity: row.severity,
    code: row.code,
    subjectKind: row.subject_kind,
    subjectId: row.subject_id,
    params,
    firstSeenAt: iso(row.first_seen_at),
    lastSeenAt: iso(row.last_seen_at),
    resolvedAt: isoOrNull(row.resolved_at),
    acknowledgedAt: isoOrNull(row.acknowledged_at),
    acknowledgedBy: row.acknowledged_by,
    notifiedAt: isoOrNull(row.notified_at),
    title,
    body,
    resolvable: row.resolved_at === null && closedByPerson({ ...row, params }),
  };
}

const db = (): SqlRunner => authDb('admin');

// One statement: a new key inserts; an open key (the partial unique index) updates the open row,
// and only when that row is of the same rule. `id = $1` tells which happened.
const RAISE_SQL = `
insert into platform.alerts as a
  (id, key, rule, severity, code, subject_kind, subject_id, params, first_seen_at, last_seen_at)
values ($1::uuid, $2, $3, $4, $5, $6, $7, $8::text::jsonb, $9::timestamptz, $9::timestamptz)
on conflict (key) where resolved_at is null do update set
  last_seen_at = greatest(a.last_seen_at, excluded.last_seen_at),
  params = excluded.params,
  code = excluded.code
where a.rule = excluded.rule
returning ${COLUMNS}`;

async function raiseChecked(
  rule: AlertRule,
  c: CheckedCondition,
  now: Date,
): Promise<{ alert: Alert; opened: boolean; row: AlertRow }> {
  const id = newId();
  const [row] = await db().query<AlertRow>(RAISE_SQL, [
    id,
    c.key,
    rule.code,
    rule.severity,
    c.code,
    rule.subjectKind,
    c.subjectId,
    JSON.stringify(c.params),
    now.toISOString(),
  ]);
  if (!row) {
    // The open row of this key belongs to another rule: never touched.
    throw new TypeError(`alerts: the key of rule ${rule.code} is open under another rule`);
  }
  return { alert: alertOf(row), opened: row.id === id, row };
}

/**
 * Opens the alert of `condition` or, when its key is open, updates its `last_seen_at` and
 * `params`. Throws TypeError, writing nothing, for a param the rule did not declare or one that
 * does not fit its kind, a key that does not start with the rule's code, or a subject id that is
 * not an id.
 */
export async function raiseAlert(
  rule: AlertRule,
  condition: AlertCondition,
  opts: { now: Date },
): Promise<{ alert: Alert; opened: boolean }> {
  const checked = checkCondition(rule, condition);
  const { alert, opened } = await raiseChecked(rule, checked, opts.now);
  return { alert, opened };
}

/** Resolves the open alert of `key`; false when none is open. */
export async function resolveAlert(key: string, opts: { now: Date }): Promise<boolean> {
  if (typeof key !== 'string' || key === '') return false;
  const rows = await db().query(
    `update platform.alerts set resolved_at = $2::timestamptz
      where key = $1 and resolved_at is null returning id`,
    [key, opts.now.toISOString()],
  );
  return rows.length > 0;
}

/**
 * Acknowledges an open alert for `staffId`. A resolved or an already acknowledged alert is
 * returned unchanged (the caller tells them apart by `resolvedAt`); null when there is none.
 */
export async function acknowledgeAlert(
  id: string,
  staffId: string,
  opts: { now: Date },
): Promise<Alert | null> {
  if (!isUuid(staffId)) throw new TypeError('alerts: a staff id is a uuid');
  if (!isUuid(id)) return null;
  const [row] = await db().query<AlertRow>(
    `update platform.alerts set acknowledged_at = $3::timestamptz, acknowledged_by = $2::uuid
      where id = $1::uuid and resolved_at is null and acknowledged_at is null
      returning ${COLUMNS}`,
    [id, staffId, opts.now.toISOString()],
  );
  return row ? alertOf(row) : getAlert(id);
}

export type ResolveByHandResult =
  | { outcome: 'resolved'; alert: Alert }
  | { outcome: 'not_found' | 'already_resolved' | 'not_allowed' };

/**
 * Closes an alert that only a person can settle (`CLOSED_BY_PERSON`). It is read under the lock that
 * writes it, so of two calls at once one closes it, and an alert whose state changed meanwhile is
 * judged by the new state. `audit` runs in the same transaction: when it throws, the alert stays open.
 */
export async function resolveAlertByHand(
  id: string,
  opts: { now: Date; audit: (tx: SqlRunner, alert: Alert) => Promise<void> },
): Promise<ResolveByHandResult> {
  if (!isUuid(id)) return { outcome: 'not_found' };
  return authDb('admin').transaction(async (tx): Promise<ResolveByHandResult> => {
    const [found] = await tx.query<AlertRow>(
      `select ${COLUMNS} from platform.alerts where id = $1::uuid for update`,
      [id],
    );
    if (!found) return { outcome: 'not_found' };
    if (found.resolved_at !== null) return { outcome: 'already_resolved' };
    if (!alertOf(found).resolvable) return { outcome: 'not_allowed' };
    const [row] = await tx.query<AlertRow>(
      `update platform.alerts set resolved_at = $2::timestamptz,
              params = params || '{"resolvedBy": "staff"}'::jsonb
        where id = $1::uuid
        returning ${COLUMNS}`,
      [id, opts.now.toISOString()],
    );
    const alert = alertOf(row as AlertRow);
    await opts.audit(tx, alert);
    return { outcome: 'resolved', alert };
  });
}

/** One alert by id; null when there is none. */
export async function getAlert(id: string): Promise<Alert | null> {
  if (!isUuid(id)) return null;
  const [row] = await db().query<AlertRow>(
    `select ${COLUMNS} from platform.alerts where id = $1::uuid`,
    [id],
  );
  return row ? alertOf(row) : null;
}

// ---- lists ----

export interface ListAlertsInput {
  /** Default `open`. */
  state?: 'open' | 'resolved' | 'all';
  severity?: AlertSeverity;
  /** Alerts about this tenant: its subject, or its `tenantId` param. */
  tenantId?: string;
  cursor?: string | null;
  /** 1 to 100, default 50. */
  limit?: number;
}

export interface AlertPage {
  items: Alert[];
  nextCursor: string | null;
}

interface AlertCursor {
  r: number;
  s: string;
  i: string;
}

/** Thrown for a list cursor that is not one this module wrote. */
export class AlertCursorError extends TypeError {
  constructor() {
    super('alerts: the cursor is not a cursor of this list');
    this.name = 'AlertCursorError';
  }
}

const SEEN_KEY = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

/** True when the cursor's time exists (no month 13, no 30 February), so the query can read it. */
function seenExists(key: string): boolean {
  const ms = key.slice(0, 23);
  const at = new Date(`${ms}Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 23) === ms;
}

function encodeCursor(c: AlertCursor): string {
  return Buffer.from(JSON.stringify(c), 'utf8').toString('base64url');
}

function decodeCursor(text: string): AlertCursor {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    throw new AlertCursorError();
  }
  const c = value as Partial<AlertCursor> | null;
  if (
    !c ||
    typeof c !== 'object' ||
    ![0, 1, 2].includes(c.r as number) ||
    typeof c.s !== 'string' ||
    !SEEN_KEY.test(c.s) ||
    !seenExists(c.s) ||
    !isUuid(c.i)
  ) {
    throw new AlertCursorError();
  }
  return { r: c.r as number, s: c.s, i: c.i };
}

const RANK_SQL = `(case severity when 'critical' then 0 when 'warning' then 1 else 2 end)`;

/**
 * A page of alerts: critical, warning, info, then the latest seen first, then by id; `state`
 * defaults to `open`. `nextCursor` continues after the last item (null on the last page).
 */
export async function listAlerts(input: ListAlertsInput = {}): Promise<AlertPage> {
  const state = input.state ?? 'open';
  if (!['open', 'resolved', 'all'].includes(state)) throw new TypeError('alerts: unknown state');
  const limit = input.limit ?? 50;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new TypeError('alerts: limit is 1 to 100');
  }
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: (n: string) => string, value: unknown): void => {
    params.push(value);
    where.push(sql(`$${params.length}`));
  };
  if (state === 'open') where.push('resolved_at is null');
  if (state === 'resolved') where.push('resolved_at is not null');
  if (input.severity !== undefined) {
    if (!SEVERITIES.includes(input.severity)) throw new TypeError('alerts: unknown severity');
    add((n) => `severity = ${n}`, input.severity);
  }
  if (input.tenantId !== undefined) {
    if (!isUuid(input.tenantId)) return { items: [], nextCursor: null };
    add((n) => `(subject_id = ${n} or params->>'tenantId' = ${n})`, input.tenantId);
  }
  if (input.cursor) {
    const c = decodeCursor(input.cursor);
    params.push(c.r, c.s, c.i);
    const [r, s, i] = [params.length - 2, params.length - 1, params.length].map((n) => `$${n}`);
    where.push(
      `(${RANK_SQL} > ${r}::int or (${RANK_SQL} = ${r}::int and (last_seen_at < ${s}::timestamptz
        or (last_seen_at = ${s}::timestamptz and id > ${i}::uuid))))`,
    );
  }
  params.push(limit + 1);
  const rows = await db().query<AlertRow>(
    `select ${COLUMNS} from platform.alerts
      ${where.length ? `where ${where.join(' and ')}` : ''}
      order by ${RANK_SQL}, last_seen_at desc, id
      limit $${params.length}`,
    params,
  );
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(alertOf),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ r: RANK[last.severity], s: last.seen_key, i: last.id })
        : null,
  };
}

// ---- email ----

/**
 * The addresses of `ALERT_EMAILS` (comma separated): trimmed, in lower case, distinct, in their
 * order. An entry that is not a plausible address (the check of the sending code) is left out
 * with a log line naming its position, never its text; at most 50 addresses.
 */
export function alertEmails(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env.ALERT_EMAILS ?? '';
  const out: string[] = [];
  raw.split(',').forEach((entry, index) => {
    const address = entry.trim().toLowerCase();
    if (address === '') return;
    if (!plausibleAddress(address)) {
      console.warn(`fleet: alert_emails.implausible entry ${index + 1} left out`);
      return;
    }
    if (!out.includes(address)) out.push(address);
  });
  if (out.length > ALERT_EMAILS_MAX) {
    console.warn(`fleet: alert_emails.too_many only the first ${ALERT_EMAILS_MAX} are used`);
    return out.slice(0, ALERT_EMAILS_MAX);
  }
  return out;
}

/** The link of an alert in the admin app (a deferred screen). */
export const alertLink = (id: string): string =>
  `${staffFallbackBaseUrl()}/alerts?id=${encodeURIComponent(id)}`;

/** Where the email of an alert leads: to the page where it is settled, for most the alert itself. */
function mailLinkOf(alert: Alert): { link: string; to: 'alert' | 'plan' } {
  const { planKey } = alert.params;
  if (alert.code === 'billing_price_differs' && typeof planKey === 'string') {
    return { link: `${staffFallbackBaseUrl()}/plans/${encodeURIComponent(planKey)}`, to: 'plan' };
  }
  return { link: alertLink(alert.id), to: 'alert' };
}

const notifies = (severity: AlertSeverity): boolean =>
  severity === 'critical' || severity === 'warning';

/**
 * Emails one committed alert to every address; `notified_at` is set when every address was
 * sent. Returns the messages sent. A failed send is logged and left for the next evaluation; so is one
 * that `signal` ends, of which nobody knows whether it went out: the same key sends it once.
 */
async function notifyAlert(
  alert: Alert,
  addresses: readonly string[],
  send: typeof sendEmail,
  now: Date,
  signal?: AbortSignal,
): Promise<number> {
  const { link, to: page } = mailLinkOf(alert);
  const { linkLabel, reason } = alertEmailText('en', page);
  let sent = 0;
  let failed = false;
  for (const [index, to] of addresses.entries()) {
    try {
      const content = await platformNoticeMessage(to, {
        title: alert.title,
        body: alert.body,
        link,
        linkLabel,
        reason,
      });
      await send({
        ...content,
        platform: true,
        idempotencyKey: `alert:${alert.id}:${index}`,
        ...(signal ? { signal } : {}),
      });
      sent++;
    } catch (error) {
      failed = true;
      console.error(
        `fleet: alert.email_failed alert ${alert.id} address ${index + 1} ${scrubError(error)}`,
      );
    }
  }
  if (!failed) {
    try {
      await db().query(
        `update platform.alerts set notified_at = $2::timestamptz
          where id = $1::uuid and notified_at is null`,
        [alert.id, now.toISOString()],
      );
    } catch (error) {
      // Sent but not marked: the next evaluation sends again under the same keys.
      console.error(`fleet: alert.notified_failed alert ${alert.id} ${scrubError(error)}`);
    }
  }
  return sent;
}

/**
 * The rules whose alerts are written by a function of the database and mailed all the same. The other
 * payment alerts are looked at every working day instead (docs/RUNBOOK.md); these cannot wait for that: a plan
 * is not sold while the first is open, and of the others a price was promised to a company that it is not told
 * of or does not pay, of which the next bill can come before the next working day.
 */
const MAILED_AS_WRITTEN = [
  'billing_price_differs',
  'billing_price_untold',
  'billing_price_refused',
] as const;
/** The most one call mails; the next one goes on. */
const MAILED_AT_ONCE = 20;
/** One call waits no longer than this for the mail: the rest of the tick has work of its own. */
const MAIL_MS = 5_000;

/**
 * Emails the open alerts of `MAILED_AS_WRITTEN` that nobody was told of yet, as `evaluateRules` does with
 * its own; once each, and again after a failed send. Nothing is opened or closed. The newest come first,
 * so that some that fail every time hold up no other. Each is read again before its mail, as it may have
 * been closed, or got another reason, while the ones before it were sent. It ends after `forMs`, at most
 * `MAIL_MS`: what was not sent by then is left for the next call. Returns the messages sent.
 */
export async function mailWrittenAlerts(opts: {
  now: Date;
  forMs?: number;
  deps?: AlertDeps;
}): Promise<number> {
  const addresses = alertEmails(opts.deps?.env ?? process.env);
  if (addresses.length === 0) return 0;
  const forMs = Math.max(0, Math.floor(Math.min(MAIL_MS, opts.forMs ?? MAIL_MS)));
  const signal = AbortSignal.timeout(forMs);
  const open = `resolved_at is null and notified_at is null and severity in ('critical', 'warning')`;
  const waiting = await db().query<{ id: string }>(
    `select id::text as id from platform.alerts
      where ${open} and rule = any($1::text[])
      order by first_seen_at desc, id
      limit ${MAILED_AT_ONCE}`,
    [[...MAILED_AS_WRITTEN]],
  );
  let sent = 0;
  for (const { id } of waiting) {
    if (signal.aborted) break;
    const [row] = await db().query<AlertRow>(
      `select ${COLUMNS} from platform.alerts where id = $1::uuid and ${open}`,
      [id],
    );
    if (!row) continue;
    const send = opts.deps?.send ?? sendEmail;
    sent += await notifyAlert(alertOf(row), addresses, send, opts.now, signal);
  }
  return sent;
}

// ---- evaluation ----

/** Whether `rule` runs under the restriction, and the subject ids it reconciles (null: all). */
function scopeOf(
  rule: AlertRule,
  opts: EvaluateRulesOptions,
): { runs: boolean; subjects: readonly string[] | null } {
  const restricted =
    opts.tenantIds !== undefined ||
    opts.databaseIds !== undefined ||
    opts.workerIds !== undefined ||
    opts.rolloutIds !== undefined;
  if (!restricted) return { runs: true, subjects: null };
  switch (rule.subjectKind) {
    case 'tenant':
      return opts.tenantIds !== undefined
        ? { runs: true, subjects: opts.tenantIds }
        : { runs: false, subjects: null };
    case 'database':
      return opts.databaseIds !== undefined
        ? { runs: true, subjects: opts.databaseIds }
        : { runs: false, subjects: null };
    case 'platform':
      return { runs: opts.includePlatform === true, subjects: null };
    case 'rollout':
      return opts.rolloutIds !== undefined
        ? { runs: true, subjects: opts.rolloutIds }
        : { runs: false, subjects: null };
    default:
      return { runs: false, subjects: null };
  }
}

/**
 * Evaluates `rules` and reconciles their alerts (design 2.21): each condition returned is opened
 * or updated, and the open alerts of the rule (within the restriction) whose key it did not return
 * are resolved. A rule that throws, or returns a condition that does not fit it, writes nothing and
 * resolves nothing; one that names a database it could not ask (`notReached`) resolves nothing of
 * that database. Under a restriction (`tenantIds`, `databaseIds`, `workerIds`, `rolloutIds`), a
 * `tenant` rule runs only with `tenantIds` and reconciles only alerts about those tenants, a
 * `database` rule only with `databaseIds` and those databases, a `rollout` rule only with
 * `rolloutIds` and those rollouts, a `platform` rule only with `includePlatform`, and any other
 * rule not at all. A rule with `speaksFor` is restricted to those databases as well. Then newly
 * opened critical and warning alerts not yet notified are emailed to `ALERT_EMAILS`.
 */
export async function evaluateRules(opts: EvaluateRulesOptions): Promise<EvaluateRulesResult> {
  const result: EvaluateRulesResult = { opened: 0, updated: 0, resolved: 0, emailed: 0 };
  const toNotify: Alert[] = [];
  const ctx: AlertRuleContext = {
    now: opts.now,
    ...(opts.tenantIds !== undefined ? { tenantIds: opts.tenantIds } : {}),
    ...(opts.databaseIds !== undefined ? { databaseIds: opts.databaseIds } : {}),
    ...(opts.workerIds !== undefined ? { workerIds: opts.workerIds } : {}),
    ...(opts.rolloutIds !== undefined ? { rolloutIds: opts.rolloutIds } : {}),
    ...(opts.queueOf ? { queueOf: opts.queueOf } : {}),
    ...(opts.leftOut ? { leftOut: opts.leftOut } : {}),
  };
  for (const rule of opts.rules) {
    const { runs, subjects: scope } = scopeOf(rule, opts);
    if (!runs) continue;
    let subjects = scope;
    let checked: CheckedCondition[];
    const notReached = new Set<string>();
    try {
      if (rule.speaksFor) {
        const own = await rule.speaksFor(ctx);
        subjects = own.filter((id) => scope === null || scope.includes(id));
        if (subjects.length === 0) continue;
      }
      const conditions = await rule.evaluate({
        ...ctx,
        ...(rule.speaksFor && subjects ? { databaseIds: subjects } : {}),
        notReached: (databaseId) => void notReached.add(databaseId),
      });
      if (!Array.isArray(conditions)) throw new TypeError('alerts: a rule returns an array');
      const byKey = new Map<string, CheckedCondition>();
      for (const condition of conditions) {
        const c = checkCondition(rule, condition);
        // A condition outside the restriction is not this evaluation's.
        if (subjects !== null && (c.subjectId === null || !subjects.includes(c.subjectId)))
          continue;
        byKey.set(c.key, c);
      }
      checked = [...byKey.values()];
    } catch (error) {
      console.error(`fleet: alert.rule_failed rule ${rule.code} ${scrubError(error)}`);
      continue;
    }
    try {
      for (const c of checked) {
        const { alert, opened } = await raiseChecked(rule, c, opts.now);
        if (opened) result.opened++;
        else result.updated++;
        if (notifies(alert.severity) && alert.notifiedAt === null) toNotify.push(alert);
      }
      const keys = checked.map((c) => c.key);
      const params: unknown[] = [rule.code, keys, opts.now.toISOString()];
      let within = '';
      if (subjects !== null) {
        params.push([...subjects]);
        within = 'and subject_id = any($4::text[])';
      }
      if (notReached.size > 0) {
        params.push([...notReached]);
        within += ` and not (coalesce(subject_id, '') = any($${params.length}::text[]))`;
      }
      const resolved = await db().query(
        `update platform.alerts set resolved_at = $3::timestamptz
          where rule = $1 and resolved_at is null and not (key = any($2::text[])) ${within}
          returning id`,
        params,
      );
      result.resolved += resolved.length;
    } catch (error) {
      console.error(`fleet: alert.reconcile_failed rule ${rule.code} ${scrubError(error)}`);
    }
  }

  if (toNotify.length > 0) {
    const addresses = alertEmails(opts.deps?.env ?? process.env);
    if (addresses.length > 0) {
      const send = opts.deps?.send ?? sendEmail;
      for (const alert of toNotify) {
        result.emailed += await notifyAlert(alert, addresses, send, opts.now);
      }
    }
  }
  return result;
}
