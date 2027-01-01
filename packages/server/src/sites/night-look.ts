// The look at a version that is saved already, with the lists of today (track TWS12, autobuild/SPEC.md
// Q45.1204): by the nightly job (`look-job.ts`) and before staff end a stop. It asks `siteRisk` itself
// and not `lookWithin`: nobody can drive it, so it takes nobody's place.
//
// What it finds becomes a flag `nightly`, and only what was never found in this version: a code names
// the finding, so what staff have cleared is not flagged again, and a new bad host is. The site stays
// as it is. A look that throws flags nothing: a fault of ours must not hold anybody.
import type { Actor, SqlRunner, TenantDb } from '@erp/db';
import { NotFoundError } from '@erp/records';
import type { SiteDoc } from '@erp/site';
import { siteRisk } from './risk.ts';
import type { SiteLook } from './risk-look.ts';
import { changeSite, flagVersion } from './store.ts';

/** The look at a version threw, or there was no document to look at. */
export class LookFailedError extends Error {
  constructor(options?: ErrorOptions) {
    super('sites: the look failed', options);
    this.name = 'LookFailedError';
  }
}

const CODE = /^[a-z][a-z0-9_]{0,63}$/;

/** Every code ever found in the version, cleared or not. */
async function knownCodes(
  run: SqlRunner & { tenantId: string },
  versionId: string,
): Promise<Set<string>> {
  const rows = await run.query<{ code: string }>(
    `select distinct c.code from tenant.site_flags f cross join unnest(f.codes) as c (code)
      where f.tenant_id = $1::uuid and f.version_id = $2::uuid`,
    [run.tenantId, versionId],
  );
  return new Set(rows.map((row) => row.code));
}

/** Another look wrote the same flag meanwhile: leaves the change without a trace. */
class NothingNew extends Error {}

/**
 * Looks at a version of the site, whose own names are `hosts`, and flags what is new; whether it did.
 * `LookFailedError` when the look throws, answers no codes or finds no document.
 */
export async function lookAtVersion(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; versionId: string; hosts: readonly string[] },
  look: SiteLook = siteRisk,
): Promise<boolean> {
  const { siteId, versionId, hosts } = input;
  const read = await db.read(async (tx) => {
    const [row] = await tx.query<{ doc: SiteDoc }>(
      `select doc from tenant.site_versions
        where tenant_id = $1::uuid and site_id = $2::uuid and id = $3::uuid`,
      [tx.tenantId, siteId, versionId],
    );
    return row && { doc: row.doc, known: await knownCodes(tx, versionId) };
  });
  if (!read) throw new LookFailedError();
  let codes: readonly string[];
  try {
    codes = await look(read.doc, { hosts });
    if (!codes.every((code) => CODE.test(code))) throw new TypeError('no list of codes');
  } catch (error) {
    throw new LookFailedError({ cause: error });
  }
  const fresh = (known: ReadonlySet<string>) => codes.filter((code) => !known.has(code));
  if (fresh(read.known).length === 0) return false;
  try {
    await changeSite(db, actor, siteId, {
      action: 'site.version.flag',
      apply: async (tx) => {
        // The site's row first, as in every change of a site: two looks stand one behind the other.
        const [site] = await tx.query(
          `select 1 from tenant.sites
            where tenant_id = $1::uuid and id = $2::uuid for no key update`,
          [tx.tenantId, siteId],
        );
        if (!site) throw new NotFoundError();
        const now = fresh(await knownCodes(tx, versionId));
        if (now.length === 0) throw new NothingNew();
        await flagVersion(tx, versionId, now, 'nightly');
        return now;
      },
      audit: (now) => ({ versionId, codes: now, source: 'nightly' }),
      // `flagVersion` writes `site.state.changed` itself.
      events: () => [{ topic: 'site.version.flagged', payload: { siteId, versionId } }],
    });
    return true;
  } catch (error) {
    if (error instanceof NothingNew) return false;
    throw error;
  }
}
