// The rows of automations and their versions (track TSI1, docs/design/part-44.md section 6,
// autobuild/steps/TSI1-contract.md E), written as the admin role. Every function takes the open
// transaction of its caller, so a move, its event and its audit row stand or fall together.
import type { Content, VersionState } from '@erp/automations';
import type { JsonObject, SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { baseSha256, contentSha256 } from '@erp/server';

export type VersionOrigin = 'code' | 'improver' | 'staff';

export interface AutomationRow {
  key: string;
  inUse: number | null;
  previous: number | null;
  /** The version that holds the text of the code. */
  base: number | null;
  /** The hash of the base last seen in a tick (`baseSha256`), and since when. */
  baseSeen: string | null;
  baseSeenSince: Date | null;
  rev: number;
}

export interface StoredVersion {
  number: number;
  parent: number | null;
  origin: VersionOrigin;
  fork: boolean;
  format: number;
  content: Content;
  state: VersionState;
  setAside: boolean;
}

/** The row of an automation, locked until the transaction ends; null when there is none. */
export async function lockAutomation(tx: SqlRunner, key: string): Promise<AutomationRow | null> {
  const [row] = await tx.query<AutomationRow & Record<string, unknown>>(
    `select key, in_use as "inUse", previous, base, base_seen as "baseSeen",
            base_seen_since as "baseSeenSince", rev
       from platform.automations where key = $1 for update`,
    [key],
  );
  return row ?? null;
}

export async function getVersion(
  tx: SqlRunner,
  key: string,
  number: number,
): Promise<StoredVersion | null> {
  const [row] = await tx.query<StoredVersion & Record<string, unknown>>(
    `select number, parent, origin, fork, format, content, state, set_aside as "setAside"
       from platform.automation_versions where key = $1 and number = $2`,
    [key, number],
  );
  return row ?? null;
}

/** How often an insert that lost its number to another one tries again. */
const NUMBER_RETRIES = 20;

/**
 * A new version with the next number, or the one that holds this content already (`existed`),
 * whoever wrote it. Two processes at once: the unique hash decides, and the loser reads the row of
 * the winner.
 */
export async function insertVersion(
  tx: SqlRunner,
  v: {
    key: string;
    parent: number | null;
    origin: VersionOrigin;
    fork?: boolean;
    format: number;
    content: Content;
    state: VersionState;
    createdBy: string | null;
  },
): Promise<{ number: number; existed: boolean }> {
  const sha256 = contentSha256(v.content);
  for (let retries = 0; retries <= NUMBER_RETRIES; retries += 1) {
    const [there] = await tx.query<{ number: number }>(
      `select number from platform.automation_versions
        where key = $1 and format = $2 and sha256 = $3`,
      [v.key, v.format, sha256],
    );
    if (there) return { number: there.number, existed: true };
    const [added] = await tx.query<{ number: number }>(
      `insert into platform.automation_versions
         (key, number, parent, origin, fork, format, content, sha256, state, created_by)
       select $1, coalesce(max(number), 0) + 1, $2::int, $3, $4::boolean, $5::int,
              $6::text::jsonb, $7, $8, $9::uuid
         from platform.automation_versions where key = $1
       on conflict do nothing
       returning number`,
      [
        v.key,
        v.parent,
        v.origin,
        v.fork ?? false,
        v.format,
        JSON.stringify(v.content),
        sha256,
        v.state,
        v.createdBy,
      ],
    );
    if (added) return { number: added.number, existed: false };
  }
  throw new Error('automation store: no number was free for a new version');
}

/**
 * The one way the pointer moves; null, and nothing written, when `rev` is no longer the row's or
 * `to` is in use already. `byStaff`: the version that is left is set aside when it is the code's:
 * its origin is `code`, or `automations.base` names it, or it is the base the last tick saw, which
 * `base` names only after five minutes. Else the tick would soon undo what staff did.
 */
export async function movePointer(
  tx: SqlRunner,
  m: { key: string; rev: number; to: number; byStaff: boolean },
): Promise<{ from: number | null; to: number; rev: number } | null> {
  const [moved] = await tx.query<{
    from: number | null;
    rev: number;
    base: number | null;
    baseSeen: string | null;
  }>(
    `update platform.automations
        set previous = in_use, in_use = $3::int, replaced_at = now(), rev = rev + 1,
            burst_put_in_use =
              case when burst_put_in_use = in_use then $3::int else burst_put_in_use end,
            updated_at = now()
      where key = $1 and rev = $2 and in_use is distinct from $3::int
      returning previous as "from", rev, base, base_seen as "baseSeen"`,
    [m.key, m.rev, m.to],
  );
  if (!moved) return null;
  const came = await tx.query(
    `update platform.automation_versions
        set state = 'in_use', set_aside = false, last_in_use_at = now()
      where key = $1 and number = $2 returning number`,
    [m.key, m.to],
  );
  if (came.length === 0) throw new Error('automation store: the version to use does not exist');
  if (moved.from !== null) {
    const left = m.byStaff ? await getVersion(tx, m.key, moved.from) : null;
    const setAside =
      left !== null &&
      (left.origin === 'code' || left.number === moved.base || baseSha256(left) === moved.baseSeen);
    await tx.query(
      `update platform.automation_versions
          set state = case when state = 'returned' then state else 'kept' end,
              set_aside = $3::boolean, last_in_use_at = now()
        where key = $1 and number = $2`,
      [m.key, moved.from, setAside],
    );
  }
  return { from: moved.from, to: m.to, rev: moved.rev };
}

/** What happened. Never a tenant's id or a text in it (P5). */
export async function insertEvent(
  tx: SqlRunner,
  e: {
    key: string;
    number?: number;
    event: string;
    code?: string;
    detail?: JsonObject;
    staffId?: string | null;
  },
): Promise<void> {
  await tx.query(
    `insert into platform.automation_events (id, key, number, event, code, detail, staff_id)
     values ($1, $2, $3, $4, $5, $6::text::jsonb, $7)`,
    [
      newId(),
      e.key,
      e.number ?? null,
      e.event,
      e.code ?? null,
      JSON.stringify(e.detail ?? {}),
      e.staffId ?? null,
    ],
  );
}
