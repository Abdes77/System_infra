// The facts of a tenant's knowledge base (docs/design/part-37.md M3 and section 3; autobuild/SPEC.md
// Q37.4): rows of `tenant.knowledge_items`, read through the tenant read transaction and changed
// only through `commitChange` (one audit row and one `knowledge.item.changed` event per change).
// Nothing else writes the table; the extraction (TKNWS07) uses `lockActiveItems` and
// `activeItemCount` inside its own change.
//
// The cap: at most `MAX_ACTIVE_ITEMS` facts that are not archived. A create or a restore takes
// the tenant's knowledge lock (`lockActiveItems`) and counts inside the write transaction, so two
// parallel writes cannot pass it. Every refusal happens before a row is written.
//
// A person's update or archive sets `edited_by`, also on a website fact: the crawl never changes
// such a fact again. Audit rows and events carry ids, categories, audiences and the names of
// changed fields, never the text of a fact.
//
// Every fact has an audience: `public` (anyone may be told, the default) or `internal` (members
// only). The audit detail of a create or an update that named one holds the value in force.
// Adapted from packages/knowledge/src/knowledge/items.ts and service.ts of the owner's repository
// (THIRD_PARTY.md).
import {
  type Actor,
  commitChange,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  byDisplayOrder,
  cleanLine,
  cleanText,
  isKnowledgeCategory,
  type KnowledgeCategory,
} from '@erp/knowledge';
import { KnowledgeConflictError, KnowledgeNotFoundError } from './errors.ts';

/** A tenant holds at most this many facts that are not archived: every one can reach a prompt. */
export const MAX_ACTIVE_ITEMS = 500;
/** The lengths of the table's checks (`knowledge_items_title_len`, `_content_len`). */
export const MAX_ITEM_TITLE = 200;
export const MAX_ITEM_CONTENT = 4000;
/** The highest position a person may give a fact. */
export const MAX_ITEM_POSITION = 100_000;

/** The topic of every change of a fact; its payload is `{ id }` only. No job subscribes to it. */
export const KNOWLEDGE_ITEM_CHANGED = 'knowledge.item.changed';

export type KnowledgeOrigin = 'manual' | 'website' | 'import' | 'file' | 'public' | 'answer';

/** Who may know a fact: anyone, or only the members of the workspace. */
export const KNOWLEDGE_AUDIENCES = ['public', 'internal'] as const;
export type KnowledgeAudience = (typeof KNOWLEDGE_AUDIENCES)[number];

/** One row of `tenant.knowledge_items`, its columns in camelCase (without `search`). */
export interface KnowledgeItem {
  id: string;
  sourceId: string | null;
  origin: KnowledgeOrigin;
  category: KnowledgeCategory;
  title: string;
  content: string;
  quote: string | null;
  pageUrl: string | null;
  key: string | null;
  pinned: boolean;
  archivedAt: Date | null;
  editedBy: string | null;
  position: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  updatedBy: string | null;
  audience: KnowledgeAudience;
  /** When the source of the fact was read; null when nothing recorded it. */
  takenAt: Date | null;
}

const COLUMNS = `id::text, source_id::text, origin, category, title, content, quote, page_url, key,
  pinned, archived_at, edited_by::text, position, version, created_at, updated_at,
  created_by::text, updated_by::text, audience, taken_at`;

type ItemSqlRow = {
  id: string;
  source_id: string | null;
  origin: KnowledgeOrigin;
  category: KnowledgeCategory;
  title: string;
  content: string;
  quote: string | null;
  page_url: string | null;
  key: string | null;
  pinned: boolean;
  archived_at: Date | null;
  edited_by: string | null;
  position: number;
  version: number;
  created_at: Date;
  updated_at: Date;
  created_by: string | null;
  updated_by: string | null;
  audience: KnowledgeAudience;
  taken_at: Date | null;
};

function toItem(r: ItemSqlRow): KnowledgeItem {
  return {
    id: r.id,
    sourceId: r.source_id,
    origin: r.origin,
    category: r.category,
    title: r.title,
    content: r.content,
    quote: r.quote,
    pageUrl: r.page_url,
    key: r.key,
    pinned: r.pinned,
    archivedAt: r.archived_at,
    editedBy: r.edited_by,
    position: Number(r.position),
    version: Number(r.version),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    audience: r.audience,
    takenAt: r.taken_at,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const refuse = (issues: ValidationIssue[]): never => {
  throw new ValidationError(issues);
};

// ---------- the cap ----------

/**
 * Takes the tenant's knowledge lock for the rest of the write transaction: every write that may
 * add an active fact (create, restore, the extraction) takes it before it counts. The pictures of
 * the website are counted under it too, and a read that takes it waits for a write under way.
 */
export async function lockActiveItems(tx: TenantReadTx | TenantWriteTx): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(hashtext($1::uuid::text || ':knowledge_items'))`, [
    tx.tenantId,
  ]);
}

/** The tenant's facts that are not archived. */
export async function activeItemCount(tx: TenantReadTx | TenantWriteTx): Promise<number> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.knowledge_items
      where tenant_id = $1::uuid and archived_at is null`,
    [tx.tenantId],
  );
  return Number(row?.n ?? 0);
}

/** Locks, counts and refuses when one more active fact would pass the cap. */
async function roomForOne(tx: TenantWriteTx): Promise<void> {
  await lockActiveItems(tx);
  if ((await activeItemCount(tx)) >= MAX_ACTIVE_ITEMS) {
    refuse([{ path: 'items', code: 'knowledge_item_limit' }]);
  }
}

// ---------- input ----------

/** Code points, as the table's `char_length` counts them. */
const length = (value: string): number => [...value].length;

function categoryOf(value: unknown, issues: ValidationIssue[]): KnowledgeCategory | undefined {
  if (isKnowledgeCategory(value)) return value;
  issues.push({ path: 'category', code: 'knowledge_invalid_category' });
  return undefined;
}

function titleOf(value: unknown, issues: ValidationIssue[]): string | undefined {
  const title = typeof value === 'string' ? cleanLine(value) : '';
  if (title.length > 0 && length(title) <= MAX_ITEM_TITLE) return title;
  issues.push({ path: 'title', code: 'knowledge_invalid_title' });
  return undefined;
}

function contentOf(value: unknown, issues: ValidationIssue[]): string | undefined {
  const content = typeof value === 'string' ? cleanText(value) : '';
  if (content.length > 0 && length(content) <= MAX_ITEM_CONTENT) return content;
  issues.push({ path: 'content', code: 'knowledge_invalid_content' });
  return undefined;
}

function positionOf(value: unknown, issues: ValidationIssue[]): number | undefined {
  if (Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_ITEM_POSITION) {
    return value as number;
  }
  issues.push({ path: 'position', code: 'knowledge_invalid_position' });
  return undefined;
}

function flagOf(path: string, value: unknown, issues: ValidationIssue[]): boolean {
  if (typeof value === 'boolean') return value;
  issues.push({ path, code: 'knowledge_invalid_flag' });
  return false;
}

function audienceOf(value: unknown, issues: ValidationIssue[]): KnowledgeAudience | undefined {
  const audience = KNOWLEDGE_AUDIENCES.find((a) => a === value);
  if (audience === undefined) issues.push({ path: 'audience', code: 'knowledge_invalid_audience' });
  return audience;
}

/** The id as stored, or the not-found error for anything that is not a UUID. */
function idOf(id: unknown): string {
  if (typeof id !== 'string' || !UUID.test(id)) throw new KnowledgeNotFoundError();
  return id.toLowerCase();
}

/** Locks the fact and checks its version, inside the write transaction. */
async function lockItem(tx: TenantWriteTx, id: string, expectedVersion: number): Promise<void> {
  const [current] = await tx.query<{ version: number }>(
    `select version from tenant.knowledge_items where tenant_id = $1::uuid and id = $2::uuid
       for update`,
    [tx.tenantId, id],
  );
  if (current === undefined) throw new KnowledgeNotFoundError();
  if (Number(current.version) !== expectedVersion) throw new KnowledgeConflictError();
}

// ---------- read ----------

export interface ListItemsOptions {
  category?: KnowledgeCategory | undefined;
  /** Archived facts too; default only the active ones. */
  includeArchived?: boolean | undefined;
}

/** The tenant's facts in display order (`byDisplayOrder` of `@erp/knowledge`). */
export async function listItems(
  db: TenantDb,
  options: ListItemsOptions = {},
): Promise<KnowledgeItem[]> {
  const rows = await db.read((tx) =>
    tx.query<ItemSqlRow>(
      `select ${COLUMNS} from tenant.knowledge_items
        where tenant_id = $1::uuid
          and ($2::text is null or category = $2::text)
          and ($3::boolean or archived_at is null)`,
      [tx.tenantId, options.category ?? null, options.includeArchived === true],
    ),
  );
  return rows.map(toItem).sort(byDisplayOrder);
}

/** One fact of the tenant, or null. */
export async function readItem(db: TenantDb, id: string): Promise<KnowledgeItem | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.read((tx) =>
    tx.query<ItemSqlRow>(
      `select ${COLUMNS} from tenant.knowledge_items where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, id.toLowerCase()],
    ),
  );
  return row ? toItem(row) : null;
}

// ---------- create ----------

export interface CreateItemInput {
  category: KnowledgeCategory;
  title: string;
  content: string;
  pinned?: boolean | undefined;
  /** Default: after the last fact of the category. */
  position?: number | undefined;
  /** Default `public`. */
  audience?: KnowledgeAudience | undefined;
}

/**
 * Adds a fact written by a person (origin `manual`). Refused with `ValidationError` when the
 * input is invalid or the tenant holds `MAX_ACTIVE_ITEMS` active facts (`knowledge_item_limit`).
 */
export async function createItem(
  db: TenantDb,
  actor: Actor,
  input: CreateItemInput,
): Promise<KnowledgeItem> {
  const issues: ValidationIssue[] = [];
  const category = categoryOf(input.category, issues);
  const title = titleOf(input.title, issues);
  const content = contentOf(input.content, issues);
  const pinned = input.pinned === undefined ? false : flagOf('pinned', input.pinned, issues);
  const position = input.position === undefined ? null : positionOf(input.position, issues);
  const audience = input.audience === undefined ? 'public' : audienceOf(input.audience, issues);
  if (issues.length > 0) refuse(issues);

  const id = newId();
  return commitChange(db, {
    actor,
    action: 'knowledge.item.create',
    object: { kind: 'knowledge_item', id },
    authorize: async () => {},
    validate: roomForOne,
    apply: async (tx) => {
      const [row] = await tx.query<ItemSqlRow>(
        `insert into tenant.knowledge_items (tenant_id, id, origin, category, title, content,
           pinned, position, created_by, updated_by, audience)
         values ($1::uuid, $2::uuid, 'manual', $3, $4, $5, $6, coalesce($7::int,
           (select coalesce(max(position) + 1, 0) from tenant.knowledge_items
             where tenant_id = $1::uuid and category = $3)), $8::uuid, $8::uuid, $9)
         returning ${COLUMNS}`,
        [tx.tenantId, id, category, title, content, pinned, position, actor.userId, audience],
      );
      return toItem(row as ItemSqlRow);
    },
    audit: (item) => ({
      category: item.category,
      origin: item.origin,
      pinned: item.pinned,
      ...(input.audience === undefined ? {} : { audience: item.audience }),
    }),
    events: () => [{ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id } }],
  });
}

// ---------- update ----------

export interface UpdateItemInput {
  id: string;
  expectedVersion: number;
  category?: KnowledgeCategory | undefined;
  title?: string | undefined;
  content?: string | undefined;
  position?: number | undefined;
  audience?: KnowledgeAudience | undefined;
}

/**
 * Changes a fact at its expected version and marks it as edited by the actor (`edited_by`), so
 * a crawl never changes it again. An unknown id is `KnowledgeNotFoundError`, a stale version
 * `KnowledgeConflictError`.
 */
export async function updateItem(
  db: TenantDb,
  actor: Actor,
  input: UpdateItemInput,
): Promise<KnowledgeItem> {
  const id = idOf(input.id);
  const issues: ValidationIssue[] = [];
  const category = input.category === undefined ? null : categoryOf(input.category, issues);
  const title = input.title === undefined ? null : titleOf(input.title, issues);
  const content = input.content === undefined ? null : contentOf(input.content, issues);
  const position = input.position === undefined ? null : positionOf(input.position, issues);
  const audience = input.audience === undefined ? null : audienceOf(input.audience, issues);
  if (issues.length > 0) refuse(issues);

  let changed: string[] = [];
  return commitChange(db, {
    actor,
    action: 'knowledge.item.update',
    object: { kind: 'knowledge_item', id },
    authorize: async () => {},
    validate: (tx) => lockItem(tx, id, input.expectedVersion),
    apply: async (tx) => {
      const [before] = await tx.query<ItemSqlRow>(
        `select ${COLUMNS} from tenant.knowledge_items where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, id],
      );
      if (before === undefined) throw new KnowledgeNotFoundError();
      changed = [
        ...(category !== null && category !== before.category ? ['category'] : []),
        ...(title !== null && title !== before.title ? ['title'] : []),
        ...(content !== null && content !== before.content ? ['content'] : []),
        ...(position !== null && position !== Number(before.position) ? ['position'] : []),
        ...(audience !== null && audience !== before.audience ? ['audience'] : []),
      ];
      const [row] = await tx.query<ItemSqlRow>(
        `update tenant.knowledge_items
            set category = coalesce($3, category), title = coalesce($4, title),
                content = coalesce($5, content), position = coalesce($6::int, position),
                audience = coalesce($8, audience),
                edited_by = coalesce($7::uuid, edited_by), updated_by = $7::uuid,
                version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${COLUMNS}`,
        [tx.tenantId, id, category, title, content, position, actor.userId, audience],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      return toItem(row);
    },
    audit: (item) => ({
      changed,
      ...(input.audience === undefined ? {} : { audience: item.audience }),
    }),
    events: () => [{ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id } }],
  });
}

// ---------- archive ----------

/**
 * Archives a fact (`archived: true`) or restores it (`false`) at its expected version, and marks
 * it as edited by the actor. A restore counts against `MAX_ACTIVE_ITEMS` like a create.
 */
export async function archiveItem(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number; archived: boolean },
): Promise<KnowledgeItem> {
  const id = idOf(input.id);
  const issues: ValidationIssue[] = [];
  const archived = flagOf('archived', input.archived, issues);
  if (issues.length > 0) refuse(issues);

  return commitChange(db, {
    actor,
    action: 'knowledge.item.archive',
    object: { kind: 'knowledge_item', id },
    authorize: async () => {},
    validate: async (tx) => {
      // The knowledge lock before the row lock, in the order a create takes them.
      if (!archived) await lockActiveItems(tx);
      await lockItem(tx, id, input.expectedVersion);
      if (!archived) {
        const [row] = await tx.query<{ active: boolean }>(
          `select archived_at is null as active from tenant.knowledge_items
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, id],
        );
        if (row?.active === false && (await activeItemCount(tx)) >= MAX_ACTIVE_ITEMS) {
          refuse([{ path: 'items', code: 'knowledge_item_limit' }]);
        }
      }
    },
    apply: async (tx) => {
      const [row] = await tx.query<ItemSqlRow>(
        `update tenant.knowledge_items
            set archived_at = case when $3::boolean then coalesce(archived_at, now()) end,
                edited_by = coalesce($4::uuid, edited_by), updated_by = $4::uuid,
                version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${COLUMNS}`,
        [tx.tenantId, id, archived, actor.userId],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      return toItem(row);
    },
    audit: () => ({ archived }),
    events: () => [{ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id } }],
  });
}

// ---------- pin ----------

/** Pins a fact (in every prompt, whatever its category) or unpins it, at its expected version. */
export async function pinItem(
  db: TenantDb,
  actor: Actor,
  input: { id: string; expectedVersion: number; pinned: boolean },
): Promise<KnowledgeItem> {
  const id = idOf(input.id);
  const issues: ValidationIssue[] = [];
  const pinned = flagOf('pinned', input.pinned, issues);
  if (issues.length > 0) refuse(issues);

  return commitChange(db, {
    actor,
    action: 'knowledge.item.pin',
    object: { kind: 'knowledge_item', id },
    authorize: async () => {},
    validate: (tx) => lockItem(tx, id, input.expectedVersion),
    apply: async (tx) => {
      const [row] = await tx.query<ItemSqlRow>(
        `update tenant.knowledge_items
            set pinned = $3, updated_by = $4::uuid, version = version + 1, updated_at = now()
          where tenant_id = $1::uuid and id = $2::uuid
          returning ${COLUMNS}`,
        [tx.tenantId, id, pinned, actor.userId],
      );
      if (row === undefined) throw new KnowledgeNotFoundError();
      return toItem(row);
    },
    audit: () => ({ pinned }),
    events: () => [{ topic: KNOWLEDGE_ITEM_CHANGED, payload: { id } }],
  });
}
