// The rows of automations and their versions (track TSI1, docs/design/part-44.md section 6,
// autobuild/steps/TSI1-contract.md E), written as the admin role. Every function takes the open
// transaction of its caller, so a move, its event and its audit row stand or fall together. The last
// section is what staff do (TSI1S10); a refusal there is an `AutomationRefusal`.
import {
  type AutomationDef,
  type Content,
  type ContentProblem,
  checkContent,
  type VersionState,
} from '@erp/automations';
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

// ---------- what staff do ----------

export type RefusalReason =
  | 'stale'
  | 'already_in_use'
  | 'not_used_before'
  | 'needs_confirm'
  | 'other_format';

/** Why a change of staff was refused; the transaction it is thrown in writes nothing. */
export class AutomationRefusal extends Error {
  readonly why:
    | { code: 'not_found' }
    | { code: 'unknown_base' }
    | { code: 'conflict'; reason: RefusalReason }
    | { code: 'content'; problems: readonly ContentProblem[] };
  constructor(why: AutomationRefusal['why']) {
    super(`automations: refused, ${why.code === 'conflict' ? why.reason : why.code}`);
    this.name = 'AutomationRefusal';
    this.why = why;
  }
}

const notFound = () => new AutomationRefusal({ code: 'not_found' });
const conflict = (reason: RefusalReason) => new AutomationRefusal({ code: 'conflict', reason });

/**
 * A version staff wrote from version `basedOn`; it is not put in use. `def`: the definition of this
 * build, undefined when it has none. A content that is there already answers its row, without an
 * event.
 */
export async function writeByStaff(
  tx: SqlRunner,
  def: AutomationDef | undefined,
  v: { key: string; basedOn: number; content: unknown; staffId: string },
): Promise<{ number: number; existed: boolean }> {
  if ((await lockAutomation(tx, v.key)) === null) throw notFound();
  if (def === undefined) throw conflict('other_format');
  if ((await getVersion(tx, v.key, v.basedOn)) === null) {
    throw new AutomationRefusal({ code: 'unknown_base' });
  }
  const checked = checkContent(def, v.content);
  if (!checked.ok) throw new AutomationRefusal({ code: 'content', problems: checked.problems });
  const written = await insertVersion(tx, {
    key: v.key,
    parent: v.basedOn,
    origin: 'staff',
    format: def.format,
    content: checked.content,
    state: 'written',
    createdBy: v.staffId,
  });
  if (!written.existed) {
    await insertEvent(tx, {
      key: v.key,
      number: written.number,
      event: 'written',
      staffId: v.staffId,
    });
  }
  return written;
}

/**
 * Was in use before, or was deployed and then set aside by staff while it waited: no untested text.
 */
const usedBefore = (v: StoredVersion): boolean =>
  v.state === 'kept' || v.state === 'returned' || (v.state === 'ready' && v.setAside);

/**
 * Puts an earlier version in use for staff. `stale` is judged first: of two staff members at once
 * the second learns that something changed, not what it means for the version asked for.
 */
export async function putBackByStaff(
  tx: SqlRunner,
  def: AutomationDef | undefined,
  m: {
    key: string;
    number: number;
    rev: number;
    reason: string;
    confirm: boolean;
    staffId: string;
  },
): Promise<{ from: number | null; to: number; rev: number }> {
  const row = await lockAutomation(tx, m.key);
  if (row === null) throw notFound();
  const version = await getVersion(tx, m.key, m.number);
  if (version === null) throw notFound();
  if (row.rev !== m.rev) throw conflict('stale');
  if (row.inUse === m.number) throw conflict('already_in_use');
  if (!usedBefore(version)) throw conflict('not_used_before');
  if (
    def === undefined ||
    version.format !== def.format ||
    !checkContent(def, version.content).ok
  ) {
    throw conflict('other_format');
  }
  if (version.state === 'returned' && !m.confirm) throw conflict('needs_confirm');
  const moved = await movePointer(tx, { key: m.key, rev: m.rev, to: m.number, byStaff: true });
  if (moved === null) throw conflict('stale');
  await holdWaitingBases(tx, def, row, version);
  await insertEvent(tx, {
    key: m.key,
    number: m.number,
    event: 'put_back',
    detail: { from: moved.from, reason: m.reason },
    staffId: m.staffId,
  });
  return moved;
}

/**
 * The pointer leaves a version of the code by itself for the next base (`nextMove` of
 * register.ts). So when staff put such a version back, the bases that are deployed now are set
 * aside, or a tick would soon undo what staff chose: the one of this build, made a version here when
 * no tick has seen it yet, and the one the last tick saw. Staff can still choose them later
 * (`usedBefore`): so one that staff wrote before it was deployed becomes `ready`, as every base of
 * the code is. A base deployed afterwards comes into use as always.
 */
async function holdWaitingBases(
  tx: SqlRunner,
  def: AutomationDef,
  before: AutomationRow,
  now: StoredVersion,
): Promise<void> {
  const { key } = before;
  if (now.origin !== 'code' && now.number !== before.base) return;
  const own = await insertVersion(tx, {
    key,
    parent: before.inUse,
    origin: 'code',
    format: def.format,
    content: def.base,
    state: 'ready',
    createdBy: null,
  });
  if (!own.existed) await insertEvent(tx, { key, number: own.number, event: 'code_ready' });
  const seen =
    before.baseSeen === null ||
    before.baseSeen === baseSha256({ format: def.format, content: def.base })
      ? null
      : await numberOfBase(tx, key, before.baseSeen);
  await tx.query(
    `update platform.automation_versions
        set set_aside = true, state = case when state = 'written' then 'ready' else state end
      where key = $1 and number = any($2::int[]) and number <> $3::int`,
    [key, [own.number, ...(seen === null ? [] : [seen])], now.number],
  );
}

/** How many contents are read at once; each has up to 64 KB. */
const CONTENTS_AT_ONCE = 50;

/** The version with this `baseSha256`, which no column holds: compared one by one, newest first. */
async function numberOfBase(tx: SqlRunner, key: string, sha256: string): Promise<number | null> {
  let below: number | null = null;
  for (;;) {
    const rows: { number: number; format: number; content: Content }[] = await tx.query(
      `select number, format, content from platform.automation_versions
        where key = $1 and ($2::int is null or number < $2::int)
        order by number desc limit ${CONTENTS_AT_ONCE}`,
      [key, below],
    );
    const found = rows.find((v) => baseSha256(v) === sha256);
    if (found) return found.number;
    if (rows.length < CONTENTS_AT_ONCE) return null;
    below = rows.at(-1)?.number ?? null;
  }
}

/** What stands in `tenant_id` of a switch that is about no tenant. */
const NO_TENANT = '00000000-0000-0000-0000-000000000000';

/**
 * Locks the tenant's row and says whether there is an active one. Always the first statement on
 * that tenant in a transaction of staff (order 477 of the board): the deletion of a tenant takes
 * its row before its switches, too.
 */
async function lockActiveTenant(tx: SqlRunner, tenantId: string): Promise<boolean> {
  const [tenant] = await tx.query<{ status: string }>(
    'select status from platform.tenants where id = $1::uuid for update',
    [tenantId],
  );
  return tenant?.status === 'active';
}

/** The row of a switch after a change, `at` as ISO text. */
export type StoredSwitch = {
  freeze: boolean;
  base: boolean;
  rev: number;
  setBy: string | null;
  at: string;
};

/**
 * Sets one switch: `tenantId` null and `key` '' for everything, a key for one automation, a tenant
 * for that tenant alone. What is left out stays. It takes no lock on an automation, so it never
 * waits for a tick. `inCode`: this build has the key, which need not be registered yet.
 */
export async function switchByStaff(
  tx: SqlRunner,
  s: {
    key: string;
    tenantId: string | null;
    inCode: boolean;
    freeze?: boolean | undefined;
    base?: boolean | undefined;
    rev: number;
    staffId: string;
  },
): Promise<StoredSwitch> {
  if (s.tenantId !== null && !(await lockActiveTenant(tx, s.tenantId))) throw notFound();
  if (s.key !== '' && !s.inCode) {
    const known = await tx.query('select 1 from platform.automations where key = $1', [s.key]);
    if (known.length === 0) throw notFound();
  }
  const scope = s.tenantId !== null ? 'tenant' : s.key === '' ? 'all' : 'automation';
  const row = [scope, s.key, s.tenantId ?? NO_TENANT];
  const values = [s.freeze ?? null, s.base ?? null, s.staffId];
  const answer = `"freeze", base, rev, set_by::text as "setBy",
       to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at`;
  const change = () =>
    tx.query<StoredSwitch>(
      `update platform.automation_switches
          set "freeze" = coalesce($4::boolean, "freeze"), base = coalesce($5::boolean, base),
              rev = rev + 1, set_by = $6::uuid, at = now()
        where scope = $1 and key = $2 and tenant_id = $3::uuid and rev = $7::int
        returning ${answer}`,
      [...row, ...values, s.rev],
    );
  let [changed] = await change();
  if (changed === undefined && s.rev === 0) {
    [changed] = await tx.query<StoredSwitch>(
      `insert into platform.automation_switches
         (scope, key, tenant_id, "freeze", base, rev, set_by)
       values ($1, $2, $3::uuid, coalesce($4::boolean, false), coalesce($5::boolean, false), 1,
               $6::uuid)
       on conflict do nothing
       returning ${answer}`,
      [...row, ...values],
    );
    // A row with `rev` 0 that came in between is nobody's choice (the tick writes such rows).
    if (changed === undefined) [changed] = await change();
  }
  if (changed === undefined) throw conflict('stale');
  await insertEvent(tx, {
    key: s.key,
    event: 'switched',
    detail: { scope, freeze: changed.freeze, base: changed.base },
    staffId: s.staffId,
  });
  return changed;
}
