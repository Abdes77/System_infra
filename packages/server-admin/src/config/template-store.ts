// The template store, staff only (docs/contracts/configuration.md §9). Every write runs in one
// transaction on the given erp_admin connection and inserts one `platform.staff_audit` row.
import type { ConfigDoc, ConfigIssue, DraftOp } from '@erp/config';
import {
  applyOps,
  CONFIG_SCHEMA_VERSION,
  ConfigConflictError,
  ConfigFormatError,
  changeIssues,
  KEY_PATTERN,
  parseConfigDoc,
  stackIssues,
  withNewSteps,
} from '@erp/config';
import type { Actor, SqlRunner } from '@erp/db';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';

export interface TemplateInfo {
  id: string;
  key: string;
  name: string;
}
export interface TemplateVersionInfo {
  templateId: string;
  version: number;
  status: 'draft' | 'published';
  /** ISO, UTC; null for a draft. */
  publishedAt: string | null;
  publishedBy: string | null;
}
export interface TemplateDraft {
  templateId: string;
  version: number;
  /** The newest published version, or null. */
  baseVersion: number | null;
  open: boolean;
  doc: ConfigDoc;
  issues: ConfigIssue[];
}
export interface CreateTemplateInput {
  /** Defaults to `newId()`. */
  id?: string;
  key: string;
  name: string;
}

const EMPTY: ConfigDoc = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };
const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;
const VERSION_COLUMNS = `template_id::text as template_id, version, status, published_by::text as published_by,
  to_char(published_at at time zone 'UTC', ${ISO}) as published_at`;

const json = (value: unknown): unknown => (typeof value === 'string' ? JSON.parse(value) : value);

const versionInfo = (r: Record<string, unknown>): TemplateVersionInfo => ({
  templateId: String(r.template_id),
  version: Number(r.version),
  status: r.status === 'published' ? 'published' : 'draft',
  publishedAt: r.published_at == null ? null : String(r.published_at),
  publishedBy: r.published_by == null ? null : String(r.published_by),
});

const notFound = (): ValidationError =>
  new ValidationError([{ path: 'templateId', code: 'not_found' }]);

/** Runs `fn` in one transaction on the connection; a throw rolls back. */
async function inTransaction<T>(conn: SqlRunner, fn: () => Promise<T>): Promise<T> {
  await conn.query('begin');
  try {
    const result = await fn();
    await conn.query('commit');
    return result;
  } catch (error) {
    await conn.query('rollback');
    throw error;
  }
}

async function audit(
  conn: SqlRunner,
  actor: Actor,
  templateId: string,
  action: string,
  detail: unknown,
): Promise<void> {
  await conn.query(
    `insert into platform.staff_audit (id, staff_id, action, target, detail)
     values ($1, $2, $3, $4, $5::jsonb)`,
    [newId(), actor.staffId, action, `template:${templateId}`, JSON.stringify(detail)],
  );
}

interface State {
  /** The draft row's document, or null without a draft row. */
  draft: unknown;
  hasDraft: boolean;
  version: number;
  baseVersion: number | null;
  base: ConfigDoc;
}

/** Reads the template's versions; `lock` also locks the template row. Unknown template: refused. */
async function stateOf(conn: SqlRunner, templateId: string, lock: boolean): Promise<State> {
  const found = await conn.query(
    `select id from platform.templates where id::text = $1 ${lock ? 'for update' : ''}`,
    [templateId],
  );
  if (found.length === 0) throw notFound();
  const newest = (
    await conn.query(
      `select version, doc from platform.template_versions
        where template_id = $1 and status = 'published' order by version desc limit 1`,
      [templateId],
    )
  )[0];
  const draft = (
    await conn.query(
      `select version, doc from platform.template_versions
        where template_id = $1 and status = 'draft'`,
      [templateId],
    )
  )[0];
  const base = newest ? parseConfigDoc(json(newest.doc)) : EMPTY;
  const baseVersion = newest ? Number(newest.version) : null;
  return {
    draft: draft ? json(draft.doc) : base,
    hasDraft: draft !== undefined,
    version: draft ? Number(draft.version) : (baseVersion ?? 0) + 1,
    baseVersion,
    base,
  };
}

/** A template on its own: the stack of its one layer under the empty document (§3.1). */
const alone = (templateId: string, version: number, doc: ConfigDoc) => ({
  layers: [{ templateId, version, doc }],
  doc: EMPTY,
});

/**
 * The issues the store gives a template draft `doc` as `version` over its newest published
 * document `base` (an empty document without one), sorted by path. Publishing refuses a draft
 * with any; change sets preview with it (T11ES03).
 */
export function templateDraftIssues(
  templateId: string,
  version: number,
  base: ConfigDoc,
  doc: ConfigDoc,
): ConfigIssue[] {
  const issues = [
    ...stackIssues(alone(templateId, version, doc)),
    ...changeIssues(alone(templateId, version, base), alone(templateId, version, doc)),
  ];
  issues.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return issues;
}

function draftOf(templateId: string, state: State): TemplateDraft {
  const doc = parseConfigDoc(state.draft);
  const issues = templateDraftIssues(templateId, state.version, state.base, doc);
  return {
    templateId,
    version: state.version,
    baseVersion: state.baseVersion,
    open: state.hasDraft,
    doc,
    issues,
  };
}

/** configuration.md §9.4: the `templates` row, no version. */
export async function createTemplate(
  conn: SqlRunner,
  actor: Actor,
  input: CreateTemplateInput,
): Promise<TemplateInfo> {
  const issues: ConfigIssue[] = [];
  const { key, name } = input;
  if (typeof key !== 'string' || !KEY_PATTERN.test(key)) {
    issues.push({ path: 'key', code: 'invalid_key' });
  }
  if (typeof name !== 'string' || name.length < 1 || name.length > 200) {
    issues.push({ path: 'name', code: 'invalid_shape' });
  }
  if (issues.length > 0) throw new ValidationError(issues);
  const id = input.id ?? newId();
  return inTransaction(conn, async () => {
    const taken = await conn.query(`select 1 from platform.templates where key = $1`, [key]);
    if (taken.length > 0) throw new ValidationError([{ path: 'key', code: 'duplicate_key' }]);
    await conn.query(`insert into platform.templates (id, key, name) values ($1, $2, $3)`, [
      id,
      key,
      name,
    ]);
    await audit(conn, actor, id, 'template.create', { key, name });
    return { id, key, name };
  });
}

/** configuration.md §9.4: the draft row, or what a draft would start with. */
export async function getTemplateDraft(
  conn: SqlRunner,
  templateId: string,
): Promise<TemplateDraft> {
  return draftOf(templateId, await stateOf(conn, templateId, false));
}

/**
 * The draft as `getTemplateDraft` gives it, with the document `saveTemplateDraft` applies
 * operations on as `base` (the newest published version, or the empty document): what a proposal
 * of the builder help is judged against.
 */
export async function getTemplateDraftWithBase(
  conn: SqlRunner,
  templateId: string,
): Promise<{ draft: TemplateDraft; base: ConfigDoc }> {
  const state = await stateOf(conn, templateId, false);
  return { draft: draftOf(templateId, state), base: state.base };
}

/** configuration.md §9.4: applies draft operations to the template's one draft. */
export async function saveTemplateDraft(
  conn: SqlRunner,
  actor: Actor,
  templateId: string,
  ops: readonly DraftOp[],
): Promise<TemplateDraft> {
  return inTransaction(conn, async () => {
    const state = await stateOf(conn, templateId, true);
    let doc: ConfigDoc;
    try {
      doc = applyOps(
        { owner: 'template', layers: [], base: state.base, doc: parseConfigDoc(state.draft) },
        withNewSteps(ops, parseConfigDoc(state.draft).objects, state.base.objects),
      );
    } catch (error) {
      if (error instanceof ConfigFormatError) throw new ValidationError(error.issues);
      throw error;
    }
    const text = JSON.stringify(doc);
    if (state.hasDraft) {
      await conn.query(
        `update platform.template_versions set doc = $3::jsonb
          where template_id = $1 and version = $2 and status = 'draft'`,
        [templateId, state.version, text],
      );
    } else {
      await conn.query(
        `insert into platform.template_versions (template_id, version, status, doc)
         values ($1, $2, 'draft', $3::jsonb)`,
        [templateId, state.version, text],
      );
    }
    await audit(conn, actor, templateId, 'template.draft.save', {
      version: state.version,
      ops: ops.map((o) => ({ op: o.op, id: o.op === 'add' ? o.object.id : o.id })),
    });
    return draftOf(templateId, { ...state, draft: doc, hasDraft: true });
  });
}

/** configuration.md §9.4: the draft becomes an immutable published version (R16). */
export async function publishTemplateVersion(
  conn: SqlRunner,
  actor: Actor,
  templateId: string,
): Promise<TemplateVersionInfo> {
  return inTransaction(conn, async () => {
    const state = await stateOf(conn, templateId, true);
    if (!state.hasDraft) throw new ConfigConflictError('no_draft');
    const issues = draftOf(templateId, state).issues;
    if (issues.length > 0) throw new ValidationError(issues);
    const rows = await conn.query(
      `update platform.template_versions
          set status = 'published', published_at = now(), published_by = $3
        where template_id = $1 and version = $2 and status = 'draft'
        returning ${VERSION_COLUMNS}`,
      [templateId, state.version, actor.staffId],
    );
    await audit(conn, actor, templateId, 'template.publish', { version: state.version });
    return versionInfo(rows[0] as Record<string, unknown>);
  });
}

/** configuration.md §9.4: every version, newest first. */
export async function listTemplateVersions(
  conn: SqlRunner,
  templateId: string,
): Promise<TemplateVersionInfo[]> {
  await stateOf(conn, templateId, false);
  const rows = await conn.query(
    `select ${VERSION_COLUMNS} from platform.template_versions
      where template_id = $1 order by version desc`,
    [templateId],
  );
  return rows.map((r) => versionInfo(r as Record<string, unknown>));
}
