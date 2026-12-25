// VAT number checks (docs/design/part-15.md D13 and 4.5, Q15.33): whether a VAT number is valid,
// from the tenant's own stored evidence (`tenant.tax_vat_checks`) or from VIES. A `valid` or
// `invalid` answer is shown only once it is stored; "VIES unavailable" is never stored. Each call
// is counted before it is made, by the event `finance.vat.asked` of its own short transaction, so
// calls that run at the same time cannot pass the day's cap together; the call itself runs outside
// any transaction and holds no lock.
//
// A VAT number can hold a personal number (a Swedish sole trader's): audit details and events
// carry the check's id, its country and status and the entity's id, never the number, name or
// address, and nothing here writes a log line. Server only; the procedures call these (T15KS06).
import {
  commitChange,
  OUTBOX_SOURCE,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { normalizeVatNumber } from '@erp/tax';
import { type ViesAdapter, type ViesAnswer, viesAdapter } from '../adapters/vies.ts';
import type { MoneyCallContext } from '../money/entities.ts';
import { requirePack } from '../packs/index.ts';

/** The limits key of the VIES calls a tenant may make in one UTC day (plan limits with overrides). */
export const VAT_CHECKS_LIMIT_KEY = 'finance.vatChecksPerDay';
/** The calls per UTC day when the limits map holds no usable `finance.vatChecksPerDay`. */
export const VAT_CHECKS_LIMIT_DEFAULT = 200;
/** The stored checks `vatHistory` answers at most. */
export const VAT_HISTORY_MAX = 50;

const ASKED = 'finance.vat.asked';
const CHECKED = 'finance.vat.checked';
const DAY_MS = 86_400_000;
const MAX_AGE_DAYS = 3650;
/** An `invalid` answer is asked again after a day: the number may have been registered since. */
const INVALID_MAX_DAYS = 1;
const MAX_NAME = 500;
const MAX_ADDRESS = 1000;
const MAX_REQUEST_IDENTIFIER = 200;

export interface VatCheck {
  status: 'valid' | 'invalid' | 'unavailable';
  /** The ISO code (`GR` for Greece) or `XI`. */
  country: string;
  /** Without its prefix. */
  number: string;
  name: string;
  address: string;
  requestIdentifier: string;
  /** UTC, ISO 8601. */
  checkedAt: string;
  /** Null when VAT checks are switched off (`VIES_SOURCE=off`) and nobody was asked. */
  source: 'vies' | 'fixture' | null;
}

/** The entity that asks; VIES ties its request identifier to that entity's own VAT number. */
export interface VatRequester {
  legalEntityId: string;
}

export interface VatDeps {
  /** Null as `VIES_SOURCE=off`; the environment's adapter when absent. */
  adapter?: ViesAdapter | null;
  now?: () => Date;
}

interface VatParty {
  country: string;
  number: string;
  /** With the prefix, as VIES writes it. */
  full: string;
}

// ---------- input ----------

function partyOf(vatNumber: string): VatParty {
  const answer = normalizeVatNumber(vatNumber);
  if (!answer.ok) throw new ValidationError([{ path: 'vatNumber', code: answer.code }]);
  return answer;
}

function ageOf(maxAgeDays: number): number {
  if (!Number.isInteger(maxAgeDays) || maxAgeDays < 0 || maxAgeDays > MAX_AGE_DAYS) {
    throw new ValidationError([{ path: 'maxAgeDays', code: 'invalid_value' }]);
  }
  return maxAgeDays;
}

interface Asker {
  entityId: string | null;
  /** Null when nobody is named or the entity has no number that fits its country. */
  vat: VatParty | null;
}

/** Who asks. An entity that may not invoice is refused; one without a VAT number asks without it. */
async function askerOf(db: TenantDb, requester?: VatRequester): Promise<Asker> {
  if (!requester) return { entityId: null, vat: null };
  const { entity } = await requirePack({ db }, requester.legalEntityId, 'invoicing');
  if (entity.archivedAt !== null) {
    throw new ValidationError([{ path: 'legalEntityId', code: 'archived' }]);
  }
  const own = normalizeVatNumber(entity.vatNumber, entity.country ?? undefined);
  return { entityId: entity.id, vat: own.ok ? own : null };
}

/** The environment is read here, on the call: a bad `VIES_SOURCE` fails this call, never a start. */
const adapterOf = (deps: VatDeps): ViesAdapter | null =>
  deps.adapter !== undefined
    ? deps.adapter
    : viesAdapter(process.env, deps.now ? { now: deps.now } : {});

// ---------- stored checks ----------

/** A stored check as a row type: an alias, for an interface has no index signature. */
type CheckRow = Pick<VatCheck, keyof VatCheck>;
const CHECK_COLUMNS = `status, country, number, name, address,
  request_identifier as "requestIdentifier",
  to_char(checked_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "checkedAt", source`;

/**
 * The newest stored check of `party` from the source the adapter has now (a fixture's answer never
 * stands in for VIES; switched off, VIES's own stored answers count). With a requester a `valid`
 * answer counts only when that same requester asked for it, for its request identifier is the
 * proof of who asked; an `invalid` one counts whoever asked, for a number is invalid for all.
 */
async function newestCheck(
  db: TenantDb,
  party: VatParty,
  adapter: ViesAdapter | null,
  asker: Asker,
): Promise<VatCheck | null> {
  const [row] = await db.read((tx) =>
    tx.query<CheckRow>(
      `select ${CHECK_COLUMNS} from tenant.tax_vat_checks
        where tenant_id = $1::uuid and country = $2 and number = $3 and source = $4
          and ($5::text is null or requester = $5 or status = 'invalid')
        order by checked_at desc, id desc limit 1`,
      [
        tx.tenantId,
        party.country,
        party.number,
        adapter?.source ?? 'vies',
        asker.vat?.full ?? null,
      ],
    ),
  );
  return row ?? null;
}

/** 0 days is never young enough, also when another server's clock runs ahead of this one. */
const youngerThan = (check: VatCheck, days: number, now: Date): boolean =>
  days > 0 && now.getTime() - Date.parse(check.checkedAt) < days * DAY_MS;

// ---------- the day's cap ----------

function dayCap(limits: Readonly<Record<string, number>>): number {
  const value = limits[VAT_CHECKS_LIMIT_KEY];
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : VAT_CHECKS_LIMIT_DEFAULT;
}

const DAY_START = `date_trunc('day', now(), 'UTC')`;
/**
 * The calls asked for since this UTC day began. Read under the tenant's lock, so it must not walk
 * the 14 days the outbox keeps: the bound on `id`, the key of both outbox tables and what
 * `outbox_v2` is split by, leaves one day of the tenant's events. It is the expression of
 * `tenant_fn.uuid7_floor` (migration 1120), which only `erp_admin` may call, an hour before the
 * day's start because an id is made by the API's clock and `created_at` by the database's. The
 * bound is compared only, never stored.
 */
const ASKED_TODAY = `select count(*)::int as n from ${OUTBOX_SOURCE} o
  where o.tenant_id = $1::uuid and o.topic = $2 and o.created_at >= ${DAY_START}
    and o.id >= (lpad(to_hex(least(greatest(
          floor(extract(epoch from ${DAY_START} - interval '1 hour') * 1000), 0), 281474976710655)
        ::int8), 12, '0') || '00000000000000000000')::uuid`;

/**
 * Refuses with `too_many` at the cap. The lock is held until the change's end, a short one.
 * Exported for the test that reads the plan of its count; no other module calls it.
 */
export async function holdToCap(tx: TenantWriteTx, cap: number): Promise<void> {
  await tx.query(`select pg_advisory_xact_lock(hashtextextended($1 || ':' || $2, 0))`, [
    ASKED,
    tx.tenantId,
  ]);
  const [row] = await tx.query<{ n: number }>(ASKED_TODAY, [tx.tenantId, ASKED]);
  if (Number(row?.n ?? 0) >= cap) {
    throw new ValidationError([{ path: 'vatNumber', code: 'too_many' }]);
  }
}

// ---------- the answer ----------

/** Text from outside as a `text` column holds it: no NUL, no half surrogate pair, at most `max`. */
const storable = (value: string | undefined, max: number): string =>
  [...(value ?? '').replaceAll('\u0000', '').replace(/\p{Cs}/gu, '')].slice(0, max).join('');

function checkOf(party: VatParty, answer: ViesAnswer, source: ViesAdapter['source']): VatCheck {
  const known = answer.status !== 'unavailable';
  return {
    status: answer.status,
    country: party.country,
    number: party.number,
    name: known ? storable(answer.name, MAX_NAME) : '',
    address: known ? storable(answer.address, MAX_ADDRESS) : '',
    requestIdentifier: known ? storable(answer.requestIdentifier, MAX_REQUEST_IDENTIFIER) : '',
    checkedAt: answer.checkedAt,
    source,
  };
}

/**
 * Whether a VAT number is valid. Answered from the newest stored check younger than `maxAgeDays`
 * (0 to 3650, default 1; an `invalid` one at most a day), else asked of VIES, at most
 * `finance.vatChecksPerDay` times in a UTC day (`ValidationError` `vatNumber` `too_many`), and
 * stored before it is answered. With a `requester` a `valid` check counts only when the same VAT
 * number asked for it, an `invalid` one whoever asked. `unavailable` is answered and not stored, its call stays counted. A failure to store
 * rejects: an answer that is no evidence is never shown as one.
 */
export async function checkVatNumber(
  ctx: MoneyCallContext,
  input: { vatNumber: string; requester?: VatRequester; maxAgeDays?: number },
  deps: VatDeps = {},
): Promise<VatCheck> {
  const party = partyOf(input.vatNumber);
  const maxAgeDays = ageOf(input.maxAgeDays ?? 1);
  const asker = await askerOf(ctx.db, input.requester);
  const adapter = adapterOf(deps);
  const now = deps.now ?? (() => new Date());

  if (maxAgeDays > 0) {
    const stored = await newestCheck(ctx.db, party, adapter, asker);
    const days = stored?.status === 'invalid' ? Math.min(maxAgeDays, INVALID_MAX_DAYS) : maxAgeDays;
    if (stored && youngerThan(stored, days, now())) return stored;
  }
  if (!adapter) {
    const nobody: ViesAnswer = { status: 'unavailable', checkedAt: now().toISOString() };
    return { ...checkOf(party, nobody, 'vies'), source: null };
  }

  const id = newId();
  const object = { kind: 'vat_check', id };
  const detail = { id, country: party.country, legalEntityId: asker.entityId };
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: ASKED,
    object,
    authorize: async () => {},
    validate: (tx) => holdToCap(tx, dayCap(ctx.limits)),
    apply: async () => {},
    audit: () => detail,
    events: () => [{ topic: ASKED, payload: detail }],
  });

  // The number goes with its prefix: the adapter takes one prefix off, and a French number may
  // itself begin with `FR`.
  const answer = await adapter.check({
    country: party.country,
    number: party.full,
    ...(asker.vat ? { requester: { country: asker.vat.country, number: asker.vat.full } } : {}),
  });
  const check = checkOf(party, answer, adapter.source);
  if (check.status === 'unavailable') return check;

  const outcome = { ...detail, status: check.status };
  await commitChange(ctx.db, {
    actor: ctx.actor,
    action: CHECKED,
    object,
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.tax_vat_checks
           (tenant_id, id, country, number, status, name, address, request_identifier, requester,
            source, checked_at, checked_by)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11::timestamptz, $12::uuid)`,
        [
          tx.tenantId,
          id,
          check.country,
          check.number,
          check.status,
          check.name,
          check.address,
          check.requestIdentifier,
          asker.vat?.full ?? '',
          check.source,
          check.checkedAt,
          ctx.actor.userId,
        ],
      );
    },
    audit: () => outcome,
    events: () => [{ topic: CHECKED, payload: outcome }],
  });
  return check;
}

/**
 * The newest stored check of the number, valid or invalid, when it is younger than `maxAgeDays`,
 * else null; source and requester as `checkVatNumber`. Never calls VIES, counts or writes: for a
 * caller that got `unavailable` or `too_many` and accepts older evidence (D13). A newer `invalid`
 * answer hides an older `valid` one, so nobody passes over it.
 */
export async function storedVatCheck(
  db: TenantDb,
  input: { vatNumber: string; requester?: VatRequester; maxAgeDays: number },
  deps: VatDeps = {},
): Promise<VatCheck | null> {
  const party = partyOf(input.vatNumber);
  const maxAgeDays = ageOf(input.maxAgeDays);
  const asker = await askerOf(db, input.requester);
  const stored = await newestCheck(db, party, adapterOf(deps), asker);
  const now = deps.now?.() ?? new Date();
  return stored && youngerThan(stored, maxAgeDays, now) ? stored : null;
}

/** The newest 50 stored checks of the number, from every source and requester, newest first. */
export async function vatHistory(db: TenantDb, vatNumber: string): Promise<VatCheck[]> {
  const party = partyOf(vatNumber);
  const rows = await db.read((tx) =>
    tx.query<CheckRow>(
      `select ${CHECK_COLUMNS} from tenant.tax_vat_checks
        where tenant_id = $1::uuid and country = $2 and number = $3
        order by checked_at desc, id desc limit ${VAT_HISTORY_MAX}`,
      [tx.tenantId, party.country, party.number],
    ),
  );
  return [...rows];
}
