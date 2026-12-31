// Which pictures of a website anybody may see at their public address (track TWS1, finding TWS1-F1;
// autobuild/SPEC.md Q45.107, Q45.110): those that a version visitors may see names. A picture only
// a version without a yes names is seen below its private link (preview-pages.ts) and nowhere else,
// so the end of the link ends what the link showed.
//
// The answer is kept for 20 s, not the 60 s of a page's data: a picture that is taken back has to be
// gone in 90 s, and the hosting network keeps it for 60 s more. A kept reading only ever says yes.
// Who asks for something it does not name waits for a reading that begins after the question, so a
// yes given a moment ago counts; those readings are shared and at least 250 ms apart, so made-up
// ids cost next to nothing.
import { getTenantDb } from '@erp/db';
import type { SiteRef } from './host.ts';
import { byteMemory, YES_HOLDS_IN_MAX } from './pages.ts';
import type { LiveSite } from './serve.ts';
import { WAITS_FOR_STAFF } from './store.ts';

/** How long a reading answers for the pictures it names, from its start. */
export const SHOWN_PICTURES_TTL_MS = 20_000;

/** How far apart the readings of one site begin at least. */
export const SHOWN_PICTURES_GAP_MS = 250;

/** The most versions of a site whose pictures are shown. */
export const SHOWN_VERSIONS = 20;

/** The most bytes one process keeps of ids. */
export const SHOWN_PICTURES_BYTES = 16 * 1024 * 1024;

/** What one id counts for in the memory. */
const ID_BYTES = 100;

/**
 * The versions of a site that visitors may see, with what each names; `null` for one of `$3`, whose
 * document is not opened. First the live one, which counts with an open flag too, for what is online
 * stays online until staff stop it; then the one before it; then by the newest yes. A picture is
 * every string that is an id as a whole, wherever it stands: the rule of a private link.
 *
 * `lateral` with `offset 0`: each version is looked up by its id. As one join the planner, which
 * guesses one row for a tenant it has no numbers of, compares every version with every yes.
 */
const SHOWN = `
  select shown.id::text as id,
         case when shown.id = any($3::uuid[]) then null else array(
           select distinct named #>> '{}'
             from jsonb_path_query(shown.doc, 'strict $.** ? (@.type() == "string" &&
               @ like_regex "^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$")') named) end as pictures
    from (
      select v.id, v.doc
        from tenant.sites s
       cross join (
         select distinct y.version_id from tenant.site_approvals y
          where y.tenant_id = $1::uuid and y.site_id = $2::uuid and y.decision = 'yes') agreed
       cross join lateral (
         select one.* from tenant.site_versions one
          where one.tenant_id = $1::uuid and one.id = agreed.version_id offset 0) v
       cross join lateral (
         select bool_or(a.id = s.live_approval_id) is true as live,
                bool_or(a.id = s.previous_approval_id) is true as previous,
                max(a.at) as at
           from tenant.site_approvals a where ${YES_HOLDS_IN_MAX}) yes
       where s.tenant_id = $1::uuid and s.id = $2::uuid and v.site_id = s.id
         and yes.at is not null and (yes.live or not ${WAITS_FOR_STAFF})
       order by yes.live desc, yes.previous desc, yes.at desc, v.id desc
       limit ${SHOWN_VERSIONS}) shown`;

interface Reading {
  /** When it began, on the clock of the memory. */
  begun: number;
  /** The ids each version names. A version never changes, so the next reading takes these over. */
  versions: ReadonlyMap<string, ReadonlySet<string>>;
}

const names = ({ versions }: Reading, id: string): boolean =>
  [...versions.values()].some((pictures) => pictures.has(id));

async function readShown(
  { tenantId, siteId }: SiteRef,
  known: Reading['versions'],
): Promise<Reading['versions']> {
  const rows = await getTenantDb(tenantId).read((tx) =>
    tx.query<{ id: string; pictures: string[] | null }>(SHOWN, [
      tx.tenantId,
      siteId,
      [...known.keys()],
    ]),
  );
  return new Map(
    rows.map(({ id, pictures }) => [
      id,
      pictures ? new Set(pictures) : (known.get(id) ?? new Set()),
    ]),
  );
}

/** The readings of one site: never two at a time. */
interface Turn {
  /** The one that has begun. */
  running: Promise<Reading> | null;
  /** The one that has not, for all who wait. */
  next: Promise<Reading> | null;
  /** Over when the next may begin. */
  rest: Promise<void>;
}

/**
 * Whether a version that visitors may see names the picture `id`, with a memory of its own. It
 * rejects when the database does not answer: that is never "no such picture".
 */
export function shownPictures(
  deps: { now?: () => number; maxBytes?: number } = {},
): (site: LiveSite, id: string) => Promise<boolean> {
  const { now = Date.now, maxBytes = SHOWN_PICTURES_BYTES } = deps;
  const memory = byteMemory<Reading>(maxBytes, now);
  const turns = new Map<string, Turn>();
  /** The key holds the tenant: two tenants may have a site of the same id. */
  const keyOf = (site: SiteRef): string => JSON.stringify([site.tenantId, site.siteId]);

  /** Whether the reading, begun before the question, still answers for the picture. */
  const stillNames = (reading: Reading | null | undefined, id: string): boolean =>
    reading != null && now() - reading.begun < SHOWN_PICTURES_TTL_MS && names(reading, id);

  async function read(site: SiteRef, key: string): Promise<Reading> {
    const begun = now();
    const versions = await readShown(site, memory.get(key)?.versions ?? new Map());
    const reading = { begun, versions };
    const ids = [...versions.values()].reduce((sum, pictures) => sum + pictures.size, 0);
    // Without an end: once it is too old to answer, it still spares the next one the documents.
    memory.set(key, reading, ids * ID_BYTES);
    return reading;
  }

  /** The next reading of the site to begin; everybody who asks before it does gets the same. */
  function nextReading(site: SiteRef, key: string): Promise<Reading> {
    const turn = turns.get(key) ?? { running: null, next: null, rest: Promise.resolve() };
    turns.set(key, turn);
    turn.next ??= (async () => {
      await turn.rest;
      const begun = performance.now();
      const running = read(site, key);
      turn.next = null;
      turn.running = running;
      turn.rest = (async () => {
        await running.catch(() => {});
        turn.running = null;
        // Always by the timer, however long it took: whoever waited for this one goes on first, and
        // joins the next instead of asking for one more.
        const left = SHOWN_PICTURES_GAP_MS - (performance.now() - begun);
        await new Promise((resolve) => setTimeout(resolve, Math.max(0, Math.ceil(left))));
        if (turn.next === null) turns.delete(key);
      })();
      return running;
    })();
    return turn.next;
  }

  return async (site, id) => {
    const key = keyOf(site);
    if (stillNames(memory.get(key), id)) return true;
    // One that began before the question may say yes, like a kept one, but not no.
    const running = turns.get(key)?.running;
    if (running && stillNames(await running.catch(() => null), id)) return true;
    return names(await nextReading(site, key), id);
  };
}
