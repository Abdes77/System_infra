// The look at suspicious websites as the store asks for it, and how often it may run (track TWS12,
// autobuild/SPEC.md Q45.1204 "The look and its limit"). `lookWithin` is what is registered with
// `setRiskCheck`, so the limit holds for whoever saves a version or says yes, in every process.
//
// A result is kept in the process for the content, the site's own names and the lists. What is not
// kept takes a place before the look: 60 an hour for the documents of a site that are not saved yet,
// and 60 apart from them for its saved versions, so that saving never uses up the way online. The
// places are counted in the table of the door, which all processes share. When it cannot be asked,
// nothing runs and the error goes on: the store then saves nothing and puts nothing online.
//
// A look keeps the process busy while it runs, and the table has two turns at a time for everybody. So
// a company asks for one look after the other in a process: a hundred saves at once wait for each
// other and not in front of another company's.
import { createHash } from 'node:crypto';
import { getTenantDb, platformApi, ValidationError } from '@erp/db';
import { canonicalSite, SITE_LIMITS, type SiteDoc } from '@erp/site';
import { countDoor } from './door/table.ts';
import { isOwnOfABrand, RISK_LISTS_VERSION, siteRisk } from './risk.ts';
import type { RiskCheck } from './store.ts';

/** How many looks a site has in an hour: for new documents, and apart from them for saved ones. */
export const LOOKS_PER_HOUR = 60;
const HOUR_SECONDS = 3_600;
/** How many results a process keeps. */
export const KEPT_LOOKS = 2_000;

/** What looks: the codes of a document, given the site's own names. */
export type SiteLook = (
  doc: SiteDoc,
  site: { hosts: readonly string[] },
) => readonly string[] | Promise<readonly string[]>;

/**
 * An id as the database writes it. It takes others for the same one: capital letters, braces, other
 * hyphens or none. Each would have places of its own here, and the names of no site.
 */
const oneSpelling = (id: string): string =>
  id
    .toLowerCase()
    .replace(/[{}-]/g, '')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/**
 * The names of a site, in one order. A name is asked for by anybody and is the site's once its DNS
 * shows it: until then the address of a bank is left out, for at its own address a brand may say who
 * it is, and nothing else would be found in that name.
 */
export async function siteHosts(tenantId: string, siteId: string): Promise<string[]> {
  const names = await platformApi().site_domain_list(tenantId);
  return names
    .filter((name) => name.siteId === siteId)
    .filter(({ status, hostname }) => status === 'active' || !isOwnOfABrand(hostname))
    .map(({ hostname }) => hostname)
    .sort();
}

const isSaved = (tenantId: string, siteId: string, sha256: string): Promise<boolean> =>
  getTenantDb(tenantId).read(async (tx) => {
    const rows = await tx.query(
      `select 1 from tenant.site_versions
        where tenant_id = $1::uuid and site_id = $2::uuid and sha256 = $3 limit 1`,
      [tx.tenantId, siteId, sha256],
    );
    return rows.length > 0;
  });

/** The last that waits of each company; its entry goes with it. */
const turns = new Map<string, Promise<void>>();

/** Runs `work` when everything the company asked for before is done, however that ended. */
async function inTurn<T>(tenantId: string, work: () => Promise<T>): Promise<T> {
  const before = turns.get(tenantId);
  let end = (): void => {};
  const mine = new Promise<void>((done) => {
    end = done;
  });
  turns.set(tenantId, mine);
  await before;
  try {
    return await work();
  } finally {
    end();
    if (turns.get(tenantId) === mine) turns.delete(tenantId);
  }
}

/** `look` within the limit, with kept results of its own. `version` is that of the lists. */
export function lookWithinOf(
  look: SiteLook,
  version: () => string = () => RISK_LISTS_VERSION,
): RiskCheck {
  /** The least used first. */
  const kept = new Map<string, readonly string[]>();
  const running = new Map<string, Promise<readonly string[]>>();

  async function lookNow(
    key: string,
    doc: SiteDoc,
    site: { tenantId: string; siteId: string; sha256: string; hosts: readonly string[] },
  ): Promise<readonly string[]> {
    const { tenantId, siteId, sha256, hosts } = site;
    const which = (await isSaved(tenantId, siteId, sha256)) ? 'saved' : 'new';
    const { allowed } = await countDoor(`site-look-${which}:${tenantId}:${siteId}`, {
      window: HOUR_SECONDS,
      max: LOOKS_PER_HOUR,
    });
    if (!allowed) throw new ValidationError([{ path: '', code: 'rate_limited' }]);
    const codes = [...(await look(doc, { hosts }))];
    kept.set(key, codes);
    for (const oldest of kept.keys()) {
      if (kept.size <= KEPT_LOOKS) break;
      kept.delete(oldest);
    }
    return codes;
  }

  return async (doc, site) => {
    const tenantId = oneSpelling(site.tenantId);
    const siteId = oneSpelling(site.siteId);
    const text = canonicalSite(doc);
    if (Buffer.byteLength(text) > SITE_LIMITS.docBytes) {
      throw new RangeError('lookWithin: the document is too large');
    }
    const sha256 = createHash('sha256').update(text, 'utf8').digest('hex');
    const hosts = await siteHosts(tenantId, siteId);
    const key = JSON.stringify([tenantId, siteId, sha256, version(), hosts]);
    const known = kept.get(key);
    if (known) {
      kept.delete(key);
      kept.set(key, known);
      return [...known];
    }
    let now = running.get(key);
    if (!now) {
      const asked = { tenantId, siteId, sha256, hosts };
      now = inTurn(tenantId, () => lookNow(key, doc, asked)).finally(() => {
        running.delete(key);
      });
      running.set(key, now);
    }
    return [...(await now)];
  };
}

/** The look of every product process. */
export const lookWithin: RiskCheck = lookWithinOf(siteRisk);

/** The code of a look that could not be finished, as `rate_limited` is that of one too many. */
export const LOOK_UNFINISHED = 'look_unfinished';

/**
 * `check`, asked once more when it fails: a counter that was busy or a look that threw may succeed
 * the second time. Nothing ends a look that is only slow. When both fail the person is told that the
 * check could not be finished (`look_unfinished`) and nothing else: never that their website is
 * suspicious. The store then saves nothing and puts nothing online. What the check refuses by itself
 * goes through at once.
 */
export const lookTwice =
  (check: RiskCheck): RiskCheck =>
  async (doc, site) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await check(doc, site);
      } catch (error) {
        if (error instanceof ValidationError) throw error;
        // The error's own text may quote the document.
        const name = error instanceof Error ? error.name : typeof error;
        console.error('sites.look_failed', { ...site, attempt, error: name });
        if (attempt === 2) throw new ValidationError([{ path: '', code: LOOK_UNFINISHED }]);
      }
    }
  };
