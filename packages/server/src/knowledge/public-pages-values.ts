// What a public page gave the business profile goes when the tenant takes the page back ("this is not
// us", ./public-pages.ts) or its row is deleted (./sources.ts), in the same change. A stored value
// names the address it was read at, a page's rows and finds name theirs; which value goes, stays or
// gives way to another page's is `withoutPage` of `@erp/knowledge`. Then its values leave the choices
// of the open questions (./questions.ts).
//
// A reading that joined the page's finds just before is held off by `saveFinds` (./brand.ts), which
// looks at the confirmations again inside the change that writes the profile.
import type { Actor, OutboxEvent, TenantWriteTx } from '@erp/db';
import { type KnownProfile, type PageFound, pageKey, sameSite, withoutPage } from '@erp/knowledge';
import { changePublicValues } from './profile.ts';
import { lockQuestions, withoutTakenBack } from './questions.ts';

type PageRow = {
  source_id: string;
  kind: 'website' | 'public_page';
  source_url: string;
  url: string | null;
  found: PageFound | null;
  read: boolean;
  /** To be read again: what it gave stands until then. */
  queued: boolean;
};

const keyOf = (url: string): string => pageKey(url) ?? url;

/** Every address of a page: as it was given, and where it was read after a redirect. */
function addressesOf(rows: readonly PageRow[]): Set<string> {
  const urls = rows.flatMap(({ source_url, url, found }) => [source_url, url, found?.url]);
  return new Set(urls.filter((url) => typeof url === 'string').map(keyOf));
}

const findsOf = (rows: readonly PageRow[]): PageFound[] =>
  rows.flatMap(({ read, found }) => (read && found !== null ? [found] : []));

/**
 * Reads what the public page gave, in the change that removes it, under the tenant's source lock and
 * before its rows go. The answer takes it out of the profile and the open questions and resolves to
 * the events that change has to give out. It is called last: the profile's row is locked after
 * everything else (the order stands at the head of ./profile.ts). A page nobody confirmed was never read and gave nothing.
 */
export async function givenBy(
  tx: TenantWriteTx,
  actor: Actor,
  page: { id: string; url: string; confirmed: boolean },
): Promise<() => Promise<OutboxEvent[]>> {
  if (!page.confirmed) return async () => [];
  const rows = await tx.query<PageRow>(
    `select s.id::text as source_id, s.kind, s.url as source_url, p.url,
            p.found - 'outside' - 'sameAs' as found,
            coalesce(p.state in ('read', 'unchanged'), false) as read,
            coalesce(p.state = 'queued', false) as queued
       from tenant.knowledge_sources s
       left join tenant.knowledge_crawl_pages p on p.tenant_id = s.tenant_id and p.source_id = s.id
      where s.tenant_id = $1::uuid and s.confirmed_at is not null`,
    [tx.tenantId],
  );
  const own = rows.filter((row) => row.source_id === page.id);
  const others = rows.filter((row) => row.source_id !== page.id);
  const ownKeys = addressesOf(own);
  const otherKeys = addressesOf(others.filter(({ kind }) => kind === 'public_page'));
  const isOwn = (url: string | null): boolean => {
    if (url === null || ownKeys.has(keyOf(url))) return true;
    // Read under another address of the site, and the page's last reading failed: its row no longer
    // says where. Nobody else's address, so it is taken for this page's.
    return sameSite(url, page.url) && !otherKeys.has(keyOf(url));
  };
  const taken = { found: findsOf(own), isOwn };
  const standing = others.flatMap(({ read, queued, found }) =>
    (read || queued) && found !== null ? [found] : [],
  );
  return async () => {
    // Before the profile's row, which no change waits for with its questions still to lock.
    await lockQuestions(tx);
    const events = await changePublicValues(tx, actor, (stored) =>
      withoutPage(stored as KnownProfile, taken, findsOf(others)),
    );
    return [...events, ...(await withoutTakenBack(tx, actor, standing))];
  };
}
