// The business profile of a tenant (docs/design/part-45.md section 6, Q45.502): the one row of
// `tenant.knowledge_profile`, and the pictures of `tenant.knowledge_images` as readers get them.
// The profile has two writers, both here:
// - `saveProfile`, a change of its own (`commitChange`), for every origin;
// - `changePublicValues`, a step of the change that takes a public page back: it clears values of
//   the origin `public` or puts another value of that origin in their place, and can write no other.
//
// The order of the locks a change takes, for both: the tenant's source lock, the rows of its sources,
// their pages, the knowledge lock (./items.ts), the profile's row. The profile's row comes last, and
// whoever holds it takes none of the others, so no two changes can wait for each other.
//
// Each field is stored as `{ value, from, url, at }`. Which origin may replace which is decided
// here and nowhere else (`mayReplace`): what a person wrote is never overwritten by an answer or
// by a reading of the web. A field a person cleared is stored with a null value: it is never given
// out, and only a person fills it again.
//
// Audit rows and events carry the names of fields and their origins, never a value.
import {
  type Actor,
  commitChange,
  type Json,
  type OutboxEvent,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
  writeAuditEntry,
} from '@erp/db';
import {
  type BusinessProfile,
  PROFILE_FIELDS,
  PROFILE_INVALID,
  PROFILE_ORIGINS,
  type ProfileFieldName,
  type ProfileFrom,
  type ProfileValues,
  type PublicValue,
  parseProfileValue,
} from '@erp/knowledge';
import { sameValue } from '@erp/settings-registry';
import { z } from 'zod';
import { KnowledgeConflictError } from './errors.ts';

/** The topic of every change of the profile; its payload is `{ version }` only. */
export const KNOWLEDGE_PROFILE_CHANGED = 'knowledge.profile.changed';

/** One field as the caller gives it. Null clears it, and only a person can. */
export interface ProfileFieldInput<T> {
  value: T | null;
  from: ProfileFrom;
  /** The address the value was read at. */
  url?: string | null | undefined;
  /** When the value was read: ISO with its offset. Default now. */
  at?: string | undefined;
}
export type ProfileInput = {
  [K in ProfileFieldName]?: ProfileFieldInput<ProfileValues[K]> | undefined;
};

export interface SaveProfileResult {
  /** Null when nothing was written and the tenant has no profile. */
  version: number | null;
  profile: BusinessProfile;
  /** The given fields left as they were, because their origin may not replace what is there. */
  kept: string[];
}

// ---------- a field and its origin ----------

const originSchema = z.enum(PROFILE_ORIGINS);
// Normalized, so that nothing the database cannot store (a control character) is left in it.
const sourceSchema = z
  .url({ protocol: /^https?$/, normalize: true })
  .max(300)
  .nullable();
const inputSchema = z.strictObject({
  value: z.unknown(),
  from: originSchema,
  url: sourceSchema.default(null),
  at: z.iso
    .datetime({ offset: true })
    .transform((v) => new Date(v).toISOString())
    // Near year 0 or 9999 the offset can lead to a year of another length, unreadable later.
    .pipe(z.iso.datetime())
    .optional(),
});
const storedSchema = z.object({
  value: z.unknown(),
  from: originSchema,
  url: sourceSchema,
  at: z.iso.datetime(),
});

interface StoredField {
  value: unknown;
  from: ProfileFrom;
  url: string | null;
  at: string;
}
export type StoredFields = Record<string, unknown>;

const isFieldName = (name: string): name is ProfileFieldName =>
  (PROFILE_FIELDS as readonly string[]).includes(name);

/** The order of origins: whether a value from `by` may replace a stored one (undefined: none). */
function mayReplace(by: ProfileFrom, stored: ProfileFrom | undefined): boolean {
  if (by === 'person') return true;
  if (by === 'answer') return stored !== 'person';
  return stored !== 'person' && stored !== 'answer';
}

/** The origin of a stored field, also when its value no longer parses. */
function storedOrigin(field: unknown): ProfileFrom | undefined {
  const from = originSchema.safeParse((field as { from?: unknown } | null | undefined)?.from);
  return from.success ? from.data : undefined;
}

/** The given fields, checked; `at` is `now` where none was given. Any wrong one refuses them all. */
function checkedFields(fields: ProfileInput, now: string): Map<ProfileFieldName, StoredField> {
  const checked = new Map<ProfileFieldName, StoredField>();
  const issues: ValidationIssue[] = [];
  for (const [name, given] of Object.entries(fields)) {
    const input = given === undefined ? undefined : inputSchema.safeParse(given);
    if (isFieldName(name) && input === undefined) continue;
    if (isFieldName(name) && input?.success) {
      const { from, url, at = now } = input.data;
      if (input.data.value === null) {
        checked.set(name, { value: null, from, url, at });
        continue;
      }
      const parsed = parseProfileValue(name, input.data.value);
      if (parsed.ok) {
        checked.set(name, { value: parsed.value, from, url, at });
        continue;
      }
    }
    issues.push({ path: name, code: PROFILE_INVALID });
  }
  if (issues.length > 0) throw new ValidationError(issues);
  return checked;
}

/** What a reader gets: the fields that hold a value and still parse. */
export function profileOf(fields: StoredFields): BusinessProfile {
  const profile: Record<string, unknown> = {};
  for (const name of PROFILE_FIELDS) {
    const field = storedSchema.safeParse(fields[name]);
    if (!field.success || field.data.value === null) continue;
    const parsed = parseProfileValue(name, field.data.value);
    if (parsed.ok) {
      const { from, url, at } = field.data;
      profile[name] = { value: parsed.value, from, url, at };
    }
  }
  return profile as BusinessProfile;
}

interface Merged {
  /** All stored fields with the changed ones in place; what is not known here stays as it is. */
  fields: StoredFields;
  changed: ProfileFieldName[];
  kept: ProfileFieldName[];
}

function merge(stored: StoredFields, given: Map<ProfileFieldName, StoredField>): Merged {
  const out: Merged = { fields: { ...stored }, changed: [], kept: [] };
  for (const [name, field] of given) {
    // A source that found nothing says nothing about the field.
    if (field.value === null && field.from !== 'person') continue;
    if (!mayReplace(field.from, storedOrigin(stored[name]))) {
      out.kept.push(name);
      continue;
    }
    // The same value read again at the same place is no change: `at` stays the first time.
    const before = storedSchema.safeParse(stored[name]);
    if (before.success && sameValue({ ...before.data, at: '' }, { ...field, at: '' })) continue;
    out.fields[name] = field;
    out.changed.push(name);
  }
  return out;
}

// ---------- read ----------

type ProfileSqlRow = { fields: StoredFields; version: number };

/** The tenant's profile; `version` is null before the first write. */
export async function readProfile(
  db: TenantDb,
): Promise<{ version: number | null; profile: BusinessProfile }> {
  const [row] = await db.read((tx) =>
    tx.query<ProfileSqlRow>(
      'select fields, version from tenant.knowledge_profile where tenant_id = $1::uuid',
      [tx.tenantId],
    ),
  );
  if (row === undefined) return { version: null, profile: {} };
  return { version: Number(row.version), profile: profileOf(row.fields) };
}

/** A picture of the business. `objectKey` names its stored file, `sha256` the hash of its bytes. */
export interface KnowledgeImage {
  id: string;
  source: 'website' | 'file';
  pageUrl: string | null;
  objectKey: string;
  sha256: string;
  width: number;
  height: number;
  role: string;
  alt: string | null;
}

/** The most pictures a reader gets. */
export const MAX_IMAGES_READ = 100;

/** The tenant's pictures without the hidden ones: the logo first, then the largest. */
export async function readImages(tx: TenantReadTx | TenantWriteTx): Promise<KnowledgeImage[]> {
  const rows = await tx.query<{ [K in keyof KnowledgeImage]: KnowledgeImage[K] }>(
    `select id::text, source, page_url as "pageUrl", object_key as "objectKey", sha256, width,
            height, role, alt
       from tenant.knowledge_images
      where tenant_id = $1::uuid and not hidden
      order by role = 'logo' desc, width * height desc, id
      limit ${MAX_IMAGES_READ}`,
    [tx.tenantId],
  );
  return rows.map((row) => ({ ...row }));
}

// ---------- write ----------

/** The tenant's row, locked for the rest of the transaction; undefined when there is none. */
async function lockedRow(tx: TenantWriteTx): Promise<ProfileSqlRow | undefined> {
  const [row] = await tx.query<ProfileSqlRow>(
    `select fields, version from tenant.knowledge_profile where tenant_id = $1::uuid
       for update`,
    [tx.tenantId],
  );
  return row === undefined ? undefined : { fields: row.fields, version: Number(row.version) };
}

/** Thrown inside the change when nothing is to be written: rolls back, so no audit row. */
class NothingToWrite extends Error {
  constructor(readonly result: SaveProfileResult) {
    super('nothing to write');
  }
}

/**
 * Merges the given fields into the tenant's profile. An unknown field or a value, origin, address
 * or time that is not valid is a `ValidationError` and nothing is written; a field whose origin may
 * not replace what is stored is left as it is and named in `kept`. `expectedVersion` null means "no
 * profile yet", a number the version read before; anything else is `KnowledgeConflictError`. Left
 * out, the fields are merged into whatever is there. Nothing changed: no write, no audit row.
 */
export async function saveProfile(
  db: TenantDb,
  actor: Actor,
  fields: ProfileInput,
  options: {
    expectedVersion?: number | null | undefined;
    /**
     * Runs in the change before the profile's row is locked, so it may take any lock of the order at
     * the head of this file (./brand.ts holds the public pages it read from). What it throws ends the
     * change, and nothing is written.
     */
    first?: ((tx: TenantWriteTx) => Promise<void>) | undefined;
  } = {},
): Promise<SaveProfileResult> {
  const given = checkedFields(fields, new Date().toISOString());
  const expected = options.expectedVersion;
  let merged: Merged = { fields: {}, changed: [], kept: [] };
  let current: ProfileSqlRow | undefined;

  /** Merges into the locked row; ends the change when there is nothing to write. */
  const mergeInto = (row: ProfileSqlRow | undefined): void => {
    if (expected !== undefined && expected !== (row?.version ?? null)) {
      throw new KnowledgeConflictError();
    }
    current = row;
    merged = merge(row?.fields ?? {}, given);
    if (merged.changed.length === 0) {
      throw new NothingToWrite({
        version: row?.version ?? null,
        profile: profileOf(merged.fields),
        kept: merged.kept,
      });
    }
  };

  try {
    return await commitChange(db, {
      actor,
      action: 'knowledge.profile.update',
      object: { kind: 'knowledge_profile', id: db.tenantId },
      authorize: async () => {},
      validate: async (tx) => {
        await options.first?.(tx);
        mergeInto(await lockedRow(tx));
      },
      apply: async (tx) => {
        if (current === undefined) {
          const inserted = await tx.query(
            `insert into tenant.knowledge_profile (tenant_id, fields, updated_by)
             values ($1::uuid, $2::jsonb, $3::uuid)
             on conflict (tenant_id) do nothing
             returning version`,
            [tx.tenantId, JSON.stringify(merged.fields), actor.userId],
          );
          if (inserted.length > 0) {
            return { version: 1, profile: profileOf(merged.fields), kept: merged.kept };
          }
          // Another first write came in between: its row is there now, so merge into that one.
          mergeInto(await lockedRow(tx));
        }
        const [updated] = await tx.query<{ version: number }>(
          `update tenant.knowledge_profile
              set fields = $2::jsonb, version = version + 1, updated_by = $3::uuid,
                  updated_at = now()
            where tenant_id = $1::uuid
            returning version`,
          [tx.tenantId, JSON.stringify(merged.fields), actor.userId],
        );
        if (updated === undefined) throw new KnowledgeConflictError();
        return {
          version: Number(updated.version),
          profile: profileOf(merged.fields),
          kept: merged.kept,
        };
      },
      audit: (): Json => ({
        changed: merged.changed,
        kept: merged.kept,
        from: Object.fromEntries(
          [...merged.changed, ...merged.kept].map((name) => [
            name,
            given.get(name)?.from as ProfileFrom,
          ]),
        ),
      }),
      events: ({ version }) => [
        { topic: KNOWLEDGE_PROFILE_CHANGED, payload: { version: version as number } },
      ],
    });
  } catch (error) {
    if (error instanceof NothingToWrite) return error.result;
    throw error;
  }
}

/** What becomes of a value of a public page: another one of a public page, or null to clear it. */
export type PublicValues = Readonly<Record<string, PublicValue | null | undefined>>;

/**
 * Changes values of the origin `public`, inside the caller's change: `decide` gets the stored fields
 * and answers what becomes of some. What it answers is stored as `public`, whatever else it holds; a
 * field of any other origin stays as it is, and a value the profile does not take clears the field.
 * Resolves to the event the caller's change has to give out; none when nothing changed. The audit row
 * names the fields, as that of `saveProfile`. All of it stands or falls with the caller's change.
 *
 * Call it as the last step that takes a lock: it locks the profile's row, which comes after the
 * tenant's source lock, the sources' rows, their pages and the knowledge lock (see the head of this
 * file). The version is read under that lock, so a change beside it is waited for and not lost.
 */
export async function changePublicValues(
  tx: TenantWriteTx,
  actor: Actor,
  decide: (stored: StoredFields) => PublicValues,
): Promise<OutboxEvent[]> {
  const row = await lockedRow(tx);
  if (row === undefined) return [];
  const fields = { ...row.fields };
  const replaced: string[] = [];
  const cleared: string[] = [];
  const at = new Date().toISOString();
  // A copy: what `decide` writes into the fields it was shown is not stored with the others.
  for (const [name, given] of Object.entries(decide(structuredClone(row.fields)))) {
    if (given === undefined || !isFieldName(name)) continue;
    if (storedOrigin(fields[name]) !== 'public') continue;
    const parsed = given === null ? null : parseProfileValue(name, given.value);
    const url = sourceSchema.safeParse(given?.url);
    if (parsed?.ok === true && url.success && url.data !== null) {
      fields[name] = { value: parsed.value, from: 'public', url: url.data, at };
      replaced.push(name);
    } else {
      delete fields[name];
      cleared.push(name);
    }
  }
  const changed = [...replaced, ...cleared];
  if (changed.length === 0) return [];
  const version = row.version + 1;
  await tx.query(
    `update tenant.knowledge_profile
        set fields = $2::jsonb, version = $3::int, updated_by = $4::uuid, updated_at = now()
      where tenant_id = $1::uuid`,
    [tx.tenantId, JSON.stringify(fields), version, actor.userId],
  );
  await writeAuditEntry(tx, {
    actor,
    action: 'knowledge.profile.update',
    object: { kind: 'knowledge_profile', id: tx.tenantId },
    detail: {
      changed,
      kept: [],
      from: Object.fromEntries(replaced.map((name) => [name, 'public'])),
      cleared,
    },
  });
  return [{ topic: KNOWLEDGE_PROFILE_CHANGED, payload: { version } }];
}
