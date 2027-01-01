// A flagged version as staff read it (Q45.1204): what was found, and every text and link of the
// document as plain text, so that nobody has to open a page that may be hostile. Read in the tenant's
// database that the caller opened with `staffTenantDb`.
import type { StaffSiteLook } from '@erp/api-contract-admin';
import type { SqlRunner, TenantDb } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { riskFindings, shownPages, siteHosts } from '@erp/server/sites';

type SiteDoc = Parameters<typeof riskFindings>[0];

/** The longest piece of a text, and the most of all texts and links together, in characters. */
export const PIECE_MAX = 200;
export const LOOK_MAX = 100_000;

/** `not_flagged`: nothing was found in the version, or it waits no more. `stale`: a newer flag. */
export class SiteFlagError extends Error {
  readonly reason: 'not_flagged' | 'stale';
  constructor(reason: 'not_flagged' | 'stale') {
    super(`sites: ${reason}`);
    this.name = 'SiteFlagError';
    this.reason = reason;
  }
}

export interface FlagState {
  flagId: string;
  /** Staff have not cleared it since. */
  waits: boolean;
  /** Of all flags since the last clearing; of all there are when it does not wait. */
  codes: string[];
}

/** The flags of a version in one reading; null when it never had one. */
export async function flagStateOf(
  run: SqlRunner & { tenantId: string },
  versionId: string,
): Promise<FlagState | null> {
  const rows = await run.query<{ id: string; codes: string[]; open: boolean }>(
    `select f.id::text as id, f.codes,
            not exists (select from tenant.site_approvals c
                         where c.tenant_id = f.tenant_id and c.version_id = f.version_id
                           and c.decision = 'staff_cleared' and c.at > f.at) as open
       from tenant.site_flags f
      where f.tenant_id = $1::uuid and f.version_id = $2::uuid
      order by f.at desc, f.id desc`,
    [run.tenantId, versionId],
  );
  const [newest] = rows;
  if (!newest) return null;
  const open = rows.filter((row) => row.open);
  const codes = (open.length > 0 ? open : rows).flatMap((row) => row.codes);
  return { flagId: newest.id, waits: open.length > 0, codes: [...new Set(codes)].sort() };
}

/** A text in pieces of at most `PIECE_MAX`, none of which ends in half a letter. */
function piecesOf(text: string): string[] {
  const pieces: string[] = [];
  for (let at = 0; at < text.length; ) {
    let end = Math.min(at + PIECE_MAX, text.length);
    if (end < text.length && /[\ud800-\udbff]/.test(text.charAt(end - 1))) end -= 1;
    pieces.push(text.slice(at, end));
    at = end;
  }
  return pieces;
}

/** The pages within `LOOK_MAX`; what does not fit is left out, and `cut` says so. */
function pagesOf(doc: SiteDoc): Pick<StaffSiteLook, 'pages' | 'cut'> {
  let left = LOOK_MAX;
  let cut = false;
  const fits = (text: string): boolean => {
    if (text.length > left) {
      cut = true;
      return false;
    }
    left -= text.length;
    return true;
  };
  const pages = shownPages(doc).map(({ key, texts, links }) => ({
    key,
    texts: texts
      .flatMap(({ section, text }) => piecesOf(text).map((piece) => ({ section, text: piece })))
      .filter(({ text }) => fits(text)),
    links: [...new Set(links)].flatMap((link) => {
      const [first = '', ...more] = piecesOf(link);
      if (more.length > 0) cut = true;
      return fits(first) ? [first] : [];
    }),
  }));
  return { pages, cut };
}

/** What `riskFindings` says today; null when it throws: what the flags say is still shown. */
function findingsOf(doc: SiteDoc, hosts: readonly string[]): StaffSiteLook['findings'] {
  try {
    return riskFindings(doc, { hosts });
  } catch (error) {
    // The error's own text may quote the document.
    const name = error instanceof Error ? error.name : typeof error;
    console.error('sites.look_failed', { error: name });
    return null;
  }
}

/** The version of this site; `NotFoundError` without one, `not_flagged` when nothing was ever found. */
export async function lookAtFlagged(
  db: TenantDb,
  { siteId, versionId }: { siteId: string; versionId: string },
): Promise<StaffSiteLook> {
  const { version, flags } = await db.read(async (tx) => {
    const [row] = await tx.query<{ number: number; doc: SiteDoc }>(
      `select v.number, case when exists (
                select from tenant.site_flags f
                 where f.tenant_id = v.tenant_id and f.version_id = v.id) then v.doc end as doc
         from tenant.site_versions v
        where v.tenant_id = $1::uuid and v.site_id = $2::uuid and v.id = $3::uuid`,
      [tx.tenantId, siteId, versionId],
    );
    if (!row) throw new NotFoundError();
    return { version: row, flags: await flagStateOf(tx, versionId) };
  });
  if (!flags || !version.doc) throw new SiteFlagError('not_flagged');
  const hosts = await siteHosts(db.tenantId, siteId);
  return {
    versionId,
    number: Number(version.number),
    ...flags,
    findings: findingsOf(version.doc, hosts),
    ...pagesOf(version.doc),
  };
}
