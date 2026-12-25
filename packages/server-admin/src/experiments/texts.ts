// Puts a wording of the platform's own mails into use and takes it back (Q43.603, Q43.607). Staff
// process only: `erp_client` holds no right on the two tables. Everything runs on the transaction it
// is given, so the change commits or rolls back with the record of whoever asked for it.
//
// The pointer row of the group is locked before anything else is read or written: of two changes at
// once the second waits, and finds as `before` what the first left. No row is ever deleted.
//
// A state, `before` or `after`, is a version and the time of the change that put it into use
// (`updated_at`). The version alone would not do: the same words may be put into use twice, and only
// the later change may then be taken back. Taking a change back restores the time with the version, so
// the change before it can be taken back as well. `rev` counts every change and never goes back.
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

/** `updated_at` to the microsecond, in UTC, whatever the session says. */
const AT = `to_char(updated_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
const TIME = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Refuses with codes alone: a refusal may be logged, and a text or a key is somebody's words. */
const invalid = (path: string, codes: readonly string[]): ExperimentError =>
  new ExperimentError('invalid', {
    issues: [...new Set(codes)].map((code) => ({ path, code })),
  });

/** The content as plain values of our own: whoever holds the original cannot change it any more. */
function plainCopy(content: unknown): unknown {
  try {
    return JSON.parse(JSON.stringify(content));
  } catch {
    throw invalid('version.content', ['text_shape']);
  }
}

interface Wording {
  ref: string;
  texts: TextContent['texts'];
}

/** The wording of a version of the group `subject` that may be sent, or a refusal. */
function wordingOf(subject: string, { ref, content }: TestVersion): Wording {
  const group = textGroup(subject);
  if (!group) throw invalid('subject', ['text_group']);
  const copy = plainCopy(content);
  const faults = faultsOfTexts(copy);
  if (faults.length > 0) {
    throw invalid(
      'version.content',
      faults.map(({ code }) => code),
    );
  }
  const wording = copy as TextContent;
  if (wording.group !== group.key) throw invalid('version.content', ['text_group']);
  if (ref !== textVersion(group, wording.texts).ref) throw invalid('version.ref', ['text_ref']);
  return { ref, texts: wording.texts };
}

/** What was in use since when; a `versionId` that is null is the built-in words. */
interface State {
  versionId: string | null;
  at: string;
}

/** A `before` or an `after` as `apply` gave it. */
function stateOf(path: 'before' | 'after', state: Json): State {
  const { versionId, at } = (state ?? {}) as { versionId?: unknown; at?: unknown };
  const isVersion = versionId === null || (typeof versionId === 'string' && UUID.test(versionId));
  if (isVersion && typeof at === 'string' && TIME.test(at) && !Number.isNaN(Date.parse(at))) {
    return { versionId: versionId as string | null, at };
  }
  throw invalid(path, ['invalid']);
}

/** Locks the pointer row of the group, made when there is none, and answers what is in use. */
async function lockPointer(tx: SqlRunner, group: string): Promise<State> {
  await tx.query(
    `insert into platform.texts_in_use (group_key, version_id, updated_at)
     values ($1::text, null, clock_timestamp())
     on conflict (group_key) do nothing`,
    [group],
  );
  const [row] = await tx.query<{ versionId: string | null; at: string }>(
    `select version_id::text as "versionId", ${AT} as at from platform.texts_in_use
      where group_key = $1::text for update`,
    [group],
  );
  if (!row) throw new Error('texts_in_use: the row of the group is gone');
  return { versionId: row.versionId, at: row.at };
}

/** The id of the stored wording; the same words are stored once, with the origin they first had. */
async function storedVersion(
  tx: SqlRunner,
  group: string,
  { ref: sha256, texts }: Wording,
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
    const versionId =
      wording.ref === BUILT_IN_REF ? null : await storedVersion(tx, subject, wording, testId);
    // Later than the change before it, also when the clock was set back in between.
    const [row] = await tx.query<{ at: string }>(
      `update platform.texts_in_use
          set version_id = $2::uuid, rev = rev + 1,
              updated_at = greatest(clock_timestamp(), updated_at + interval '1 microsecond')
        where group_key = $1::text
        returning ${AT} as at`,
      [subject, versionId],
    );
    if (!row) throw new Error('texts_in_use: the row of the group is gone');
    return { before: { ...before }, after: { versionId, at: row.at } };
  },

  /**
   * Takes back the change that gave `before` and `after`, or answers `changed_since` when its words are
   * no longer in use or were put into use again by a later change.
   */
  async undo(
    tx: SqlRunner,
    { subject, before, after }: { subject: string; before: Json; after: Json },
  ): Promise<'done' | 'changed_since'> {
    const [back, own] = [stateOf('before', before), stateOf('after', after)];
    const rows = await tx.query(
      `update platform.texts_in_use
          set version_id = $2::uuid, rev = rev + 1, updated_at = $3::timestamptz
        where group_key = $1::text and version_id is not distinct from $4::uuid
          and updated_at = $5::timestamptz
        returning group_key`,
      [subject, back.versionId, back.at, own.versionId, own.at],
    );
    return rows.length > 0 ? 'done' : 'changed_since';
  },
};
