// `approvals`: the approvals a workflow asks of the caller (docs/design/part-08.md 2.37, 4.5). The
// request path has checked the feature `workflows.approvals` (else NOT_FOUND); any member may
// call. Every read goes through the engine's reads (`listApprovals`, `getApproval`), which see only
// the caller's own assignments in the request's tenant; `decide` is the engine's `decideApproval`
// (`NotFoundError` for a non-assignee or an unknown id becomes `NOT_FOUND`,
// `ApprovalConflictError` becomes `CONFLICT` with its `reason`). A preview that may change nothing
// (`readOnlyPreview`: read-only, or as roles) decides nothing: `FORBIDDEN` (T08E merge-check L2).
// `get` gives the comment of each decision to whoever was asked, and to nobody else (TUI04S01).
//
// An item is drawn for the caller when it is read: the author's title in the caller's language
// (their notification language, else the request's, else English) with `{record}` the label the
// caller's record store gives, `{actor}` the name of the run's person (the people lookup; "Someone"
// for a run of a role or of a member who left) and `{count}` empty. Whether the caller may read
// the record is decided by the caller's store alone (`getMany`, a type unknown to the caller's
// schema included): without a readable record `record` is null and the title holds no label. The
// workflow's name comes from the published configuration (`''` once it is no longer there).
import type { LocalizedText } from '@erp/config';
import type { TenantDb } from '@erp/db';
import { GET_MANY_IDS_MAX, LABEL_IDS_MAX, NotFoundError, type RecordStore } from '@erp/records';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { listPeople } from '../notifications/people.ts';
import { readUserSettings } from '../notifications/prefs.ts';
import { pickText, UNKNOWN_ACTOR } from '../notifications/render.ts';
import { notificationText } from '../notifications/text.ts';
import { registerShellEntries } from '../shell/registry.ts';
import {
  ApprovalConflictError,
  type ApprovalSummary,
  decideApproval,
  getApproval,
  listApprovals,
} from '../workflows/approvals.ts';
import { publishedConfig } from '../workflows/principal.ts';
import { textIn } from '../workflows/render.ts';
import { impl } from './base.ts';
import { readOnlyPreview } from './preview-guard.ts';
import { mapped } from './records.ts';

registerShellEntries({
  key: 'approvals',
  place: 'menu',
  labelKey: 'workflows:approvals.menu',
  opens: { route: '/approvals' },
  feature: 'workflows.approvals',
  order: 40,
  icon: 'clipboard-list',
  number: {
    textKey: 'workflows:approvals.count',
    count: (_ctx, known) => known.approvalsOpen ?? 0,
  },
});

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** A language tag as `notification_users.locale` holds it. */
const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;
const PLACEHOLDER = /\{(record|actor|count)\}/g;
/** User ids in one call of the people lookup. */
const PEOPLE_STEP = 100;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/** The first language of an `Accept-Language` header, or undefined. */
function headerLocale(headers: Headers): string | undefined {
  const first = headers.get('accept-language')?.split(',')[0]?.split(';')[0]?.trim();
  return first && first !== '*' && LOCALE.test(first) ? first : undefined;
}

/** The caller's language: their notification language, the request's, else English. */
export async function localeOf(t: TenantContext): Promise<string> {
  const settings = await t.db.read((tx) => readUserSettings(tx, t.user.id));
  return settings.locale ?? headerLocale(t.headers) ?? 'en';
}

/**
 * What the caller's store gives for the records of `items`: `typeId/recordId` to its label (also
 * the runs of `workflows.*`).
 */
export async function readableRecords(
  store: RecordStore,
  items: readonly Pick<ApprovalSummary, 'typeId' | 'recordId'>[],
): Promise<Map<string, string>> {
  const byType = new Map<string, Set<string>>();
  for (const item of items) {
    if (item.typeId === null || item.recordId === null) continue;
    const ids = byType.get(item.typeId) ?? new Set<string>();
    ids.add(item.recordId);
    byType.set(item.typeId, ids);
  }
  const out = new Map<string, string>();
  const step = Math.min(GET_MANY_IDS_MAX, LABEL_IDS_MAX);
  for (const [typeId, set] of byType) {
    const ids = [...set];
    for (let i = 0; i < ids.length; i += step) {
      let readable: string[];
      try {
        readable = (await store.getMany(typeId, ids.slice(i, i + step))).map((r) => r.id);
      } catch (error) {
        // A type unknown to the caller's schema: none of its records is readable.
        if (error instanceof NotFoundError) break;
        throw error;
      }
      if (readable.length === 0) continue;
      const labels = await store.labels(typeId, readable);
      for (const id of readable) out.set(`${typeId}/${id}`, labels[id] ?? '');
    }
  }
  return out;
}

/** The names of `userIds` that are members of the tenant now (the people lookup). */
export async function namesOf(
  tenantId: string,
  userIds: readonly string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  const names = new Map<string, string>();
  for (let i = 0; i < ids.length; i += PEOPLE_STEP) {
    const people = await listPeople(tenantId, { ids: ids.slice(i, i + PEOPLE_STEP) });
    for (const p of people) names.set(p.id, p.name);
  }
  return names;
}

/** The person of each run (its principal user, if any): run id to user id. */
async function runPeople(db: TenantDb, runIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (runIds.length === 0) return out;
  const rows = await db.read((tx) =>
    tx.query<{ id: string; user_id: string | null }>(
      `select id::text as id, principal_user_id::text as user_id from tenant.workflow_runs
        where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [tx.tenantId, [...new Set(runIds)]],
    ),
  );
  for (const r of rows) if (r.user_id) out.set(r.id, r.user_id);
  return out;
}

/** The names of the published workflows: workflow id to its name in `lang`. */
export async function workflowNames(tenantId: string, lang: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const published = await publishedConfig(tenantId);
  for (const o of published?.effective.objects ?? []) {
    if (o.kind !== 'workflow') continue;
    const name = (o.body as { name?: unknown }).name;
    if (typeof name === 'object' && name !== null) {
      out.set(o.id, textIn(name as LocalizedText, lang));
    }
  }
  return out;
}

/**
 * The author's `title` in `lang` with its placeholders filled. A placeholder without a value
 * (the label of a record the caller may not see, `{count}`) is taken out with the space around
 * it before the values go in, so a value is never read as a placeholder in turn.
 */
function drawTitle(title: LocalizedText, lang: string, values: { record?: string; actor: string }) {
  const template = pickText(title, lang) ?? '';
  const filled = (name: string): string | undefined =>
    name === 'record' ? values.record : name === 'actor' ? values.actor : undefined;
  return template
    .replace(PLACEHOLDER, (whole, name: string) => (filled(name) === undefined ? '' : whole))
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(PLACEHOLDER, (_whole, name: string) => filled(name) ?? '');
}

/** The items of `summaries` as the caller sees them, in their order. */
async function itemsFor(t: TenantContext, summaries: readonly ApprovalSummary[]) {
  if (summaries.length === 0) return [];
  const lang = await localeOf(t);
  const records = await readableRecords(t.store, summaries);
  const people = await runPeople(
    t.db,
    summaries.map((s) => s.runId),
  );
  const names = await namesOf(t.tenant.id, [...people.values()]);
  const workflows = await workflowNames(t.tenant.id, lang);
  const unknownActor = notificationText(UNKNOWN_ACTOR, lang);
  return summaries.map((s) => {
    const key = s.typeId !== null && s.recordId !== null ? `${s.typeId}/${s.recordId}` : null;
    const label = key !== null ? records.get(key) : undefined;
    const personId = people.get(s.runId);
    const actor = (personId !== undefined ? names.get(personId) : undefined) || unknownActor;
    return {
      id: s.id,
      title: drawTitle(s.title, lang, { actor, ...(label ? { record: label } : {}) }),
      createdAt: s.createdAt.toISOString(),
      dueAt: iso(s.dueAt),
      state: s.state,
      workflowName: workflows.get(s.workflowId) ?? '',
      record:
        label !== undefined && s.typeId !== null && s.recordId !== null
          ? { typeId: s.typeId, recordId: s.recordId, label }
          : null,
      myDecision: s.myDecision,
    };
  });
}

export const approvals = {
  list: impl.approvals.list.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const page = await listApprovals(t.db, t.user.id, {
        filter: input.filter,
        ...(input.cursor !== undefined ? { cursor: input.cursor } : {}),
        ...(input.limit !== undefined ? { limit: input.limit } : {}),
      });
      return {
        items: await itemsFor(t, page.items),
        nextCursor: page.nextCursor,
        open: page.open,
      };
    }),
  ),

  get: impl.approvals.get.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      const found = await getApproval(t.db, t.user.id, input.id.toLowerCase());
      if (!found) throw new NotFoundError('unknown approval');
      const [item] = await itemsFor(t, [found]);
      const names = await namesOf(
        t.tenant.id,
        found.assignees.map((a) => a.userId),
      );
      return {
        ...(item as NonNullable<typeof item>),
        assignees: found.assignees.map((a) => ({
          id: a.userId,
          name: names.get(a.userId) ?? '',
          decision: a.decision,
          decidedAt: iso(a.decidedAt),
          comment: a.comment,
        })),
      };
    }),
  ),

  decide: impl.approvals.decide.handler(({ input, context, errors }) =>
    mapped(errors, async () => {
      const t = tenantContext(context);
      // A preview that may change nothing decides nothing (T08E merge-check L2).
      if (readOnlyPreview(t)) throw (errors as unknown as Raise).FORBIDDEN?.();
      try {
        const result = await decideApproval(t.db, t.actor, {
          id: input.id,
          decision: input.decision,
          ...(input.comment !== undefined ? { comment: input.comment } : {}),
          commandId: input.commandId,
        });
        return { state: result.state };
      } catch (error) {
        if (error instanceof ApprovalConflictError) {
          throw (errors as unknown as Raise).CONFLICT?.({ data: { reason: error.reason } });
        }
        throw error;
      }
    }),
  ),
};
