// The pages of the organisation (`/settings/organisation`), each loaded as its own chunk and only
// for a workspace with the feature `org.units` and a user who holds `manageMembers` (`me.get`),
// the way `builder.tsx` loads the builder. The shell and the router never import the pages.
//
// The data layer lives here and reaches a page as props, like the builder gets its `api`: a page
// that imported `api.ts` and TanStack Query itself would force them out of the shell's main chunk
// into a chunk of their own, and the shell would grow by more than the 1 kB that K6 allows.
// Data comes only from `api.org.*` through TanStack Query; every change is refetched.
import { useTranslation } from '@erp/i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, type ReactNode, Suspense } from 'react';
import { api, meQuery } from '../../api';
import { NotFound } from '../not-found';

export type OrgUnit = Awaited<ReturnType<typeof api.org.unitsList>>['units'][number];
export type OrgUnitInput = Parameters<typeof api.org.unitSave>[0];
/** What `organisation.tsx` gets: the units (undefined while loading), and the save call. */
export type OrgUnitsProps = {
  units: OrgUnit[] | undefined;
  failed: boolean;
  /** Saves one unit and refetches the list; rejects with the API's error. */
  save: (input: OrgUnitInput) => Promise<unknown>;
};

// The dynamic import is what keeps the page out of the first load.
const LazyOrganisation = lazy(async () => ({
  default: (await import('./organisation')).OrganisationPage,
}));

const UNITS = ['org', 'units'] as const;

function OrganisationData() {
  const client = useQueryClient();
  const listing = useQuery({ queryKey: UNITS, queryFn: () => api.org.unitsList() });
  const save = useMutation({
    mutationFn: (input: OrgUnitInput) => api.org.unitSave(input),
    onSettled: () => client.invalidateQueries({ queryKey: UNITS }),
  });
  return (
    <LazyOrganisation
      units={listing.data?.units}
      failed={listing.isError}
      save={save.mutateAsync}
    />
  );
}

function OrgGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation('shell');
  const me = useQuery(meQuery());
  if (!me.data) return null;
  if (!me.data.features.includes('org.units') || me.data.grants.manageMembers !== true) {
    return <NotFound />;
  }
  return (
    <Suspense
      fallback={<p className="text-sm text-muted-foreground">{t('organisation.loading')}</p>}
    >
      {children}
    </Suspense>
  );
}

export function OrganisationRoute() {
  return (
    <OrgGate>
      <OrganisationData />
    </OrgGate>
  );
}
