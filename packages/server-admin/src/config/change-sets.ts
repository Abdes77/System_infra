// Change sets (autobuild/steps/T11E-contract.md section 6, design part 11 2.24, Q11.62): one change
// written once as a named list of draft operations and applied to several templates. The preview
// applies the ops to a copy of each template's newest published document and reports the store's
// own issues and counts, writing nothing. Applying runs, per template and in one transaction, the
// template store's `saveTemplateDraft` then `publishTemplateVersion`, so a template that fails keeps
// no partial draft; a template with an open draft is skipped (`draft_open`). Staff only.
import { schemas } from '@erp/api-contract';
import type { ConfigDoc, ConfigObject, DraftOp } from '@erp/config';
import {
  applyOps,
  ConfigConflictError,
  ConfigFormatError,
  DRAFT_OPS_MAX,
  parseConfigDoc,
  withNewSteps,
} from '@erp/config';
import { type Actor, authDb, type SqlRunner, ValidationError, type ValidationIssue } from '@erp/db';
import { newId } from '@erp/db/id';
import { inStore } from './store-conn.ts';
import {
  publishTemplateVersion,
  saveTemplateDraft,
  templateDraftIssues,
} from './template-store.ts';

export const CHANGE_SET_NAME_MAX = 200;
export const CHANGE_SET_OPS_MAX = DRAFT_OPS_MAX;
/** Templates one preview or apply call names. */
export const CHANGE_SET_TEMPLATES_MAX = 50;

export type ChangeSetRunState = 'applied' | 'failed' | 'skipped';

export interface ChangeSetRun {
  templateId: string;
  state: ChangeSetRunState;
  /** The version published by an `applied` run. */
  version: number | null;
  /** `draft_open` (skipped), `not_found`, `issues` or a conflict reason (failed). */
  code: string | null;
  issues: ValidationIssue[];
  appliedBy: string;
  /** ISO, UTC. */
  appliedAt: string;
}

export interface ChangeSet {
  id: string;
  name: string;
  ops: DraftOp[];
  createdBy: string;
  /** ISO, UTC. */
  createdAt: string;
}

export interface ChangeSetWithRuns extends ChangeSet {
  runs: ChangeSetRun[];
}

export interface ChangeSetPage {
  items: ChangeSet[];
  nextCursor: string | null;
}

export interface ChangeSetCounts {
  added: number;
  changed: number;
  removed: number;
}

export interface ChangeSetPreviewItem {
  templateId: string;
  /** No issue. */
  ok: boolean;
  /** The template has an open draft: applying would skip it (`draft_open`). */
  draftOpen: boolean;
  /** The newest published version the ops were applied to, or null. */
  baseVersion: number | null;
  issues: ValidationIssue[];
  counts: ChangeSetCounts;
}

/** What applying did to one template, in the order the templates were given. */
export interface ChangeSetApplyResult {
  templateId: string;
  state: ChangeSetRunState;
  version: number | null;
  /** `already_applied`, `draft_open` (skipped); `not_found`, `issues`, a conflict reason (failed). */
  code: string | null;
  issues: ValidationIssue[];
}

/** Thrown for a change set id that names no change set. */
export class ChangeSetNotFoundError extends Error {
  readonly code = 'NOT_FOUND';
  constructor(readonly changeSetId: string) {
    super('change set not found');
    this.name = 'ChangeSetNotFoundError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);
const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const ZERO: ChangeSetCounts = { added: 0, changed: 0, removed: 0 };

const refuse = (path: string, code: string): ValidationError =>
  new ValidationError([{ path, code }]);

function checkId(id: unknown): asserts id is string {
  if (!isUuid(id)) throw refuse('changeSetId', 'invalid_id');
}

function checkActor(actor: Actor): void {
  if (!isUuid(actor?.staffId)) throw refuse('actor', 'invalid_shape');
}

function checkTemplateIds(templateIds: unknown): asserts templateIds is string[] {
  if (
    !Array.isArray(templateIds) ||
    templateIds.length < 1 ||
    templateIds.length > CHANGE_SET_TEMPLATES_MAX ||
    templateIds.some((t) => typeof t !== 'string')
  ) {
    throw refuse('templateIds', 'out_of_range');
  }
}

// ---- creating and reading ----

const CHANGE_SET_COLUMNS = `id::text as id, name, ops, created_by::text as created_by,
  to_char(created_at at time zone 'UTC', ${ISO}) as created_at,
  to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as created_key`;

const changeSetOf = (r: Record<string, unknown>): ChangeSet => ({
  id: String(r.id),
  name: String(r.name),
  ops: json(r.ops) as DraftOp[],
  createdBy: String(r.created_by),
  createdAt: String(r.created_at),
});

/**
 * Contract section 6: every op is parsed by `draftOpSchema` before anything is stored; an op the
 * schema accepts only by dropping a field it does not know is refused too (T11ES05).
 */
export async function createChangeSet(
  actor: Actor,
  input: { name: string; ops: readonly unknown[] },
): Promise<ChangeSet> {
  checkActor(actor);
  const issues: ValidationIssue[] = [];
  const { name, ops } = input ?? ({} as typeof input);
  if (typeof name !== 'string' || name.length < 1 || name.length > CHANGE_SET_NAME_MAX) {
    issues.push({ path: 'name', code: 'invalid_shape' });
  }
  const parsed: DraftOp[] = [];
  if (!Array.isArray(ops) || ops.length < 1 || ops.length > CHANGE_SET_OPS_MAX) {
    issues.push({ path: 'ops', code: 'out_of_range' });
  } else {
    ops.forEach((op, index) => {
      const result = schemas.draftOpSchema.safeParse(op);
      // A field the schema does not know is refused, never dropped: what is stored is what was sent.
      if (result.success && canonical(result.data) === canonical(op)) {
        parsed.push(result.data as unknown as DraftOp);
      } else {
        issues.push({ path: `ops.${index}`, code: 'invalid_shape' });
      }
    });
  }
  if (issues.length > 0) throw new ValidationError(issues);
  const rows = await authDb('admin').query(
    `insert into platform.change_sets (id, name, ops, created_by)
     values ($1::uuid, $2, $3::text::jsonb, $4::uuid)
     returning ${CHANGE_SET_COLUMNS}`,
    [newId(), name, JSON.stringify(parsed), actor.staffId],
  );
  return changeSetOf(rows[0] as Record<string, unknown>);
}

const runOf = (r: Record<string, unknown>): ChangeSetRun => ({
  templateId: String(r.template_id),
  state: String(r.state) as ChangeSetRunState,
  version: r.version == null ? null : Number(r.version),
  code: r.code == null ? null : String(r.code),
  issues: (json(r.issues) as ValidationIssue[] | null) ?? [],
  appliedBy: String(r.applied_by),
  appliedAt: String(r.applied_at),
});

async function findChangeSet(id: string): Promise<ChangeSet | null> {
  const rows = await authDb('admin').query(
    `select ${CHANGE_SET_COLUMNS} from platform.change_sets where id = $1::uuid`,
    [id],
  );
  return rows[0] ? changeSetOf(rows[0] as Record<string, unknown>) : null;
}

/** The change set with its runs (by template id), or null for an unknown id. */
export async function getChangeSet(id: string): Promise<ChangeSetWithRuns | null> {
  checkId(id);
  const found = await findChangeSet(id);
  if (!found) return null;
  const runs = await authDb('admin').query(
    `select template_id::text as template_id, state, version, code, issues,
            applied_by::text as applied_by,
            to_char(applied_at at time zone 'UTC', ${ISO}) as applied_at
       from platform.change_set_runs where change_set_id = $1::uuid order by template_id`,
    [id],
  );
  return { ...found, runs: runs.map((r) => runOf(r as Record<string, unknown>)) };
}

interface ChangeSetCursor {
  c: string;
  i: string;
}
const CREATED_KEY = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function encodeCursor(c: ChangeSetCursor): string {
  return Buffer.from(JSON.stringify(c), 'utf8').toString('base64url');
}

function decodeCursor(text: string): ChangeSetCursor {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
  } catch {
    throw refuse('cursor', 'invalid_cursor');
  }
  const c = value as Partial<ChangeSetCursor> | null;
  const ms = typeof c?.c === 'string' ? c.c.slice(0, 23) : '';
  const at = new Date(`${ms}Z`);
  if (
    !c ||
    typeof c !== 'object' ||
    typeof c.c !== 'string' ||
    !CREATED_KEY.test(c.c) ||
    Number.isNaN(at.getTime()) ||
    at.toISOString().slice(0, 23) !== ms ||
    !isUuid(c.i)
  ) {
    throw refuse('cursor', 'invalid_cursor');
  }
  return { c: c.c, i: c.i };
}

/** Newest first, keyset `(created_at desc, id desc)`; `limit` 1 to 100, default 50. */
export async function listChangeSets(
  input: { cursor?: string | null; limit?: number } = {},
): Promise<ChangeSetPage> {
  const limit = input.limit ?? 50;
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw refuse('limit', 'out_of_range');
  }
  const params: unknown[] = [];
  let where = '';
  if (input.cursor) {
    const c = decodeCursor(input.cursor);
    params.push(c.c, c.i);
    where = `where (created_at, id) < ($1::timestamptz, $2::uuid)`;
  }
  params.push(limit + 1);
  const rows = (await authDb('admin').query(
    `select ${CHANGE_SET_COLUMNS} from platform.change_sets ${where}
      order by created_at desc, id desc limit $${params.length}`,
    params,
  )) as Record<string, unknown>[];
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map(changeSetOf),
    nextCursor:
      rows.length > limit && last
        ? encodeCursor({ c: String(last.created_key), i: String(last.id) })
        : null,
  };
}

async function requireChangeSet(id: string): Promise<ChangeSet> {
  checkId(id);
  const found = await findChangeSet(id);
  if (!found) throw new ChangeSetNotFoundError(id);
  return found;
}

// ---- preview ----

/** JSON with object keys sorted, so bodies read back from `jsonb` compare by value. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

const isLive = (o: ConfigObject | undefined): o is ConfigObject =>
  o !== undefined && o.removed !== true;

/** Objects by id: added (live now, not before), removed (live before, not now), changed. */
export function countChanges(before: ConfigDoc, after: ConfigDoc): ChangeSetCounts {
  const old = new Map(before.objects.map((o) => [o.id, o]));
  const now = new Map(after.objects.map((o) => [o.id, o]));
  const counts = { ...ZERO };
  for (const [id, o] of now) {
    const was = old.get(id);
    if (isLive(o) && !isLive(was)) counts.added++;
    else if (!isLive(o) && isLive(was)) counts.removed++;
    else if (
      isLive(o) &&
      isLive(was) &&
      (o.rev !== was.rev || canonical(o.body) !== canonical(was.body))
    ) {
      counts.changed++;
    }
  }
  for (const [id, was] of old) if (!now.has(id) && isLive(was)) counts.removed++;
  return counts;
}

async function previewOne(
  db: SqlRunner,
  ops: readonly DraftOp[],
  templateId: string,
): Promise<ChangeSetPreviewItem> {
  const blank = { templateId, draftOpen: false, baseVersion: null, counts: { ...ZERO } };
  const found = await db.query(
    `select exists (select 1 from platform.template_versions v
              where v.template_id = t.id and v.status = 'draft') as draft_open
       from platform.templates t where t.id::text = $1`,
    [templateId],
  );
  if (found.length === 0) {
    return { ...blank, ok: false, issues: [{ path: 'templateId', code: 'not_found' }] };
  }
  const draftOpen = Boolean(found[0]?.draft_open);
  const newest = (
    await db.query(
      `select version, doc from platform.template_versions
        where template_id = $1::uuid and status = 'published' order by version desc limit 1`,
      [templateId],
    )
  )[0];
  if (!newest) {
    return {
      ...blank,
      draftOpen,
      ok: false,
      issues: [{ path: 'templateId', code: 'no_published_version' }],
    };
  }
  const baseVersion = Number(newest.version);
  const base = parseConfigDoc(json(newest.doc));
  let doc: ConfigDoc;
  try {
    doc = applyOps(
      { owner: 'template', layers: [], base, doc: base },
      withNewSteps(ops, base.objects),
    );
  } catch (error) {
    if (!(error instanceof ConfigFormatError)) throw error;
    return { ...blank, draftOpen, baseVersion, ok: false, issues: error.issues };
  }
  const issues = templateDraftIssues(templateId, baseVersion + 1, base, doc);
  return {
    templateId,
    ok: issues.length === 0,
    draftOpen,
    baseVersion,
    issues,
    counts: countChanges(base, doc),
  };
}

/** Contract section 6: per template, what applying would give; reads only. */
export async function previewChangeSet(
  id: string,
  templateIds: readonly string[],
): Promise<ChangeSetPreviewItem[]> {
  checkTemplateIds(templateIds);
  const changeSet = await requireChangeSet(id);
  const db = authDb('admin');
  const items: ChangeSetPreviewItem[] = [];
  for (const templateId of templateIds) items.push(await previewOne(db, changeSet.ops, templateId));
  return items;
}

// ---- apply ----

/**
 * Records the run of a template. An `applied` run is never overwritten: a failure recorded after
 * its own rollback must not undo the record of an apply that committed in between, or a later
 * apply would publish the change a second time.
 */
async function upsertRun(
  conn: SqlRunner,
  changeSetId: string,
  templateId: string,
  actor: Actor,
  run: { state: ChangeSetRunState; version: number | null; code: string | null; issues: unknown },
): Promise<void> {
  await conn.query(
    `insert into platform.change_set_runs
       (change_set_id, template_id, state, version, code, issues, applied_by, applied_at)
     values ($1::uuid, $2::uuid, $3, $4::int, $5, $6::jsonb, $7::uuid, now())
     on conflict (change_set_id, template_id) do update
       set state = excluded.state, version = excluded.version, code = excluded.code,
           issues = excluded.issues, applied_by = excluded.applied_by,
           applied_at = excluded.applied_at
       where platform.change_set_runs.state <> 'applied'`,
    [
      changeSetId,
      templateId,
      run.state,
      run.version,
      run.code,
      run.issues == null ? null : JSON.stringify(run.issues),
      actor.staffId,
    ],
  );
}

async function applyOne(
  changeSet: ChangeSet,
  templateId: string,
  actor: Actor,
): Promise<ChangeSetApplyResult> {
  const result = (
    state: ChangeSetRunState,
    code: string | null,
    version: number | null = null,
    issues: ValidationIssue[] = [],
  ): ChangeSetApplyResult => ({ templateId, state, version, code, issues });
  try {
    return await inStore(async (conn) => {
      const found = await conn.query(
        `select id from platform.templates where id::text = $1 for update`,
        [templateId],
      );
      if (found.length === 0) return result('failed', 'not_found');
      const done = await conn.query(
        `select 1 from platform.change_set_runs
          where change_set_id = $1::uuid and template_id = $2::uuid and state = 'applied'`,
        [changeSet.id, templateId],
      );
      if (done.length > 0) return result('skipped', 'already_applied');
      const draft = await conn.query(
        `select 1 from platform.template_versions where template_id = $1::uuid and status = 'draft'`,
        [templateId],
      );
      if (draft.length > 0) {
        await upsertRun(conn, changeSet.id, templateId, actor, {
          state: 'skipped',
          version: null,
          code: 'draft_open',
          issues: null,
        });
        return result('skipped', 'draft_open');
      }
      await saveTemplateDraft(conn, actor, templateId, changeSet.ops);
      const published = await publishTemplateVersion(conn, actor, templateId);
      await upsertRun(conn, changeSet.id, templateId, actor, {
        state: 'applied',
        version: published.version,
        code: null,
        issues: null,
      });
      return result('applied', null, published.version);
    });
  } catch (error) {
    let failed: ChangeSetApplyResult;
    if (error instanceof ValidationError || error instanceof ConfigFormatError) {
      failed = result('failed', 'issues', null, error.issues as ValidationIssue[]);
    } else if (error instanceof ConfigConflictError) {
      failed = result('failed', error.reason);
    } else {
      throw error;
    }
    await inStore((conn) =>
      upsertRun(conn, changeSet.id, templateId, actor, {
        state: 'failed',
        version: null,
        code: failed.code,
        issues: failed.issues,
      }),
    );
    return failed;
  }
}

/**
 * Contract section 6: per template, one transaction: the ops go to a new draft through the
 * template store, which publishes it as the next version. Results in the order given.
 */
export async function applyChangeSet(
  id: string,
  templateIds: readonly string[],
  actor: Actor,
): Promise<ChangeSetApplyResult[]> {
  checkTemplateIds(templateIds);
  checkActor(actor);
  const changeSet = await requireChangeSet(id);
  const results: ChangeSetApplyResult[] = [];
  for (const templateId of templateIds) results.push(await applyOne(changeSet, templateId, actor));
  return results;
}
