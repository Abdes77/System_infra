// Puts a wording of the platform's own mails into use and takes it back (Q43.603, Q43.607). Staff
// process only: `erp_client` holds no right on the two tables. Everything runs on the transaction it
// is given, so the change commits or rolls back with the record of whoever asked for it.
//
// The pointer row of the group is locked before anything else is read or written: of two changes at
// once the second waits, and finds as `before` what the first left. No row is ever deleted.
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Json, TestVersion } from '@erp/experiments';
import {
  BUILT_IN_REF,
  ExperimentError,
  faultsOfTexts,
  type TextContent,
  textGroup,
  textVersion,
} from '@erp/server/experiments';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Refuses with codes alone: a refusal may be logged, and a text or a key is somebody's words. */
const invalid = (path: string, codes: readonly string[]): ExperimentError =>
  new ExperimentError('invalid', {
    issues: [...new Set(codes)].map((code) => ({ path, code })),
  });

/** The wording of a version of the group `subject` that may be sent, or a refusal. */
function wordingOf(subject: string, { ref, content }: TestVersion): TextContent {
  const group = textGroup(subject);
  if (!group) throw invalid('subject', ['text_group']);
  const faults = faultsOfTexts(content);
  if (faults.length > 0) {
    throw invalid(
      'version.content',
      faults.map(({ code }) => code),
    );
  }
  const wording = content as unknown as TextContent;
  if (wording.group !== group.key) throw invalid('version.content', ['text_group']);
  if (ref !== textVersion(group, wording.texts).ref) throw invalid('version.ref', ['text_ref']);
  return wording;
}

/** The version a `before` or an `after` names; null is the built-in words. */
function versionIdOf(path: 'before' | 'after', state: Json): string | null {
  const id = (state as { versionId?: unknown } | null)?.versionId;
  if (id === null || (typeof id === 'string' && UUID.test(id))) return id;
  throw invalid(path, ['invalid']);
}

/** Locks the pointer row of the group, made when there is none, and answers what is in use. */
async function lockPointer(tx: SqlRunner, group: string): Promise<string | null> {
  await tx.query(
    `insert into platform.texts_in_use (group_key, version_id, updated_at)
     values ($1::text, null, clock_timestamp())
     on conflict (group_key) do nothing`,
    [group],
  );
  const [row] = await tx.query<{ version_id: string | null }>(
    `select version_id::text as version_id from platform.texts_in_use
      where group_key = $1::text for update`,
    [group],
  );
  if (!row) throw new Error('texts_in_use: the row of the group is gone');
  return row.version_id;
}

/** The id of the stored wording; the same words are stored once, with the origin they first had. */
async function storedVersion(
  tx: SqlRunner,
  { group, texts }: TextContent,
  sha256: string,
  testId: string | null,
): Promise<string> {
  await tx.query(
    `insert into platform.text_versions (id, group_key, texts, sha256, origin, at)
     values ($1::uuid, $2::text, $3::text::jsonb, $4::text,
             case when exists (select 1 from platform.experiments
                                where id = $5::uuid and origin = 'ai') then 'ai' else 'staff' end,
             clock_timestamp())
     on conflict (group_key, sha256) do nothing`,
    [newId(), group, JSON.stringify(texts), sha256, testId],
  );
  const [row] = await tx.query<{ id: string }>(
    `select id::text as id from platform.text_versions
      where group_key = $1::text and sha256 = $2::text`,
    [group, sha256],
  );
  if (!row) throw new Error('text_versions: the wording was not stored');
  return row.id;
}

/** The two moves of the kind `text`, always in the transaction of the record. */
export const textApply = {
  /**
   * Puts the version into use and says what was there before. Refuses, before anything is written,
   * what is no wording of the group that may be sent under its own `ref`.
   */
  async apply(
    tx: SqlRunner,
    { subject, version, testId }: { subject: string; version: TestVersion; testId: string | null },
  ): Promise<{ before: Json; after: Json }> {
    const wording = wordingOf(subject, version);
    const before = await lockPointer(tx, subject);
    const after =
      version.ref === BUILT_IN_REF ? null : await storedVersion(tx, wording, version.ref, testId);
    await tx.query(
      `update platform.texts_in_use
          set version_id = $2::uuid, rev = rev + 1, updated_at = clock_timestamp()
        where group_key = $1::text`,
      [subject, after],
    );
    return { before: { versionId: before }, after: { versionId: after } };
  },

  /** Puts `before` back, or answers `changed_since` when `after` is no longer in use. */
  async undo(
    tx: SqlRunner,
    { subject, before, after }: { subject: string; before: Json; after: Json },
  ): Promise<'done' | 'changed_since'> {
    const rows = await tx.query(
      `update platform.texts_in_use
          set version_id = $2::uuid, rev = rev + 1, updated_at = clock_timestamp()
        where group_key = $1::text and version_id is not distinct from $3::uuid
        returning group_key`,
      [subject, versionIdOf('before', before), versionIdOf('after', after)],
    );
    return rows.length > 0 ? 'done' : 'changed_since';
  },
};
