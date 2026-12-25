// Which published workflows a record event starts (docs/design/part-08.md 2.33 to 2.35, 4.5). The
// save does nothing for it: the job `workflows.trigger` (../jobs/workflows-trigger.ts) takes the
// event later and asks `matchRecordEvent`.
//
// - The index: per tenant, the published configuration version it was built from and, by record
//   type id, the **enabled** published workflows with a record trigger and a first step. Built
//   once per version from the published configuration (`publishedConfig`: `loadConfigInput` and
//   `effectiveConfig`); a new version replaces the tenant's entry. At most `TRIGGER_INDEX_MAX`
//   tenants are kept (the least recently used goes first).
// - Matching, per workflow: the event must be in `on`. For `created` and `updated`, the `fields`
//   filter needs a field of it in the `changes` of the history entry of the event's version, read
//   through the principal's store (a field hidden from the principal is not there, so it does not
//   match), and `when` (purpose `condition`) must be true, evaluated as the principal with `old`
//   from that history entry. The principal is the person of the history entry (`runAs: trigger`;
//   no person: the workflow is not started, as `startRun` would answer `no_user`) or the service
//   role (`runAs: role`), built by `principalOf`; a principal that cannot be built, a record it
//   cannot read and a condition that cannot be evaluated start nothing. For `deleted` the record
//   cannot be read: `fields` and `when` are not applied. A person who is no member now, as a user
//   of the customer portal never is, starts no workflow that runs as them, filtered or not: each
//   such run could only fail (`principal_gone`), would count against the tenant's runs of the month
//   and would fill its list of runs with failures an outsider caused (T20BS09).
// - An event whose version is not in the tenant's history (an event naming another tenant's
//   record, by construction or by mistake) matches nothing.
import type { EffectiveConfig } from '@erp/config';
import type { TenantDb } from '@erp/db';
import { type HistoryEntry, NotFoundError, type RecordStore, versionActorOf } from '@erp/records';
import type { Trigger, WorkflowBody } from '@erp/workflow';
import { tenantMember } from '../auth/members.ts';
import { RunFailure } from './errors.ts';
import { stepEvaluator } from './plans.ts';
import { principalOf, publishedConfig, type RunPrincipal } from './principal.ts';
import { definitionHash, isStartable, type RunRow } from './runs.ts';

/** The events of a record a trigger may name. */
export type RecordEventKind = 'created' | 'updated' | 'deleted';

/** A record trigger of a workflow body. */
export type RecordTrigger = Extract<Trigger, { kind: 'record' }>;

/** A published, enabled workflow with a record trigger, as the index keeps it. */
export interface RecordTriggerEntry {
  workflowId: string;
  body: WorkflowBody;
  trigger: RecordTrigger;
  /** The hash of `body` (its definition row): part of the key of a planned `when`. */
  defHash: string;
}

/** The most tenants the index keeps in this process. */
export const TRIGGER_INDEX_MAX = 1000;

interface TenantTriggers {
  version: number;
  byType: Map<string, RecordTriggerEntry[]>;
}

/** Tenant id -> its entry; a `Map` keeps insertion order, so the first is the least recently used. */
const index = new Map<string, TenantTriggers>();

/** The record triggers of a published configuration, by type id. */
function buildTriggers(effective: EffectiveConfig): Map<string, RecordTriggerEntry[]> {
  const byType = new Map<string, RecordTriggerEntry[]>();
  for (const object of effective.objects) {
    if (object.kind !== 'workflow') continue;
    const body = object.body as WorkflowBody;
    if (!isStartable(body, 'record')) continue;
    const trigger = body.trigger;
    const list = byType.get(trigger.typeId) ?? [];
    list.push({ workflowId: object.id, body, trigger, defHash: definitionHash(body) });
    byType.set(trigger.typeId, list);
  }
  return byType;
}

/** The tenant's entry of the index for its published configuration now; null without one. */
async function tenantTriggers(tenantId: string): Promise<TenantTriggers | null> {
  const published = await publishedConfig(tenantId);
  if (!published) {
    index.delete(tenantId);
    return null;
  }
  let entry = index.get(tenantId);
  if (!entry || entry.version !== published.version) {
    entry = { version: published.version, byType: buildTriggers(published.effective) };
  }
  index.delete(tenantId);
  index.set(tenantId, entry);
  while (index.size > TRIGGER_INDEX_MAX) {
    const oldest = index.keys().next().value as string;
    index.delete(oldest);
  }
  return entry;
}

/** The published, enabled workflows with a record trigger on `typeId` (any event). */
export async function recordTriggersOf(
  tenantId: string,
  typeId: string,
): Promise<RecordTriggerEntry[]> {
  return (await tenantTriggers(tenantId))?.byType.get(typeId) ?? [];
}

/** The version of the index the tenant's entry was built from (tests); null without an entry. */
export function triggerIndexVersion(tenantId: string): number | null {
  return index.get(tenantId)?.version ?? null;
}

/** A record event as the trigger job reads it. */
export interface RecordEvent {
  typeId: string;
  recordId: string;
  /** The record's version the event is of. */
  version: number;
  event: RecordEventKind;
}

/**
 * A workflow the event starts, the person who caused it (the run's `startedBy`), and the staff
 * member of the support session they acted in, if it was one (the run's `startedByStaff`).
 */
export interface TriggerMatch {
  workflowId: string;
  startedBy: string | null;
  startedByStaff: string | null;
}

export interface MatchOptions {
  /** The request id of the principals' actors (`wf:trigger:<event id>`). */
  requestId: string;
}

const HISTORY_PAGES_MAX = 5;
const HISTORY_PAGE = 50;

/** The history entry of `version` as `store` reads it; null when it shows none. */
async function historyEntry(store: RecordStore, ev: RecordEvent): Promise<HistoryEntry | null> {
  let cursor: string | undefined;
  try {
    for (let page = 0; page < HISTORY_PAGES_MAX; page += 1) {
      const found = await store.history(ev.typeId, ev.recordId, {
        limit: HISTORY_PAGE,
        ...(cursor === undefined ? {} : { cursor }),
      });
      const entry = found.entries.find((e) => e.version === ev.version);
      if (entry) return entry;
      const oldest = found.entries.at(-1)?.version ?? 0;
      if (found.nextCursor === undefined || oldest < ev.version) return null;
      cursor = found.nextCursor;
    }
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
  return null;
}

/** The row of a run that has not started: what `stepEvaluator` reads of the trigger. */
function pendingRun(
  entry: RecordTriggerEntry,
  ev: RecordEvent,
  startedBy: string | null,
  startedByStaff: string | null,
): RunRow {
  const now = new Date();
  const byRole = entry.body.runAs.kind === 'role';
  return {
    id: `trigger:${entry.workflowId}`,
    workflowId: entry.workflowId,
    defHash: entry.defHash,
    configVersion: 0,
    triggerKind: 'record',
    triggerKey: '',
    typeId: ev.typeId,
    recordId: ev.recordId,
    recordVersion: ev.version,
    event: ev.event,
    startedBy,
    startedByStaff,
    principalKind: byRole ? 'role' : 'user',
    principalUserId: byRole ? null : startedBy,
    principalRoleId: entry.body.runAs.kind === 'role' ? entry.body.runAs.roleId : null,
    depth: 1,
    status: 'running',
    errorCode: null,
    errorStepId: null,
    vars: {},
    input: null,
    stepsDone: 0,
    startedAt: now,
    updatedAt: now,
    finishedAt: null,
  };
}

/**
 * The place a trigger's `when` is planned at: an id that names no step gives the trigger's
 * variables only (`workflowEnv`, `scopeAt`).
 */
const TRIGGER_PLACE = 'trigger';

/** True when `when` of `entry` is true for the event, evaluated as `principal`. */
async function conditionHolds(
  db: TenantDb,
  entry: RecordTriggerEntry,
  ev: RecordEvent,
  startedBy: string | null,
  startedByStaff: string | null,
  principal: RunPrincipal,
): Promise<boolean> {
  const when = entry.trigger.when;
  if (!when) return true;
  const evaluator = stepEvaluator({
    db,
    run: pendingRun(entry, ev, startedBy, startedByStaff),
    body: entry.body,
    stepId: TRIGGER_PLACE,
    principal,
  });
  try {
    return (await evaluator.evaluate(when.formula, 'condition', 'boolean')) === true;
  } catch (error) {
    // Not found, a hidden field, a formula that no longer plans or fails: the trigger does not hold.
    if (error instanceof RunFailure || error instanceof NotFoundError) return false;
    throw error;
  }
}

/**
 * The published, enabled workflows of the tenant of `db` that the record event starts, in the
 * order of the published configuration (see the head of this file).
 */
export async function matchRecordEvent(
  db: TenantDb,
  ev: RecordEvent,
  options: MatchOptions,
): Promise<TriggerMatch[]> {
  const candidates = (await recordTriggersOf(db.tenantId, ev.typeId)).filter((w) =>
    w.trigger.on.includes(ev.event),
  );
  if (candidates.length === 0) return [];
  const actor = await versionActorOf(db, ev.typeId, ev.recordId, ev.version);
  if (!actor) return [];
  const startedBy = actor.userId;
  // A write of a support session has the person and the staff member; a staff write alone has no
  // person, and then the staff member starts nothing as anybody.
  const startedByStaff = startedBy === null ? null : actor.staffId;

  // One principal per person or role for the whole event; null when it cannot be built now.
  const principals = new Map<string, Promise<RunPrincipal | null>>();
  const principalOfEntry = (entry: RecordTriggerEntry): Promise<RunPrincipal | null> => {
    const runAs = entry.body.runAs;
    const key = runAs.kind === 'role' ? `role:${runAs.roleId}` : `user:${startedBy}`;
    let found = principals.get(key);
    if (!found) {
      found = principalOf(
        db,
        runAs.kind === 'role'
          ? { kind: 'role', userId: null, roleId: runAs.roleId }
          : { kind: 'user', userId: startedBy, roleId: null, staffId: startedByStaff },
        options.requestId,
      ).catch((error: unknown) => {
        if (error instanceof RunFailure) return null;
        throw error;
      });
      principals.set(key, found);
    }
    return found;
  };
  // One history entry per principal.
  const entries = new Map<RunPrincipal, Promise<HistoryEntry | null>>();
  const entryFor = (principal: RunPrincipal): Promise<HistoryEntry | null> => {
    let found = entries.get(principal);
    if (!found) {
      found = historyEntry(principal.store, ev);
      entries.set(principal, found);
    }
    return found;
  };

  // Whether the person who wrote is a member now, asked once and only when a workflow runs as them.
  let member: Promise<boolean> | undefined;
  const byMember = (userId: string): Promise<boolean> => {
    member ??= tenantMember(db.tenantId, userId).then((found) => found !== null);
    return member;
  };

  const matches: TriggerMatch[] = [];
  for (const entry of candidates) {
    if (entry.body.runAs.kind === 'trigger' && startedBy === null) continue;
    const fields = entry.trigger.fields ?? [];
    const when = entry.trigger.when;
    if (ev.event !== 'deleted' && (fields.length > 0 || when !== undefined)) {
      const principal = await principalOfEntry(entry);
      if (!principal) continue;
      if (fields.length > 0) {
        const found = await entryFor(principal);
        if (!found || !fields.some((field) => Object.hasOwn(found.changes, field))) continue;
      }
      if (!(await conditionHolds(db, entry, ev, startedBy, startedByStaff, principal))) continue;
    } else if (entry.body.runAs.kind === 'trigger') {
      if (startedBy === null || !(await byMember(startedBy))) continue;
    }
    matches.push({ workflowId: entry.workflowId, startedBy, startedByStaff });
  }
  return matches;
}
