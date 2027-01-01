// staffAudit (docs/ARCHITECTURE.md section 13, R21): every staff procedure that changes something
// leaves one `platform.staff_audit` row: the staff id, the procedure (`action`), its target and a
// summary of its input. `createAdminApp` gives every handler an audit scope (`context.audit`):
//   - a handler that writes in a transaction of its own calls `context.audit.record(tx)` inside it,
//     so the row commits or rolls back with the change;
//   - otherwise the app writes the row itself once the procedure has answered with success.
// A refused or failed procedure (any answer but 2xx) leaves no row written by the app. The row of
// a request has one id, and writing it again is a no-op: after a success the app writes it once
// more, so a row recorded in a transaction that rolled back (a retry, a caught failure) is not lost.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';

/**
 * The procedures of the staff contract that change nothing. Every other procedure is audited, so a
 * procedure added to the contract is audited until it is listed here.
 */
export const READ_ONLY_PROCEDURES: ReadonlySet<string> = new Set([
  'staff.me',
  'staff.settingPresets.list',
  'staff.settingPresets.modules',
  'staff.playbooks.list',
  'staff.intakeProfiles.offers',
  'staff.intakeProfiles.offer',
  'staff.intakeProfiles.list',
  'staff.intakeProfiles.get',
  'staffRoles.list',
  'staffUsers.list',
  'tenants.list',
  'tenants.get',
  'tenants.plans',
  'templates.list',
  'templates.get',
  'templates.draftGet',
  'templates.versions',
  'upgrades.candidates',
  'upgrades.plan',
  'tenantConfig.draftGet',
  'tenantConfig.versions',
  'overrides.get',
  'audit.list',
  'usage.daily',
  'limits.report',
  'recordStorage.tenant',
  'recordTypeMoves.list',
  'recordTypeMoves.settings',
  'totalsRollups.tenant',
  'reporting.status',
  'emailOps.domains',
  'emailOps.paused',
  'connectorTypes.list',
  'credits.months',
  'credits.month',
  'credits.schedule',
  'jobs.overview',
  'jobs.failures',
  'tenantRestore.get',
  'tenantRestore.list',
  'plans.list',
  'plans.get',
  'billingPolicies.list',
  'trials.offers.list',
  'fleet.overview',
  'fleet.health',
  'alerts.list',
  'isolation.checks',
  'design.platformGet',
  'advertisingFunds.fees.list',
  'advertisingFunds.funds.get',
  'advertisingFunds.funds.list',
  'advertisingFunds.funds.compare',
  'assistantSwitch.get',
  'personalSwitch.get',
  'lifecycle.retention',
  'lifecycle.operations',
  'lifecycle.certificate',
  'lifecycle.archives',
  'lifecycle.archiveRuns',
  'rollouts.list',
  'rollouts.get',
  'rollouts.targets',
  'changeSets.list',
  'changeSets.get',
  'changeSets.preview',
  'experiments.list',
  'experiments.get',
  'experiments.events',
  'experiments.report',
  'experiments.forecast',
  'finder.catalogue.list',
  'finder.changes.list',
  'finder.removals.list',
  'advertisingManagers.list',
  'payments.refunds.open',
  'automations.list',
  'automations.tenantSwitches',
  'automations.get',
  'automations.versions',
  'automations.differences',
  'automations.events',
]);

/** True when the procedure (dotted path, `tenants.create`) changes something and is audited. */
export const changesSomething = (procedure: string): boolean =>
  !READ_ONLY_PROCEDURES.has(procedure);

export interface StaffAuditEntry {
  /** The row id, one per request: writing the same id twice leaves one row. */
  id: string;
  /** Null for work no staff member started (the monthly run of the service credits). */
  staffId: string | null;
  /** The dotted procedure path, stored as `action`. */
  procedure: string;
  target: string | null;
  /** The summary of the input (`summarizeInput`). */
  input: Record<string, unknown> | null;
  requestId: string;
  /** More fields of `detail` (the Stripe ids of a deleted tenant); left out when absent. */
  detail?: Record<string, unknown>;
}

/** What stands in an audit row for a character the database cannot store (U+FFFD). */
const UNSTORABLE = '\uFFFD';
/** Half a surrogate pair: a high half without its low half after it, or a low half on its own. */
const HALF_PAIR = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/**
 * Text as a `text` column can hold it: a NUL character and half a surrogate pair become U+FFFD.
 * PostgreSQL refuses the first, and the driver would silently rewrite the second.
 */
export function storableText(text: string): string {
  return text.replace(HALF_PAIR, UNSTORABLE).replaceAll('\u0000', UNSTORABLE);
}

/**
 * JSON text as `jsonb` can hold it. `jsonb` refuses the escapes `\u0000` and half a surrogate pair
 * (`\ud800` to `\udfff`; `JSON.stringify` writes a whole pair as the character itself), and a
 * refused row would leave a change that already committed without its audit row. Staff choose the
 * input, also fields the contract does not know, and the cut of a long text can halve a pair, so
 * every such escape, in a key or a value, becomes U+FFFD. The pattern reads each escape from its
 * backslash, so the text `\\u0000` (an escaped backslash, then `u0000`) is kept.
 */
export function storableJson(json: string): string {
  return json.replace(/\\(?:u(?:0000|[dD][89a-fA-F][0-9a-fA-F]{2})|[\s\S])/g, (found) =>
    found.length === 6 ? UNSTORABLE : found,
  );
}

/**
 * Writes one audit row on `conn` (default: the admin role's platform connection); a row with the
 * same id already there is kept and nothing is written. Whatever the input held, the row can be
 * stored (`storableText`, `storableJson`): an input must never be able to stop its own audit row.
 */
export async function staffAudit(entry: StaffAuditEntry, conn?: SqlRunner): Promise<void> {
  const db = conn ?? authDb('admin');
  await db.query(
    `insert into platform.staff_audit (id, staff_id, action, target, detail)
     values ($1, $2, $3, $4, $5::text::jsonb)
     on conflict (id) do nothing`,
    [
      entry.id,
      entry.staffId,
      entry.procedure,
      entry.target === null ? null : storableText(entry.target),
      storableJson(
        JSON.stringify({ input: entry.input, requestId: entry.requestId, ...entry.detail }),
      ),
    ],
  );
}

/** Writes an audit row; must write nothing when a row with `entry.id` exists (see `staffAudit`). */
export type StaffAuditWriter = (entry: StaffAuditEntry, conn?: SqlRunner) => Promise<void>;

const MAX_TEXT = 200;
const MAX_LIST = 20;

function summarizeValue(value: unknown): unknown {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
  }
  if (Array.isArray(value)) {
    const scalars = value.every(
      (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v),
    );
    if (scalars && value.length <= MAX_LIST) return value.map(summarizeValue);
    return `[${value.length} items]`;
  }
  if (typeof value === 'object') return '{…}';
  return null;
}

/** What stands in an audit row for an input field of `REDACTED_INPUT`. */
export const REDACTED = '[redacted]';

/**
 * Top-level input fields an audit row records as set (`"[redacted]"`) but never with their value,
 * per procedure: a preset value of module settings may hold anything a setting declares, a request
 * to the builder help or to a playbook's research anything a person writes, a playbook document
 * or the content of an automation's version stays in its own table, and a manager credential of an
 * advertising platform is a secret.
 */
export const REDACTED_INPUT: Readonly<Record<string, readonly string[]>> = {
  'staff.settingPresets.set': ['value'],
  // Headers of a workspace's file: a withdrawn one must not stand here for ever (design part 40, L7).
  'staff.intakeProfiles.publish': ['confirmHeaders'],
  // What a person asks the model is never kept (design part 13, T13E).
  'templates.aiPropose': ['description'],
  // Why money was put in or taken out stands in the tenant's ledger, not beside its amount here.
  'advertisingFunds.funds.adjust': ['reason'],
  // The content of a version is kept with the test alone, and so are the words of a tenant's test:
  // this log is on the platform's side. The row names the test by its id.
  'experiments.create': ['versions', 'goals', 'name', 'subject', 'key'],
  'staff.playbooks.generate': ['description'],
  'staff.playbooks.edit': ['document'],
  'advertisingManagers.setCredential': ['refreshToken'],
  'automations.write': ['content'],
};

/**
 * Top-level input fields an audit row does not even record as set, per procedure: a later page of
 * `personalData.export` exists only when there was something, which no log may say.
 */
export const UNKEPT_INPUT: Readonly<Record<string, readonly string[]>> = {
  'personalData.export': ['cursor'],
};

const fieldsOf = (
  map: Readonly<Record<string, readonly string[]>>,
  procedure: string | undefined,
): readonly string[] =>
  procedure !== undefined && Object.hasOwn(map, procedure) ? (map[procedure] ?? []) : [];

/**
 * The input as the audit row keeps it: top-level fields, long texts cut, long or nested lists and
 * objects replaced by their size, the fields `REDACTED_INPUT` names for `procedure` replaced by
 * `"[redacted]"` and those of `UNKEPT_INPUT` left out. Record data never travels in a staff
 * procedure's input.
 */
export function summarizeInput(input: unknown, procedure?: string): Record<string, unknown> | null {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return null;
  const redacted = fieldsOf(REDACTED_INPUT, procedure);
  const unkept = fieldsOf(UNKEPT_INPUT, procedure);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (unkept.includes(key)) continue;
    if (redacted.includes(key)) out[key] = REDACTED;
    else if (value !== undefined) out[key] = summarizeValue(value);
  }
  return out;
}

/**
 * What a procedure acts on, from its input: `rollout:<id>`, `changeSet:<id>` (checked first, so a
 * rollback naming `tenantIds` is still `rollout:<id>`), `tenant:<id>`, `template:<id>`,
 * `tenants:<a,b>`, `staff:<id>`.
 */
export function targetOf(input: unknown): string | null {
  if (input === null || typeof input !== 'object') return null;
  const i = input as Record<string, unknown>;
  if (typeof i.rolloutId === 'string') return `rollout:${i.rolloutId}`;
  if (typeof i.changeSetId === 'string') return `changeSet:${i.changeSetId}`;
  if (typeof i.tenantId === 'string') return `tenant:${i.tenantId}`;
  if (typeof i.templateId === 'string') return `template:${i.templateId}`;
  if (Array.isArray(i.tenantIds)) return `tenants:${i.tenantIds.map(String).join(',')}`;
  if (typeof i.subdomain === 'string') return `subdomain:${i.subdomain}`;
  if (typeof i.staffId === 'string') return `staff:${i.staffId}`;
  if (typeof i.key === 'string') return `key:${i.key}`;
  return null;
}

/** The audit of one request, as handlers see it in `context.audit`. */
export interface StaffAuditScope {
  /** The staff member of the request, whom the audit row names. */
  readonly staffId: string;
  /**
   * The dotted procedure path of the request (`tenants.export`), audited or not: the detail of the
   * tenant's `staff_access.*` row (`../tenant-access.ts`).
   */
  readonly procedure: string;
  /** True when this procedure is audited. */
  readonly audited: boolean;
  /** True once `record` wrote the row (in a transaction that may still roll back). */
  readonly recorded: boolean;
  /**
   * Writes this request's audit row on `conn`: inside the handler's own transaction, so it
   * commits with the change. One row per request: every call writes the same row id, so a call
   * in a retried transaction is safe and a second committed call writes nothing.
   */
  record(
    conn?: SqlRunner,
    extra?: { target?: string | null; detail?: Record<string, unknown> },
  ): Promise<void>;
}

export function staffAuditScope(
  base: { staffId: string; procedure: string; input: unknown; requestId: string },
  write: StaffAuditWriter = staffAudit,
): StaffAuditScope {
  let recorded = false;
  let target = targetOf(base.input);
  let detail: Record<string, unknown> | undefined;
  const id = newId();
  const audited = changesSomething(base.procedure);
  return {
    staffId: base.staffId,
    procedure: base.procedure,
    audited,
    get recorded() {
      return recorded;
    },
    async record(conn, extra) {
      if (!audited) return;
      if (extra?.target !== undefined) target = extra.target;
      if (extra?.detail !== undefined) detail = extra.detail;
      await write(
        {
          id,
          staffId: base.staffId,
          procedure: base.procedure,
          target,
          input: summarizeInput(base.input, base.procedure),
          requestId: base.requestId,
          ...(detail ? { detail } : {}),
        },
        conn,
      );
      recorded = true;
    },
  };
}
