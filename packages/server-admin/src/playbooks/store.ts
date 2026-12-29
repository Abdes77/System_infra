// The rows of the industry playbooks (TKNW2S05b, autobuild/SPEC.md Q37.21 and Q37.23, docs/design
// part 37 M9): `platform.knowledge_playbooks`, one row per segment (a trade) and version, written as
// the admin role. A playbook belongs to no tenant; nothing here reads or writes a tenant's data.
//
// A generation is a row `generating` that the runner (`runner.ts`) claims with a lease, the pattern
// of docs/design/part-11.md 2.9. What a claim holds is its attempt and the end of its lease: every
// later claim raises `attempts`, so a holder whose lease was taken over matches no row and writes
// nothing. The version of a new row is allocated by the insert itself; two inserts that race for one
// version have one winner, and the other tries again with the next.
import { authDb, type SqlRunner } from '@erp/db';
import {
  normalizeUrl,
  type PlaybookDocument,
  type PlaybookIssue,
  parsePlaybookDocument,
  type SearchSource,
} from '@erp/knowledge/playbooks';
import type { PlaybookBrief, PlaybookFailureCode } from './generate.ts';

/** A generation is claimed at most this often; then its row is `failed`. */
export const MAX_GENERATION_ATTEMPTS = 3;
/** Rows `generating` at once, over all segments. */
export const MAX_GENERATING = 3;
/** How often an insert that lost the race for its version tries again. */
const VERSION_RETRIES = 3;

export type PlaybookStoreCode =
  /** The segment has a generation that has not ended. */
  | 'playbook_generation_running'
  /** `MAX_GENERATING` generations have not ended. */
  | 'playbook_generation_busy'
  /** The race for a version was lost every time; the caller may try again. */
  | 'CONFLICT'
  /** The document breaks the schema or a rule: `issues`. */
  | 'playbook_invalid_document'
  /** The version an edit is based on does not exist or has no document. */
  | 'playbook_unknown_version'
  /** The database cannot hold it: too large, or a character JSON columns refuse. */
  | 'playbook_not_storable'
  /** The version to publish does not exist. */
  | 'playbook_not_found'
  /** Only a draft is published. */
  | 'playbook_not_draft';

/** A refusal of the store; `code` is for the caller, the message holds no document text. */
export class PlaybookStoreError extends Error {
  constructor(
    readonly code: PlaybookStoreCode,
    readonly issues: readonly PlaybookIssue[] = [],
  ) {
    super(`playbook store: ${code}`);
    this.name = 'PlaybookStoreError';
  }
}

export interface PlaybookVersionRef {
  readonly segment: string;
  readonly version: number;
}

export interface WriteOptions {
  /** Runs in the transaction of the write, after it: the caller's audit row. */
  readonly record?: (tx: SqlRunner, row: PlaybookVersionRef) => Promise<void>;
}

const db = () => authDb('admin');

// ---------- what the database refuses ----------

type DbError = { code?: unknown; constraint_name?: unknown };
const dbError = (error: unknown): DbError =>
  typeof error === 'object' && error !== null ? (error as DbError) : {};
const breaksUnique = (error: unknown, constraint: string): boolean =>
  dbError(error).code === '23505' && dbError(error).constraint_name === constraint;

const SIZE_CHECKS: readonly unknown[] = [
  'knowledge_playbooks_document_size',
  'knowledge_playbooks_brief_size',
];

/** The refusal of a value no JSON column holds, or of one over its size; other errors unchanged. */
function storeErrorOf(error: unknown): unknown {
  const { code, constraint_name: constraint } = dbError(error);
  const refused =
    code === '22P05' || code === '22P02' || (code === '23514' && SIZE_CHECKS.includes(constraint));
  return refused ? new PlaybookStoreError('playbook_not_storable') : error;
}

// ---------- new rows ----------

/** The next version of segment `$1`, inside an insert. */
const NEXT_VERSION = `(select coalesce(max(version), 0) + 1
                         from platform.knowledge_playbooks where segment = $1)`;

/** Runs a transaction that inserts a row; one that lost its version to another starts again. */
async function inserting(
  insert: (tx: SqlRunner) => Promise<PlaybookVersionRef>,
  { record }: WriteOptions,
): Promise<PlaybookVersionRef> {
  for (let retries = 0; ; retries += 1) {
    try {
      return await db().transaction(async (tx) => {
        const row = await insert(tx);
        await record?.(tx, row);
        return row;
      });
    } catch (error) {
      if (breaksUnique(error, 'knowledge_playbooks_generating_idx')) {
        throw new PlaybookStoreError('playbook_generation_running');
      }
      if (!breaksUnique(error, 'knowledge_playbooks_pkey')) throw storeErrorOf(error);
      if (retries === VERSION_RETRIES) throw new PlaybookStoreError('CONFLICT');
    }
  }
}

const refOf = (rows: readonly { version: number }[], segment: string): PlaybookVersionRef => {
  const row = rows[0];
  if (row === undefined) throw new Error('playbook store: the insert returned no row');
  return { segment, version: row.version };
};

/**
 * Opens a generation: a new version `generating`, which the runner of the staff worker picks up.
 * Refused `playbook_generation_running` or `playbook_generation_busy`.
 */
export function openGeneration(
  input: { segment: string; brief: PlaybookBrief; staffId: string | null },
  options: WriteOptions = {},
): Promise<PlaybookVersionRef> {
  return inserting(async (tx) => {
    // One opening at a time, so that two at once cannot both be the last one allowed.
    await tx.query(
      `select pg_advisory_xact_lock(hashtext('platform.knowledge_playbooks:generating'))`,
    );
    const [open] = await tx.query<{ own: number; total: number }>(
      `select count(*) filter (where segment = $1)::int as own, count(*)::int as total
         from platform.knowledge_playbooks where status = 'generating'`,
      [input.segment],
    );
    if ((open?.own ?? 0) > 0) throw new PlaybookStoreError('playbook_generation_running');
    if ((open?.total ?? 0) >= MAX_GENERATING) {
      throw new PlaybookStoreError('playbook_generation_busy');
    }
    const rows = await tx.query<{ version: number }>(
      `insert into platform.knowledge_playbooks (segment, version, status, origin, brief, created_by)
       select $1, ${NEXT_VERSION}, 'generating', 'generated', $2::text::jsonb, $3::uuid
       returning version`,
      [input.segment, JSON.stringify(input.brief), input.staffId],
    );
    return refOf(rows, input.segment);
  }, options);
}

/**
 * Saves a hand-edited document as a new draft. The schema and the rules must hold (refused
 * `playbook_invalid_document` with the issues); completeness is the caller's to report. With
 * `basedOn`, the version edited, the draft keeps that version's research pages it still cites.
 */
export async function saveEdited(
  input: { segment: string; document: unknown; basedOn?: number; staffId: string | null },
  options: WriteOptions = {},
): Promise<PlaybookVersionRef & { readonly document: PlaybookDocument }> {
  const parsed = parsePlaybookDocument(input.document);
  if (!parsed.ok) throw new PlaybookStoreError('playbook_invalid_document', parsed.issues);
  const { document } = parsed;
  const sources =
    input.basedOn === undefined
      ? []
      : await citedSources({ segment: input.segment, version: input.basedOn }, document);
  const row = await inserting(async (tx) => {
    const rows = await tx.query<{ version: number }>(
      `insert into platform.knowledge_playbooks
         (segment, version, status, origin, document, sources, created_by)
       select $1, ${NEXT_VERSION}, 'draft', 'edited', $2::text::jsonb, $3::text::jsonb, $4::uuid
       returning version`,
      [input.segment, JSON.stringify(document), JSON.stringify(sources), input.staffId],
    );
    return refOf(rows, input.segment);
  }, options);
  return { ...row, document };
}

async function citedSources(
  base: PlaybookVersionRef,
  document: PlaybookDocument,
): Promise<SearchSource[]> {
  const version = await getPlaybookVersion(base.segment, base.version);
  if (!version?.document) throw new PlaybookStoreError('playbook_unknown_version');
  const cited = new Set(document.sources.map((source) => normalizeUrl(source.url)));
  return playbookSources(version.sources).filter((source) => cited.has(normalizeUrl(source.url)));
}

// ---------- publishing ----------

/**
 * Publishes a draft, in one transaction: the version published before becomes `retired`. The
 * document is checked again first, because the rules may have changed since it was stored. Refused
 * `playbook_not_found`, `playbook_not_draft`, `playbook_invalid_document` with the issues, or
 * `CONFLICT` when another writer published a version of the segment meanwhile.
 */
export async function publishDraft(
  input: PlaybookVersionRef & { readonly staffId: string | null },
  { record }: WriteOptions = {},
): Promise<PlaybookVersionRef> {
  const row: PlaybookVersionRef = { segment: input.segment, version: input.version };
  const key = [row.segment, row.version];
  try {
    await db().transaction(async (tx) => {
      // One publication of a segment at a time: the second then sees, and retires, the first.
      await tx.query(
        `select pg_advisory_xact_lock(hashtext('platform.knowledge_playbooks:publish:' || $1))`,
        [row.segment],
      );
      const [found] = await tx.query<{ status: PlaybookStatus; document: unknown }>(
        `select status, document from platform.knowledge_playbooks
          where segment = $1 and version = $2 for update`,
        key,
      );
      if (!found) throw new PlaybookStoreError('playbook_not_found');
      if (found.status !== 'draft') throw new PlaybookStoreError('playbook_not_draft');
      const parsed = parsePlaybookDocument(found.document);
      if (!parsed.ok) throw new PlaybookStoreError('playbook_invalid_document', parsed.issues);
      await tx.query(
        `update platform.knowledge_playbooks set status = 'retired', updated_at = now()
          where segment = $1 and status = 'published'`,
        [row.segment],
      );
      await tx.query(
        `update platform.knowledge_playbooks
            set status = 'published', published_at = now(), published_by = $3::uuid,
                updated_at = now()
          where segment = $1 and version = $2`,
        [...key, input.staffId],
      );
      await record?.(tx, row);
    });
  } catch (error) {
    if (breaksUnique(error, 'knowledge_playbooks_published_idx')) {
      throw new PlaybookStoreError('CONFLICT');
    }
    throw error;
  }
  return row;
}

// ---------- the lease of a generation ----------

/** A claimed generation: the row, what was asked for, and what its holder holds. */
export interface HeldGeneration extends PlaybookVersionRef {
  readonly brief: PlaybookBrief;
  /** Which claim of the row this is, from 1. */
  readonly attempts: number;
  readonly leaseUntil: Date;
}

/**
 * Claims the oldest generation nobody holds, for `leaseMs` from `now`, in one statement; null when
 * there is none. A row another process is claiming is skipped, never waited for.
 */
export async function claimGeneration(opts: {
  now: Date;
  leaseMs: number;
}): Promise<HeldGeneration | null> {
  const leaseUntil = new Date(opts.now.getTime() + opts.leaseMs);
  const [row] = await db().query<{
    segment: string;
    version: number;
    brief: PlaybookBrief;
    attempts: number;
  }>(
    `update platform.knowledge_playbooks
        set lease_until = $2::timestamptz, attempts = attempts + 1, updated_at = now()
      where (segment, version) = (
              select segment, version from platform.knowledge_playbooks
               where status = 'generating' and attempts < $3
                 and (lease_until is null or lease_until < $1::timestamptz)
               order by created_at, segment
               limit 1
                 for update skip locked)
      returning segment, version, brief, attempts`,
    [opts.now.toISOString(), leaseUntil.toISOString(), MAX_GENERATION_ATTEMPTS],
  );
  return row ? { ...row, leaseUntil } : null;
}

/**
 * Fails the generations whose last attempt ended without a word: the process died in it, so its
 * lease ran out. Answers how many.
 */
export async function failLostGenerations(opts: { now: Date }): Promise<number> {
  const code: PlaybookFailureCode = 'playbook_model_failed';
  const rows = await db().query(
    `update platform.knowledge_playbooks
        set status = 'failed', error_code = $3, lease_until = null, updated_at = now()
      where status = 'generating' and attempts >= $2
        and (lease_until is null or lease_until < $1::timestamptz)
      returning version`,
    [opts.now.toISOString(), MAX_GENERATION_ATTEMPTS, code],
  );
  return rows.length;
}

/** Sets `set` on the row while `held` still holds it; false when its lease was lost. */
async function writeHeld(
  held: HeldGeneration,
  tokens: number,
  set: string,
  params: readonly unknown[] = [],
): Promise<boolean> {
  const rows = await db().query(
    `update platform.knowledge_playbooks
        set lease_until = null, tokens = tokens + $5::bigint, updated_at = now()${set}
      where segment = $1 and version = $2 and status = 'generating'
        and attempts = $3 and lease_until = $4::timestamptz
      returning version`,
    [
      held.segment,
      held.version,
      held.attempts,
      held.leaseUntil.toISOString(),
      Math.max(0, Math.round(tokens)),
      ...params,
    ],
  );
  return rows.length > 0;
}

/** Ends a generation as a draft. False, and nothing written, when the lease was lost. */
export async function finishDraft(
  held: HeldGeneration,
  result: { document: PlaybookDocument; sources: readonly SearchSource[]; tokens: number },
): Promise<boolean> {
  try {
    return await writeHeld(
      held,
      result.tokens,
      `, status = 'draft', document = $6::text::jsonb, sources = $7::text::jsonb`,
      [JSON.stringify(result.document), JSON.stringify(result.sources)],
    );
  } catch (error) {
    throw storeErrorOf(error);
  }
}

/** Ends a generation as failed. False, and nothing written, when the lease was lost. */
export const failGeneration = (
  held: HeldGeneration,
  code: PlaybookFailureCode,
  tokens = 0,
): Promise<boolean> => writeHeld(held, tokens, `, status = 'failed', error_code = $6`, [code]);

/** Gives the lease back, so that the next claim tries again. False when it was already lost. */
export const releaseGeneration = (held: HeldGeneration, tokens = 0): Promise<boolean> =>
  writeHeld(held, tokens, '');

// ---------- reads for staff ----------

export type PlaybookStatus = 'generating' | 'draft' | 'published' | 'retired' | 'failed';

/** One version, without its brief. */
export interface PlaybookVersion extends PlaybookVersionRef {
  readonly status: PlaybookStatus;
  readonly origin: 'generated' | 'edited';
  readonly document: PlaybookDocument | null;
  /** The pages its research used. */
  readonly sources: readonly SearchSource[];
  readonly errorCode: string | null;
  readonly tokens: number;
  readonly attempts: number;
  readonly createdBy: string | null;
  readonly createdAt: Date;
  readonly publishedBy: string | null;
  readonly publishedAt: Date | null;
}

const VERSION_COLUMNS = `segment, version, status, origin, document, sources,
  error_code as "errorCode", tokens::float8 as tokens, attempts,
  created_by::text as "createdBy", created_at as "createdAt",
  published_by::text as "publishedBy", published_at as "publishedAt"`;

type VersionRow = PlaybookVersion & Record<string, unknown>;

export interface PlaybookSegment {
  readonly segment: string;
  readonly published: { readonly version: number; readonly publishedAt: Date } | null;
  readonly generating: boolean;
  /** How many versions it has, of any status. */
  readonly versions: number;
}

/** The segments that have a version, by name, each with its published one. */
export async function listPlaybookSegments(limit = 500): Promise<PlaybookSegment[]> {
  const rows = await db().query<{
    segment: string;
    version: number | null;
    published_at: Date | null;
    generating: boolean;
    versions: number;
  }>(
    `select segment, max(version) filter (where status = 'published') as version,
            max(published_at) filter (where status = 'published') as published_at,
            bool_or(status = 'generating') as generating, count(*)::int as versions
       from platform.knowledge_playbooks group by segment order by segment limit $1`,
    [limit],
  );
  return rows.map((row) => ({
    segment: row.segment,
    published:
      row.version === null || row.published_at === null
        ? null
        : { version: row.version, publishedAt: row.published_at },
    generating: row.generating,
    versions: row.versions,
  }));
}

/** The versions of a segment, newest first. */
export const listPlaybookVersions = (segment: string, limit = 50): Promise<PlaybookVersion[]> =>
  db().query<VersionRow>(
    `select ${VERSION_COLUMNS} from platform.knowledge_playbooks
      where segment = $1 order by version desc limit $2`,
    [segment, limit],
  );

/** One version; null when it does not exist. */
export async function getPlaybookVersion(
  segment: string,
  version: number,
): Promise<PlaybookVersion | null> {
  const [row] = await db().query<VersionRow>(
    `select ${VERSION_COLUMNS} from platform.knowledge_playbooks
      where segment = $1 and version = $2`,
    [segment, version],
  );
  return row ?? null;
}

/** The published version of a segment; null when it has none. */
export async function getPublishedVersion(segment: string): Promise<PlaybookVersion | null> {
  const [row] = await db().query<VersionRow>(
    `select ${VERSION_COLUMNS} from platform.knowledge_playbooks
      where segment = $1 and status = 'published'`,
    [segment],
  );
  return row ?? null;
}

/** As many pages as a document can cite, and the lengths of a title and a URL there. */
const MAX_SOURCES = 40;
const MAX_SOURCE_TEXT = 200;
const MAX_SOURCE_URL = 2_000;
/** Cut by whole characters: half a surrogate pair could not be stored again. */
const cut = (text: string): string => [...text].slice(0, MAX_SOURCE_TEXT).join('');

/**
 * The research pages of a row, which the database checks for neither shape nor size: web pages
 * with a URL and a title only, long texts cut, at most `MAX_SOURCES`.
 */
export function playbookSources(stored: unknown): SearchSource[] {
  if (!Array.isArray(stored)) return [];
  const pages: SearchSource[] = [];
  for (const item of stored as (Partial<Record<keyof SearchSource, unknown>> | null)[]) {
    if (pages.length === MAX_SOURCES) break;
    const { url, title, pageAge } = item ?? {};
    if (typeof url !== 'string' || typeof title !== 'string') continue;
    if (url.length > MAX_SOURCE_URL || normalizeUrl(url) === null) continue;
    pages.push({
      url,
      title: cut(title),
      pageAge: typeof pageAge === 'string' ? cut(pageAge) : null,
    });
  }
  return pages;
}
