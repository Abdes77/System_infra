// `/catalogue?part=releases|changes|removals`: the catalogue of businesses in which lead finding
// looks (QU19.21; the rules are the comments of packages/api-contract-admin/src/finder.ts). Seen
// with `advertising.read`, changed with `advertising.manage`; whatever is changed here holds for
// every customer at once, and the page says no more than the server did. Each part is a container
// (`releases.tsx`, `changes.tsx`, `removals.tsx`) with its view, and reads only while it is open.
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { meQuery } from '../../api';
import { CATALOGUE_KINDS, validateCatalogueSearch } from '../../views/care/routes';
import { StaffPage } from '../../views/page-parts';
import { Changes } from './changes';
import { type Part, PartLinks } from './parts';
import { Releases } from './releases';
import { Removals } from './removals';

const HREFS: Record<Part, string> = {
  releases: '/catalogue',
  changes: '/catalogue?part=changes',
  removals: '/catalogue?part=removals',
};

export function CataloguePage() {
  const { t } = useTranslation('admin');
  const router = useRouter();
  const go = (href: string) => router.history.push(href);
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const search = validateCatalogueSearch(useSearch({ strict: false }));
  const part = search.part ?? 'releases';
  const permissions = useQuery(meQuery()).data?.permissions;
  const mayManage = permissions?.includes('advertising.manage') ?? false;
  const [adding, setAdding] = useState(false);
  // The browser's Back leaves the part with its drawer open.
  useEffect(() => {
    if (part !== 'removals') setAdding(false);
  }, [part]);
  return (
    <div data-care-page="care-page:catalogue" className="flex min-w-0 flex-col gap-3">
      <StaffPage
        title={t('catalogue.title')}
        intro={t('catalogue.intro')}
        permission="advertising.read"
        action={
          mayManage && part === 'removals'
            ? { label: t('catalogue.add.title'), onSelect: () => setAdding(true) }
            : undefined
        }
      >
        <PartLinks current={part} hrefs={HREFS} onNavigate={go} />
        {mayManage ? null : (
          <p data-slot="read-only" className="m-0 text-sm text-muted-foreground">
            {t('catalogue.readOnly', { permission: t('permissions.advertising.manage.label') })}
          </p>
        )}
        {part === 'releases' ? (
          <Releases />
        ) : part === 'changes' ? (
          <Changes
            kinds={CATALOGUE_KINDS}
            kind={search.kind ?? null}
            onKind={(kind) => go(kind ? `${HREFS.changes}&kind=${kind}` : HREFS.changes)}
          />
        ) : (
          <Removals
            adding={adding}
            onAdd={() => setAdding(true)}
            onClose={() => setAdding(false)}
          />
        )}
      </StaffPage>
      {permissions && !permissions.includes('advertising.read') ? (
        <p data-slot="needs" className="m-0 text-sm">
          {t('catalogue.needs', { permission: t('permissions.advertising.read.label') })}
        </p>
      ) : null}
    </div>
  );
}
