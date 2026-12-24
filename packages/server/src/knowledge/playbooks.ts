// A workspace's own sections of the playbook of its segment (docs/design/part-37.md sections 1 and
// 4; autobuild/SPEC.md Q37.24): rows of `tenant.knowledge_playbook_overrides`, one per replaced
// section, read through the tenant read transaction and changed only through `commitChange` (one
// audit row and one `knowledge.playbook.changed` event per change). `playbookFor` puts them on the
// published playbook of the segment, for every automation that asks a model: the caller gives the
// tenant of its run and the segment, and checks the feature `knowledge.playbooks`.
//
// The content of a section is checked before it is stored and again whenever it is read: a row
// that breaks the schema or a rule (written by something else, or before a rule existed) is
// skipped, so one bad row is neither obeyed nor silences the AI. A published document that is none
// (JSON `null`, or one that breaks a rule) counts as nothing published. Audit rows and events
// carry the section and the versions, never a text.
// Adapted from packages/knowledge/src/playbooks/overrides.ts of the owner's repository
// (THIRD_PARTY.md).
import {
  type Actor,
  commitChange,
  getTenantDb,
  platformApi,
  type TenantDb,
  ValidationError,
} from '@erp/db';
import {
  applyOverrides,
  isOverridableSection,
  OVERRIDABLE_SECTIONS,
  type OverridableSection,
  type PlaybookDocument,
  type PlaybookSnapshot,
  parsePlaybookDocument,
  parsePlaybookSection,
} from '@erp/knowledge/playbooks';

/** The topic of every change of an override; its payload is `{ section }`. No job subscribes. */
export const KNOWLEDGE_PLAYBOOK_CHANGED = 'knowledge.playbook.changed';

/** One stored override. `content` is as stored: `applyOverrides` checks it when it is used. */
export interface PlaybookOverride {
  section: OverridableSection;
  content: unknown;
  /** The published version it was written against; null when there was none. */
  baseVersion: number | null;
  version: number;
  updatedAt: Date;
}

/** The published playbook of a segment. */
export interface PublishedPlaybook {
  version: number;
  document: PlaybookDocument;
}

// ---------- input ----------

/** The section, when a workspace can replace it; `sources` and any other name are refused. */
function sectionOf(value: string): OverridableSection {
  if (isOverridableSection(value)) return value;
  throw new ValidationError([{ path: 'section', code: 'playbook_unknown_section' }]);
}

/**
 * The refusal of a content the column cannot hold (over its size, or a character JSON columns
 * refuse), at the section's path; any other error unchanged.
 */
function storeErrorOf(error: unknown, section: OverridableSection): unknown {
  const { code, constraint_name: constraint } = (error ?? {}) as Record<string, unknown>;
  const refused =
    code === '22P05' ||
    code === '22P02' ||
    (code === '23514' && constraint === 'knowledge_playbook_overrides_content_size');
  return refused ? new ValidationError([{ path: section, code: 'playbook_not_storable' }]) : error;
}

// ---------- read ----------

/** The tenant's overrides, in the order of the document's sections. */
export async function readOverrides(db: TenantDb): Promise<PlaybookOverride[]> {
  const rows = await db.read((tx) =>
    tx.query<{
      section: OverridableSection;
      content: unknown;
      base_version: number | null;
      version: number;
      updated_at: Date;
    }>(
      `select section, content, base_version, version, updated_at
         from tenant.knowledge_playbook_overrides where tenant_id = $1::uuid`,
      [tx.tenantId],
    ),
  );
  return rows
    .map((r) => ({
      section: r.section,
      content: r.content,
      baseVersion: r.base_version === null ? null : Number(r.base_version),
      version: Number(r.version),
      updatedAt: r.updated_at,
    }))
    .sort(
      (a, b) => OVERRIDABLE_SECTIONS.indexOf(a.section) - OVERRIDABLE_SECTIONS.indexOf(b.section),
    );
}

/** The published playbook of the segment (never a draft); null without a segment or a playbook. */
export async function publishedPlaybook(segment: string | null): Promise<PublishedPlaybook | null> {
  if (segment === null) return null;
  const published = await platformApi().knowledge_playbook_published(segment);
  if (published === null) return null;
  const parsed = parsePlaybookDocument(published.document);
  return parsed.ok ? { version: published.version, document: parsed.document } : null;
}

/**
 * The playbook in force for a tenant: the published one of the segment with the tenant's valid
 * overrides in it. Null without a segment or when the segment has nothing published (the caller
 * then uses its own placeholder). Reads only; the feature key is the caller's to check.
 */
export async function playbookFor(
  tenantId: string,
  segment: string | null,
): Promise<PlaybookSnapshot | null> {
  const published = await publishedPlaybook(segment);
  if (segment === null || published === null) return null;
  const overrides = await readOverrides(getTenantDb(tenantId));
  const { document, overridden } = applyOverrides(published.document, overrides);
  return {
    trade: segment,
    version: published.version,
    document,
    overriddenSections: [...overridden],
  };
}

// ---------- write ----------

/**
 * Replaces one section for the tenant. Refused with a `ValidationError` before anything is
 * written: a section that cannot be replaced, or one issue per problem of the content (its place in the
 * document, `objections[3].response`, and its code).
 */
export async function setOverride(
  db: TenantDb,
  actor: Actor,
  input: { section: string; content: unknown; baseVersion: number | null },
): Promise<{ section: OverridableSection; version: number }> {
  const section = sectionOf(input.section);
  const parsed = parsePlaybookSection(section, input.content);
  if (!parsed.ok) {
    throw new ValidationError(parsed.issues.map(({ path, code }) => ({ path, code })));
  }
  try {
    return await commitChange(db, {
      actor,
      action: 'knowledge.playbook.override',
      object: { kind: 'knowledge_playbook_override', id: section },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [row] = await tx.query<{ version: number }>(
          `insert into tenant.knowledge_playbook_overrides as o
             (tenant_id, section, content, base_version, updated_by)
           values ($1::uuid, $2, $3::text::jsonb, $4::int, $5::uuid)
           on conflict (tenant_id, section) do update
             set content = excluded.content, base_version = excluded.base_version,
                 version = o.version + 1, updated_at = now(), updated_by = excluded.updated_by
           returning version`,
          [tx.tenantId, section, JSON.stringify(parsed.content), input.baseVersion, actor.userId],
        );
        return { section, version: Number(row?.version) };
      },
      audit: (r) => ({ section, version: r.version, baseVersion: input.baseVersion }),
      events: () => [{ topic: KNOWLEDGE_PLAYBOOK_CHANGED, payload: { section } }],
    });
  } catch (error) {
    throw storeErrorOf(error, section);
  }
}

/** Ends the change of a reset that finds no override: no audit row and no event of nothing. */
class NothingToReset extends Error {}

/**
 * Removes the tenant's override of a section, which then follows the published playbook again.
 * `reset` is false when there was none; that is no error and writes nothing.
 */
export async function resetOverride(
  db: TenantDb,
  actor: Actor,
  input: { section: string },
): Promise<{ section: OverridableSection; reset: boolean }> {
  const section = sectionOf(input.section);
  try {
    await commitChange(db, {
      actor,
      action: 'knowledge.playbook.reset',
      object: { kind: 'knowledge_playbook_override', id: section },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const [row] = await tx.query<{ version: number }>(
          `delete from tenant.knowledge_playbook_overrides
            where tenant_id = $1::uuid and section = $2 returning version`,
          [tx.tenantId, section],
        );
        if (row === undefined) throw new NothingToReset();
        return { version: Number(row.version) };
      },
      audit: (r) => ({ section, version: r.version }),
      events: () => [{ topic: KNOWLEDGE_PLAYBOOK_CHANGED, payload: { section } }],
    });
    return { section, reset: true };
  } catch (error) {
    if (error instanceof NothingToReset) return { section, reset: false };
    throw error;
  }
}
