// The one module that changes a website's state (track TWS1, docs/design/part-45.md 4;
// autobuild/SPEC.md Q45.103, Q45.104). A version is saved only when `checkSite` of @erp/site takes
// it, and never changes. It goes online by a person's yes to exactly its content, and only after the
// look at suspicious websites (`setRiskCheck`): the look is taken when a version is saved, once more
// at the yes, and before each private link (`preview.ts`), outside any transaction, because the check
// may take its time. Without a look nothing is saved, agreed to or shown.
//
// What a member decides is a member's: in a support session a row names nobody as its author
// (`authorOf`), and the audit row of the change names the staff member.
//
// Every change locks the site's row first, so decisions, flags and pointers of one site stand in one
// order (the triggers of 4502 to 4509 take the same lock and have the last word). Refusals are
// `SiteStoreError`; a site or version the tenant or the site does not have is `NotFoundError`, and a
// value of a wrong form is `ValidationError`. Audit rows and events hold ids and codes only.
//
// A yes and a withdrawal each write a row that stays. So one that changes nothing writes nothing (no
// row, no audit row, no event), and a site takes at most `DECISIONS_PER_HOUR` of each in an hour. A
// pause of a paused site and a resume of a live one write nothing either.
import { createHash } from 'node:crypto';
import { siteLimitsOf } from '@erp/config';
import {
  type Actor,
  commitChange,
  ForbiddenError,
  type Json,
  type SqlRunner,
  type TenantDb,
  type TenantWriteTx,
  ValidationError,
  writeEvent,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { canonicalSite, checkSite, isCleanText, type SiteDoc, type SiteProblem } from '@erp/site';
import { createMemoryRateLimiter } from '../middleware/route-limiter.ts';
import { claimSiteSubdomain, holdSiteSubdomain, releaseSiteSubdomain } from './domains.ts';
import { entitlementsOf } from './entitlements.ts';
import { YES_HOLDS } from './holds.ts';
import { siteImageIds } from './images.ts';

/**
 * `site_limit`: the tenant has as many sites as it may. `site_not_a_person`: staff, a job or a key
 * would put something online. `site_stopped`: staff stopped the site. `site_changed`: somebody else
 * was faster. `site_other_content`: the yes names another content than the version has.
 * `site_waits_for_staff`: the version is flagged and not cleared. `site_check_missing`: nothing looks
 * at suspicious websites, or it failed. `site_version_live`: the live version cannot be withdrawn.
 * `site_no_version`: there is no version to show. `site_no_previous`: there is none to go back to.
 */
export type SiteStoreErrorCode =
  | 'site_limit'
  | 'site_not_a_person'
  | 'site_stopped'
  | 'site_changed'
  | 'site_other_content'
  | 'site_waits_for_staff'
  | 'site_check_missing'
  | 'site_version_live'
  | 'site_no_version'
  | 'site_no_previous';

export class SiteStoreError extends Error {
  readonly code: SiteStoreErrorCode;
  constructor(code: SiteStoreErrorCode) {
    super(`sites: ${code}`);
    this.name = 'SiteStoreError';
    this.code = code;
  }
}

export type SiteStatus = 'new' | 'live' | 'paused' | 'stopped';

/** A site's row after a change. */
export interface SiteState {
  siteId: string;
  status: SiteStatus;
  /** Counts the changes of the row; what the next yes or "back" has to name. */
  rev: number;
  liveApprovalId: string | null;
  previousApprovalId: string | null;
}

export type SiteVersionOrigin = 'automation' | 'person' | 'test';
export type SiteYesPurpose = 'go_live' | 'test';

const STATE_CHANGED = 'site.state.changed';
const NAME_MAX = 120;
const FEEDBACK_MAX = 4000;
const CODE = /^[a-z][a-z0-9_]{0,63}$/;
/** The most codes one flag keeps (`site_flags_codes_size` takes 4,000 bytes). */
const CODES_MAX = 50;
/** How many yeses, and apart from them how many withdrawals, one site takes in an hour. */
export const DECISIONS_PER_HOUR = 30;
/**
 * How often a minute a document of one site is checked: the largest that are allowed take `checkSite`
 * some 160 ms, and one it refuses leaves no row to count. Each process counts for itself.
 */
export const SAVE_LIMIT = { windowSeconds: 60, max: 30 } as const;
const saves = createMemoryRateLimiter({ ...SAVE_LIMIT, now: () => Date.now() });
/** How many versions a page of `listVersions` holds. */
export const VERSIONS_PAGE = 20;

/** A condition on `tenant.site_versions v`: flagged, and not cleared by staff since the last flag. */
export const WAITS_FOR_STAFF = `exists (
  select from tenant.site_flags f
   where f.tenant_id = v.tenant_id and f.version_id = v.id
     and not exists (
       select from tenant.site_approvals c
        where c.tenant_id = v.tenant_id and c.version_id = v.id
          and c.decision = 'staff_cleared' and c.at > f.at))`;

// ---------- the look at suspicious websites ----------

/** Codes of what is suspicious in a document; none: it may go online. */
export type RiskCheck = (
  doc: SiteDoc,
  site: { tenantId: string; siteId: string },
) => Promise<readonly string[]> | readonly string[];

let riskCheck: RiskCheck | null = null;

/** Sets who looks at the versions; called in register.ts only. Null: nobody, and nothing is saved. */
export function setRiskCheck(check: RiskCheck | null): void {
  riskCheck = check;
}

/** Whether somebody looks at the versions. */
export const riskCheckSet = (): boolean => riskCheck !== null;

/** The codes, each once and at most 50; a `TypeError` for what is no list of codes. */
function codesOf(found: readonly string[]): string[] {
  if (!Array.isArray(found) || found.some((code) => typeof code !== 'string' || !CODE.test(code))) {
    throw new TypeError('sites: a flag is a list of codes');
  }
  return [...new Set(found)].slice(0, CODES_MAX);
}

/** Asks the check. Without one, or when it throws or answers no list of codes, nobody has looked. */
async function look(doc: SiteDoc, site: { tenantId: string; siteId: string }): Promise<string[]> {
  if (riskCheck === null) throw new SiteStoreError('site_check_missing');
  try {
    return codesOf(await riskCheck(doc, site));
  } catch (error) {
    if (error instanceof ValidationError) throw error; // Of the check itself: looked at too often.
    // The error's own text may quote the document.
    const name = error instanceof Error ? error.name : typeof error;
    console.error('sites.look_failed', { ...site, error: name });
    throw new SiteStoreError('site_check_missing');
  }
}

/** Writes the flag; its trigger locks the site's row. The version's site, or `NotFoundError`. */
async function insertFlag(
  tx: TenantWriteTx,
  versionId: string,
  codes: readonly string[],
  source: 'saved' | 'nightly',
): Promise<string> {
  const [row] = await tx.query<{ site_id: string }>(
    `insert into tenant.site_flags (tenant_id, id, site_id, version_id, codes, source)
     select v.tenant_id, $3::uuid, v.site_id, v.id,
            array(select jsonb_array_elements_text($4::jsonb)), $5
       from tenant.site_versions v where v.tenant_id = $1::uuid and v.id = $2::uuid
     returning site_id::text as site_id`,
    [tx.tenantId, versionId, newId(), JSON.stringify(codes), source],
  );
  if (!row) throw new NotFoundError();
  return row.site_id;
}

/**
 * Flags a version inside the caller's change, with the event `site.state.changed`; no codes, no
 * flag. Its site stays as it is: what is online stays online until somebody stops it.
 */
export async function flagVersion(
  tx: TenantWriteTx,
  versionId: string,
  codes: readonly string[],
  source: 'saved' | 'nightly' = 'nightly',
): Promise<void> {
  const known = codesOf(codes);
  if (known.length === 0) return;
  try {
    const siteId = await insertFlag(tx, versionId, known, source);
    await writeEvent(tx, { topic: STATE_CHANGED, payload: { siteId } });
  } catch (error) {
    // The version is being deleted at this moment.
    if (wordOf(error) === 'SITE_NO_YES') throw new NotFoundError();
    throw error;
  }
}

// ---------- reading and locking ----------

type SiteRow = {
  id: string;
  status: SiteStatus;
  rev: number;
  live: string | null;
  previous: string | null;
};

const SITE_COLUMNS = `id::text as id, status, rev, live_approval_id::text as live,
  previous_approval_id::text as previous`;

const stateOf = (row: SiteRow): SiteState => ({
  siteId: row.id,
  status: row.status,
  rev: Number(row.rev),
  liveApprovalId: row.live,
  previousApprovalId: row.previous,
});

/** The site's row; `lock` keeps every other change of the site out until the change ends. */
export async function siteRow(
  run: SqlRunner & { tenantId: string },
  siteId: string,
  lock = false,
): Promise<SiteRow> {
  // `no key`: the foreign keys of the site's other rows (pictures, outcomes) do not wait for it.
  const [row] = await run.query<SiteRow>(
    `select ${SITE_COLUMNS} from tenant.sites where tenant_id = $1::uuid and id = $2::uuid
     ${lock ? 'for no key update' : ''}`,
    [run.tenantId, siteId],
  );
  if (!row) throw new NotFoundError();
  return row;
}

type VersionRow = {
  id: string;
  sha256: string;
  /** Has a flag, cleared or not. */
  flagged: boolean;
  /** Has a flag that staff have not cleared. */
  waits: boolean;
};

/**
 * A version of this site. With `lock` it cannot be deleted before the change ends; one that is being
 * deleted counts as gone (as in the triggers: waiting for it here could end in a deadlock).
 */
export async function versionRow(
  run: SqlRunner & { tenantId: string },
  siteId: string,
  versionId: string,
  lock = false,
): Promise<VersionRow> {
  const [row] = await run.query<VersionRow>(
    `select v.id::text as id, v.sha256, ${WAITS_FOR_STAFF} as waits,
            exists (select from tenant.site_flags f
                     where f.tenant_id = v.tenant_id and f.version_id = v.id) as flagged
       from tenant.site_versions v
      where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.id = $3::uuid
      ${lock ? 'for key share of v skip locked' : ''}`,
    [run.tenantId, siteId, versionId],
  );
  if (!row) throw new NotFoundError();
  return row;
}

/**
 * What a pointer of the site names: the version, whether it waits for staff, and whether the yes
 * still holds (for the content the version has, and not withdrawn since). Read under the site's lock.
 */
async function yesOf(
  tx: TenantWriteTx,
  siteId: string,
  approvalId: string | null,
): Promise<{ versionId: string; holds: boolean; waits: boolean } | null> {
  if (approvalId === null) return null;
  const [row] = await tx.query<{ version_id: string; holds: boolean; waits: boolean }>(
    `select v.id::text as version_id, ${WAITS_FOR_STAFF} as waits, ${YES_HOLDS} as holds
       from tenant.site_approvals a
       join tenant.site_versions v
         on v.tenant_id = a.tenant_id and v.site_id = a.site_id and v.id = a.version_id
      where a.tenant_id = $1::uuid and a.site_id = $2::uuid and a.id = $3::uuid`,
    [tx.tenantId, siteId, approvalId],
  );
  return row ? { versionId: row.version_id, holds: row.holds, waits: row.waits } : null;
}

/**
 * The newest yes `a` to the version `v` for its content, whether or not it was withdrawn since. A
 * withdrawal ends every yes before it, so when this one does not hold (`YES_HOLDS`) none does; only
 * it is compared with the later rows, however often people agreed.
 */
const NEWEST_YES = (purpose: string): string => `(
  select y.* from tenant.site_approvals y
   where y.tenant_id = v.tenant_id and y.version_id = v.id
     and y.decision = 'yes' and y.sha256 = v.sha256 and ${purpose}
   order by y.at desc limit 1)`;

/** The newest yes to a version that still holds, for `purpose` or (null) for any. */
async function standingYes(
  tx: TenantWriteTx,
  siteId: string,
  versionId: string,
  purpose: SiteYesPurpose | null,
): Promise<string | null> {
  const [row] = await tx.query<{ id: string }>(
    `select a.id::text as id
       from tenant.site_versions v
      cross join lateral ${NEWEST_YES('($4::text is null or y.purpose = $4)')} a
      where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.id = $3::uuid and ${YES_HOLDS}`,
    [tx.tenantId, siteId, versionId, purpose],
  );
  return row?.id ?? null;
}

// ---------- what a person is shown ----------

export interface SiteSummary {
  id: string;
  name: string;
  status: SiteStatus;
  rev: number;
}

/** A version a pointer of the site names. */
export interface PointedVersion {
  versionId: string;
  number: number;
}

export interface SiteView extends SiteSummary {
  live: PointedVersion | null;
  previous: PointedVersion | null;
  /** The newest, the live or the previous version is flagged and not cleared. */
  waitsForStaff: boolean;
  stoppedCode: string | null;
}

/** The tenant's sites, the oldest first. */
export async function listSites(db: TenantDb): Promise<SiteSummary[]> {
  const rows = await db.read((tx) =>
    tx.query<{ id: string; name: string; status: SiteStatus; rev: number }>(
      `select id::text as id, name, status, rev from tenant.sites
        where tenant_id = $1::uuid order by created_at, id`,
      [tx.tenantId],
    ),
  );
  return rows.map((row) => ({ ...row, rev: Number(row.rev) }));
}

/** One site as a person is shown it. */
export async function readSite(db: TenantDb, siteId: string): Promise<SiteView> {
  const [row] = await db.read((tx) =>
    tx.query<{
      id: string;
      name: string;
      status: SiteStatus;
      rev: number;
      stopped_code: string | null;
      live_id: string | null;
      live_number: number | null;
      previous_id: string | null;
      previous_number: number | null;
      waits: boolean;
    }>(
      `select s.id::text as id, s.name, s.status, s.rev, s.stopped_code,
              l.id::text as live_id, l.number as live_number,
              p.id::text as previous_id, p.number as previous_number,
              exists (
                select from tenant.site_versions v
                 where v.tenant_id = s.tenant_id and v.site_id = s.id
                   and (v.id = l.id or v.id = p.id or v.number = (
                     select max(n.number) from tenant.site_versions n
                      where n.tenant_id = s.tenant_id and n.site_id = s.id))
                   and ${WAITS_FOR_STAFF}) as waits
         from tenant.sites s
         left join tenant.site_approvals la
           on la.tenant_id = s.tenant_id and la.site_id = s.id and la.id = s.live_approval_id
         left join tenant.site_versions l
           on l.tenant_id = s.tenant_id and l.site_id = s.id and l.id = la.version_id
         left join tenant.site_approvals pa
           on pa.tenant_id = s.tenant_id and pa.site_id = s.id and pa.id = s.previous_approval_id
         left join tenant.site_versions p
           on p.tenant_id = s.tenant_id and p.site_id = s.id and p.id = pa.version_id
        where s.tenant_id = $1::uuid and s.id = $2::uuid`,
      [tx.tenantId, siteId],
    ),
  );
  if (!row) throw new NotFoundError();
  const pointed = (versionId: string | null, number: number | null): PointedVersion | null =>
    versionId === null ? null : { versionId, number: Number(number) };
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    rev: Number(row.rev),
    live: pointed(row.live_id, row.live_number),
    previous: pointed(row.previous_id, row.previous_number),
    waitsForStaff: row.waits,
    stoppedCode: row.stopped_code,
  };
}

/** A version without its document. */
export interface SiteVersionView {
  id: string;
  number: number;
  origin: SiteVersionOrigin;
  sha256: string;
  createdAt: Date;
  /** The yeses that still hold, the newest of each purpose. */
  approvals: { purpose: SiteYesPurpose; at: Date; userId: string }[];
  /** Waits for staff. */
  flagged: boolean;
}

/** The site's versions, the newest first, a page at a time; `before`: only those of a lower number. */
export async function listVersions(
  db: TenantDb,
  siteId: string,
  before: number | null = null,
): Promise<{ versions: SiteVersionView[]; next: number | null }> {
  type Yes = { purpose: SiteYesPurpose; at: string; userId: string };
  const rows = await db.read(async (tx) => {
    await siteRow(tx, siteId);
    return tx.query<{
      id: string;
      number: number;
      origin: SiteVersionOrigin;
      sha256: string;
      created_at: Date;
      flagged: boolean;
      approvals: Yes[];
    }>(
      `select v.id::text as id, v.number, v.origin, v.sha256, v.created_at,
              ${WAITS_FOR_STAFF} as flagged,
              coalesce((
                select jsonb_agg(jsonb_build_object(
                         'purpose', a.purpose, 'at', a.at, 'userId', a.user_id) order by a.purpose)
                  from (values ('go_live'), ('test')) p (purpose)
                 cross join lateral ${NEWEST_YES('y.purpose = p.purpose')} a
                 where ${YES_HOLDS}), '[]'::jsonb) as approvals
         from tenant.site_versions v
        where v.tenant_id = $1::uuid and v.site_id = $2::uuid
          and ($3::int is null or v.number < $3)
        order by v.number desc limit $4`,
      [tx.tenantId, siteId, before, VERSIONS_PAGE + 1],
    );
  });
  const versions = rows.slice(0, VERSIONS_PAGE).map((row) => ({
    id: row.id,
    number: Number(row.number),
    origin: row.origin,
    sha256: row.sha256,
    createdAt: new Date(row.created_at),
    approvals: row.approvals.map((yes) => ({ ...yes, at: new Date(yes.at) })),
    flagged: row.flagged,
  }));
  return { versions, next: rows.length > VERSIONS_PAGE ? (versions.at(-1)?.number ?? null) : null };
}

// ---------- changing ----------

/** Whom a row names as its author: the member, and nobody for staff in a member's session. */
const authorOf = ({ userId, staffId }: Actor): string | null => (staffId === null ? userId : null);

const WORDS: Readonly<Record<string, SiteStoreErrorCode>> = {
  SITE_NO_YES: 'site_changed',
  SITE_ROW_FIXED: 'site_changed',
  SITE_STOPPED: 'site_stopped',
  SITE_STAFF_ONLY: 'site_stopped',
  SITE_PERSON_ONLY: 'site_not_a_person',
  SITE_FLAGGED: 'site_waits_for_staff',
  SITE_VERSION_LIVE: 'site_version_live',
};

/** The word of a refusal of the triggers; undefined for every other error, a missing right too. */
function wordOf(error: unknown): string | undefined {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return code === '42501' && typeof message === 'string' && Object.hasOwn(WORDS, message)
    ? message
    : undefined;
}

interface SiteChange<T> {
  action: string;
  authorize?: () => void;
  apply(tx: TenantWriteTx): Promise<T>;
  audit?(result: T): Json;
  /** Default: `site.state.changed`. */
  events?(result: T): { topic: string; payload: Json }[];
}

/** One change of a site; a refusal of the triggers comes out as the code it stands for. */
export async function changeSite<T>(
  db: TenantDb,
  actor: Actor,
  siteId: string,
  change: SiteChange<T>,
): Promise<T> {
  try {
    return await commitChange(db, {
      actor,
      action: change.action,
      object: { kind: 'site', id: siteId },
      authorize: async () => change.authorize?.(),
      validate: async () => {},
      apply: change.apply,
      audit: (result) => change.audit?.(result) ?? {},
      events: (result) =>
        change.events?.(result) ?? [{ topic: STATE_CHANGED, payload: { siteId } }],
    });
  } catch (error) {
    const word = wordOf(error);
    if (word === undefined) throw error;
    throw new SiteStoreError(WORDS[word] as SiteStoreErrorCode);
  }
}

/**
 * What is asked for is there already. Thrown inside a change, whose audit row would stand else: the
 * change is rolled back, and the caller answers the site as it is.
 */
class NothingToDo extends Error {
  readonly site: SiteRow;
  /** The yes that stands; null when no yes was asked for. */
  readonly approvalId: string | null;
  constructor(site: SiteRow, approvalId: string | null) {
    super('sites: nothing to do');
    this.name = 'NothingToDo';
    this.site = site;
    this.approvalId = approvalId;
  }
}

/** The site after `change`, or as it is when there was nothing to do. */
async function afterChange(change: Promise<SiteRow>): Promise<SiteState> {
  try {
    return stateOf(await change);
  } catch (error) {
    if (!(error instanceof NothingToDo)) throw error;
    return stateOf(error.site);
  }
}

/**
 * Whether the hour has a place for one more yes or withdrawal of the site, right before its row is
 * written. The rows alone are counted, and under the site's lock: every one written before is seen,
 * whichever process wrote it, and a change that is rolled back takes no place.
 */
async function assertPlace(
  tx: TenantWriteTx,
  siteId: string,
  decision: 'yes' | 'withdrawn',
): Promise<void> {
  const [row] = await tx.query<{ n: number }>(
    `select count(*)::int as n from tenant.site_approvals
      where tenant_id = $1::uuid and site_id = $2::uuid and decision = $3
        and at > now() - interval '1 hour'`,
    [tx.tenantId, siteId, decision],
  );
  if (Number(row?.n ?? 0) >= DECISIONS_PER_HOUR) {
    throw new ValidationError([{ path: 'siteId', code: 'rate_limited' }]);
  }
}

/** Writes the site's status and pointers, as one step of `rev`. */
async function writeSite(
  tx: TenantWriteTx,
  actor: Actor,
  site: SiteRow,
  next: { status: SiteStatus; live: string | null; previous: string | null; code?: string },
): Promise<SiteRow> {
  const [row] = await tx.query<SiteRow>(
    `update tenant.sites
        set status = $3, live_approval_id = $4::uuid, previous_approval_id = $5::uuid,
            stopped_code = $6, rev = rev + 1, updated_at = now(), updated_by = $7::uuid
      where tenant_id = $1::uuid and id = $2::uuid
      returning ${SITE_COLUMNS}`,
    [
      tx.tenantId,
      site.id,
      next.status,
      next.live,
      next.previous,
      next.code ?? null,
      authorOf(actor),
    ],
  );
  if (!row) throw new NotFoundError();
  return row;
}

/** A text a person wrote, trimmed: something to read, not too long, no broken characters. */
function textOf(value: string, path: string, max: number): string {
  const text = value.trim();
  const code =
    text === ''
      ? 'required'
      : text.length > max
        ? 'too_long'
        : isCleanText(text)
          ? null
          : 'invalid_format';
  if (code !== null) throw new ValidationError([{ path, code }]);
  return text;
}

const refuseStopped = (site: SiteRow): void => {
  if (site.status === 'stopped') throw new SiteStoreError('site_stopped');
};

// ---------- a site ----------

const countSites = async (run: SqlRunner & { tenantId: string }): Promise<number> => {
  const [row] = await run.query<{ n: number }>(
    'select count(*)::int as n from tenant.sites where tenant_id = $1::uuid',
    [run.tenantId],
  );
  return Number(row?.n ?? 0);
};

/** One new site of a tenant at a time, until the transaction ends. */
const lockSites = (run: SqlRunner & { tenantId: string }) =>
  run.query(`select pg_advisory_xact_lock(hashtextextended('tenant.sites:' || $1, 0))`, [
    run.tenantId,
  ]);

/** Takes the address of a site back that was not made; else `sites.clean` does it later. */
async function giveAddressBack(db: TenantDb, siteId: string): Promise<void> {
  try {
    const made = await db.read(async (tx) => {
      // Behind a change that is still being committed after its connection was lost.
      await lockSites(tx);
      const rows = await tx.query(
        'select 1 from tenant.sites where tenant_id = $1::uuid and id = $2::uuid',
        [tx.tenantId, siteId],
      );
      return rows.length > 0;
    });
    if (!made) await releaseSiteSubdomain(db.tenantId, siteId);
  } catch {
    // The caller gets the failure this follows.
  }
}

/**
 * Makes a site with its free address, which is made of `wanted`. `limits` are the tenant's
 * (`ctx.limits`). The address is a platform row and the site a tenant row, so they cannot be made in
 * one transaction: the address comes first and is given back when the site is not made.
 * `SiteDomainMissingError` goes through as it is.
 */
export async function createSite(
  db: TenantDb,
  actor: Actor,
  input: { name: string; wanted: string },
  limits: Readonly<Record<string, number>>,
): Promise<SiteState & { address: string }> {
  const name = textOf(input.name, 'name', NAME_MAX);
  const { max } = siteLimitsOf(limits);
  const refuseMore = async (run: SqlRunner & { tenantId: string }): Promise<void> => {
    if ((await countSites(run)) >= max) throw new SiteStoreError('site_limit');
  };
  // Asked before a name is taken for nothing; what counts is the count under the lock.
  await db.read(refuseMore);
  const siteId = newId();
  try {
    const address = await claimSiteSubdomain(db.tenantId, siteId, input.wanted);
    const row = await changeSite(db, actor, siteId, {
      action: 'site.create',
      apply: async (tx) => {
        await lockSites(tx);
        await refuseMore(tx);
        const [made] = await tx.query<SiteRow>(
          `insert into tenant.sites (tenant_id, id, name, created_by, updated_by)
           values ($1::uuid, $2::uuid, $3, $4::uuid, $4::uuid) returning ${SITE_COLUMNS}`,
          [tx.tenantId, siteId, name, authorOf(actor)],
        );
        if (!made) throw new Error('sites: no row was made');
        return made;
      },
    });
    // Only now: the address of a site that was not made was never shown and is to be free again.
    await holdSiteSubdomain(db.tenantId, address);
    return { ...stateOf(row), address };
  } catch (error) {
    await giveAddressBack(db, siteId);
    throw error;
  }
}

/** Gives a site another name; its address stays. */
export async function renameSite(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; name: string },
): Promise<SiteState> {
  const { siteId } = input;
  const name = textOf(input.name, 'name', NAME_MAX);
  const row = await changeSite(db, actor, siteId, {
    action: 'site.rename',
    apply: async (tx) => {
      const [renamed] = await tx.query<SiteRow>(
        `update tenant.sites
            set name = $3, rev = rev + 1, updated_at = now(), updated_by = $4::uuid
          where tenant_id = $1::uuid and id = $2::uuid returning ${SITE_COLUMNS}`,
        [tx.tenantId, siteId, name, authorOf(actor)],
      );
      if (!renamed) throw new NotFoundError();
      return renamed;
    },
    events: () => [{ topic: 'site.renamed', payload: { siteId } }],
  });
  return stateOf(row);
}

// ---------- a version ----------

const hashOf = (doc: SiteDoc): string =>
  createHash('sha256').update(canonicalSite(doc), 'utf8').digest('hex');

/**
 * Saves a document as the site's next version. `features` are the tenant's (`ctx.features`). What
 * `checkSite` refuses is a `ValidationError` whose issues are its problems as they are. `flagged`:
 * the look found something, so the version waits for staff. Without a look, or when it fails, nothing
 * is saved (`site_check_missing`): every version there is was looked at. Above `SAVE_LIMIT` the answer
 * is `rate_limited`, and the document is not looked at.
 */
export async function saveVersion(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; doc: unknown; origin: SiteVersionOrigin; basedOn: string | null },
  features: Iterable<string>,
): Promise<{
  versionId: string;
  number: number;
  sha256: string;
  notes: SiteProblem[];
  flagged: boolean;
}> {
  const { siteId, origin, basedOn } = input;
  // Pictures are only ever added, so what is known here still is when the version is written.
  const imageIds = await db.read(async (tx) => {
    await siteRow(tx, siteId);
    return siteImageIds(tx, siteId);
  });
  // After the site was found: an id that is none takes no place.
  if (!saves.hit(`${db.tenantId}:${siteId}`.toLowerCase()).allowed) {
    throw new ValidationError([{ path: '', code: 'rate_limited' }]);
  }
  const held = [...features];
  const checked = checkSite(input.doc, {
    features: held,
    entitlements: entitlementsOf(held),
    imageIds,
  });
  if (!checked.ok) throw new ValidationError(checked.problems);
  const { doc, notes } = checked;
  const sha256 = hashOf(doc);
  const codes = await look(doc, { tenantId: db.tenantId, siteId });

  const versionId = newId();
  const number = await changeSite(db, actor, siteId, {
    action: 'site.version.save',
    apply: async (tx) => {
      await siteRow(tx, siteId, true);
      const [saved] = await tx.query<{ number: number; doc: SiteDoc }>(
        `insert into tenant.site_versions
           (tenant_id, id, site_id, number, origin, doc, sha256, based_on, created_by)
         select $1::uuid, $2::uuid, $3::uuid,
                coalesce((select max(n.number) from tenant.site_versions n
                           where n.tenant_id = $1::uuid and n.site_id = $3::uuid), 0) + 1,
                $4, $5::jsonb, $6,
                -- Null for one that is gone, or was never this site's.
                (select b.id from tenant.site_versions b
                  where b.tenant_id = $1::uuid and b.site_id = $3::uuid and b.id = $7::uuid),
                $8::uuid
         returning number, doc`,
        [
          tx.tenantId,
          versionId,
          siteId,
          origin,
          JSON.stringify(doc),
          sha256,
          basedOn,
          authorOf(actor),
        ],
      );
      // The yes is given to the hash and visitors get what the database gives back: the same.
      if (!saved || hashOf(saved.doc) !== sha256) {
        throw new ValidationError([{ path: '', code: 'not_json' }]);
      }
      await flagVersion(tx, versionId, codes, 'saved');
      return Number(saved.number);
    },
    audit: () => ({ versionId, origin, codes }),
    events: () => [{ topic: 'site.version.saved', payload: { siteId, versionId } }],
  });
  return { versionId, number, sha256, notes, flagged: codes.length > 0 };
}

// ---------- the yes ----------

export interface SiteYes {
  siteId: string;
  versionId: string;
  /** The hash of what the person was shown. */
  sha256: string;
  purpose: SiteYesPurpose;
  expectedRev: number;
}

/** The refusals of a yes, in their order; `lock` in the change itself. */
async function judgeYes(
  run: SqlRunner & { tenantId: string },
  input: SiteYes,
  lock: boolean,
): Promise<{ site: SiteRow; version: VersionRow }> {
  const site = await siteRow(run, input.siteId, lock);
  refuseStopped(site);
  if (Number(site.rev) !== input.expectedRev) throw new SiteStoreError('site_changed');
  const version = await versionRow(run, input.siteId, input.versionId, lock);
  if (version.sha256 !== input.sha256) throw new SiteStoreError('site_other_content');
  if (version.waits) throw new SiteStoreError('site_waits_for_staff');
  if (riskCheck === null) throw new SiteStoreError('site_check_missing');
  return { site, version };
}

/**
 * The look at a saved version before a yes and before a private link, because the version may be older
 * than the check. What it finds is stored in a change of its own and the caller's wish is refused.
 * `judge` names the refusals that come first, one that waits for staff among them. A version staff have
 * cleared is not asked about again.
 */
export async function lookAgain(
  db: TenantDb,
  actor: Actor,
  { siteId, versionId }: { siteId: string; versionId: string },
  judge: (run: SqlRunner & { tenantId: string }) => Promise<VersionRow>,
): Promise<void> {
  const doc = await db.read(async (tx) => {
    const version = await judge(tx);
    if (riskCheck === null) throw new SiteStoreError('site_check_missing');
    // Flagged and passed by `judge`: cleared after its last flag.
    if (version.flagged) return null;
    const [row] = await tx.query<{ doc: SiteDoc }>(
      'select doc from tenant.site_versions where tenant_id = $1::uuid and id = $2::uuid',
      [tx.tenantId, versionId],
    );
    if (!row) throw new NotFoundError();
    return row.doc;
  });
  if (doc === null) return;
  const codes = await look(doc, { tenantId: db.tenantId, siteId });
  if (codes.length === 0) return;
  await changeSite(db, actor, siteId, {
    action: 'site.version.flag',
    apply: async (tx) => {
      await siteRow(tx, siteId, true);
      // Flagged meanwhile, and perhaps cleared already: staff need not clear the same twice.
      const { flagged } = await versionRow(tx, siteId, versionId, true);
      if (!flagged) await insertFlag(tx, versionId, codes, 'saved');
    },
    audit: () => ({ versionId, codes }),
  });
  throw new SiteStoreError('site_waits_for_staff');
}

/**
 * Refuses staff, a job, a role and a key. Whatever puts a site online, and what a person says of a
 * version, asks for the person here and not in its procedure alone, so that none of them gets past it;
 * what takes one off does not ask.
 */
function onlyAPerson(actor: Actor): void {
  if (actor.staffId !== null || actor.userId === null) {
    throw new SiteStoreError('site_not_a_person');
  }
}

/**
 * A person's yes to exactly the content `sha256` of a version. `go_live` puts it online in the same
 * change; `test` moves no pointer and only allows showing it in a test. Both take the look first.
 * What stands already is answered with its yes and nothing is written: the version that is live on a
 * live site, and a yes for a test.
 */
export async function approveVersion(
  db: TenantDb,
  actor: Actor,
  input: SiteYes,
): Promise<SiteState & { approvalId: string }> {
  onlyAPerson(actor);
  const { siteId, versionId, purpose } = input;
  await lookAgain(db, actor, input, async (run) => (await judgeYes(run, input, false)).version);
  const approvalId = newId();
  try {
    const row = await changeSite(db, actor, siteId, {
      action: 'site.approve',
      apply: async (tx) => {
        const { site, version } = await judgeYes(tx, input, true);
        const old = await yesOf(tx, siteId, site.live);
        const standing =
          purpose === 'test'
            ? await standingYes(tx, siteId, versionId, 'test')
            : site.status === 'live' && old?.versionId === version.id && old.holds
              ? site.live
              : null;
        if (standing !== null) throw new NothingToDo(site, standing);
        await assertPlace(tx, siteId, 'yes');
        await tx.query(
          `insert into tenant.site_approvals
             (tenant_id, id, site_id, version_id, sha256, decision, purpose, user_id)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'yes', $6, $7::uuid)`,
          [tx.tenantId, approvalId, siteId, versionId, input.sha256, purpose, actor.userId],
        );
        if (purpose === 'test') return site;
        const previous =
          old?.versionId === version.id
            ? // The same version once more: "back" still leads to the one before it.
              site.previous
            : old?.holds && !old.waits
              ? site.live
              : null;
        return writeSite(tx, actor, site, { status: 'live', live: approvalId, previous });
      },
      audit: () => ({ versionId, approvalId, purpose }),
    });
    return { ...stateOf(row), approvalId };
  } catch (error) {
    if (!(error instanceof NothingToDo) || error.approvalId === null) throw error;
    return { ...stateOf(error.site), approvalId: error.approvalId };
  }
}

/** Ends every private link to the version; how many of them ran. Those that are over go unnamed. */
export async function endLinks(tx: TenantWriteTx, versionId: string): Promise<number> {
  const gone = await tx.query<{ ran: boolean }>(
    `delete from tenant.site_previews
      where tenant_id = $1::uuid and version_id = $2::uuid returning expires_at > now() as ran`,
    [tx.tenantId, versionId],
  );
  return gone.filter((link) => link.ran).length;
}

/**
 * Takes a yes back: the version is not shown again until a later yes, and its private links end. Not
 * for the live one. Without a yes that stands there is nothing to take back, and nothing is written.
 */
export async function withdrawApproval(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; versionId: string },
): Promise<SiteState> {
  const { siteId, versionId } = input;
  const approvalId = newId();
  return afterChange(
    changeSite(db, actor, siteId, {
      action: 'site.withdraw',
      apply: async (tx) => {
        const site = await siteRow(tx, siteId, true);
        const version = await versionRow(tx, siteId, versionId, true);
        if ((await yesOf(tx, siteId, site.live))?.versionId === version.id) {
          throw new SiteStoreError('site_version_live');
        }
        const isPrevious = (await yesOf(tx, siteId, site.previous))?.versionId === version.id;
        if (!isPrevious && (await standingYes(tx, siteId, versionId, null)) === null) {
          throw new NothingToDo(site, null);
        }
        await assertPlace(tx, siteId, 'withdrawn');
        await tx.query(
          `insert into tenant.site_approvals
             (tenant_id, id, site_id, version_id, decision, user_id)
           values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'withdrawn', $5::uuid)`,
          [tx.tenantId, approvalId, siteId, versionId, authorOf(actor)],
        );
        await endLinks(tx, versionId);
        if (!isPrevious) return site;
        const [emptied] = await tx.query<SiteRow>(
          `update tenant.sites
              set previous_approval_id = null, rev = rev + 1, updated_at = now(),
                  updated_by = $3::uuid
            where tenant_id = $1::uuid and id = $2::uuid returning ${SITE_COLUMNS}`,
          [tx.tenantId, siteId, authorOf(actor)],
        );
        if (!emptied) throw new NotFoundError();
        return emptied;
      },
      audit: () => ({ versionId, approvalId }),
    }),
  );
}

/** Keeps what a person says about a version: a person of the company. The text stands in its row only. */
export async function giveFeedback(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; versionId: string; text: string },
): Promise<{ approvalId: string }> {
  onlyAPerson(actor);
  const { siteId, versionId } = input;
  const text = textOf(input.text, 'text', FEEDBACK_MAX);
  const approvalId = newId();
  await changeSite(db, actor, siteId, {
    action: 'site.feedback',
    apply: async (tx) => {
      await siteRow(tx, siteId, true);
      await versionRow(tx, siteId, versionId, true);
      await tx.query(
        `insert into tenant.site_approvals
           (tenant_id, id, site_id, version_id, decision, feedback, user_id)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'feedback', $5, $6::uuid)`,
        [tx.tenantId, approvalId, siteId, versionId, text, actor.userId],
      );
    },
    audit: () => ({ versionId, approvalId }),
    events: () => [{ topic: 'site.feedback.given', payload: { siteId, approvalId } }],
  });
  return { approvalId };
}

// ---------- on and off ----------

/** Takes a live site off the web; the version stays the live one for `resumeSite`. */
export async function pauseSite(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string },
): Promise<SiteState> {
  return afterChange(
    changeSite(db, actor, input.siteId, {
      action: 'site.pause',
      apply: async (tx) => {
        const site = await siteRow(tx, input.siteId, true);
        refuseStopped(site);
        if (site.status === 'paused') throw new NothingToDo(site, null);
        if (site.status === 'new') throw new SiteStoreError('site_no_version');
        return writeSite(tx, actor, site, { ...site, status: 'paused' });
      },
    }),
  );
}

/** Puts a paused site back online with the version it had, when that may still be shown. */
export async function resumeSite(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string },
): Promise<SiteState> {
  onlyAPerson(actor);
  return afterChange(
    changeSite(db, actor, input.siteId, {
      action: 'site.resume',
      apply: async (tx) => {
        const site = await siteRow(tx, input.siteId, true);
        refuseStopped(site);
        if (site.status === 'live') throw new NothingToDo(site, null);
        const yes = await yesOf(tx, site.id, site.live);
        if (!yes?.holds) throw new SiteStoreError('site_no_version');
        if (yes.waits) throw new SiteStoreError('site_waits_for_staff');
        return writeSite(tx, actor, site, { ...site, status: 'live' });
      },
    }),
  );
}

/**
 * Puts the version before the live one online; the two change places. An old live one that may not
 * be shown any more leaves no previous one.
 */
export async function goBack(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; expectedRev: number },
): Promise<SiteState> {
  onlyAPerson(actor);
  const row = await changeSite(db, actor, input.siteId, {
    action: 'site.back',
    apply: async (tx) => {
      const site = await siteRow(tx, input.siteId, true);
      refuseStopped(site);
      if (Number(site.rev) !== input.expectedRev) throw new SiteStoreError('site_changed');
      const target = await yesOf(tx, site.id, site.previous);
      if (!target?.holds) throw new SiteStoreError('site_no_previous');
      if (target.waits) throw new SiteStoreError('site_waits_for_staff');
      const old = await yesOf(tx, site.id, site.live);
      return writeSite(tx, actor, site, {
        status: 'live',
        live: site.previous,
        previous: old?.holds && !old.waits ? site.live : null,
      });
    },
    audit: (after) => ({ approvalId: after.live }),
  });
  return stateOf(row);
}

/**
 * Staff take a site off the web, with a code of the reason; `db` is `getTenantDb(id, 'admin')`. The
 * tenant cannot put it online again: the database lets only the role of staff end a stop.
 */
export async function stopSite(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; code: string },
): Promise<SiteState> {
  const { siteId, code } = input;
  if (!CODE.test(code)) throw new ValidationError([{ path: 'code', code: 'invalid_format' }]);
  const row = await changeSite(db, actor, siteId, {
    action: 'site.stop',
    authorize: () => {
      if (actor.staffId === null) throw new ForbiddenError();
    },
    apply: async (tx) => {
      const site = await siteRow(tx, siteId, true);
      return writeSite(tx, actor, site, { ...site, status: 'stopped', code });
    },
    audit: () => ({ code }),
    events: (): { topic: string; payload: Json }[] => [
      { topic: STATE_CHANGED, payload: { siteId } },
      // For the company's admins, who are told once for each (./tell-job.ts).
      { topic: 'site.stopped', payload: { siteId, code } },
    ],
  });
  return stateOf(row);
}
