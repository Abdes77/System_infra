// The pages of the organisation (`/settings/organisation`), each loaded as its own chunk and only
// for a workspace with the feature `org.units` and a user who holds `manageMembers` (`me.get`),
// the way `builder.tsx` loads the builder. The shell and the router never import the pages.
//
// The data layer lives here and reaches a page as props, like the builder gets its `api`: a page
// that imported `api.ts` and TanStack Query itself would force them out of the shell's main chunk
// into a chunk of their own, and the shell would grow by more than the 1 kB that K6 allows.
// Data comes only from `api.org.*` through TanStack Query; every change is refetched.
import { useTranslation } from '@erp/i18n';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, Suspense } from 'react';
import { api, meQuery, queryClient } from '../../api';
import { pageChunk } from '../../page-chunk';
import { cachedMe, loadFresh } from '../../page-data';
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

// The dynamic import is what keeps the page out of the first load. The route's loader awaits
// the chunk, so the page draws at once (TNAV2S03).
const OrganisationChunk = pageChunk(async () => (await import('./organisation')).OrganisationPage);

const UNITS = ['org', 'units'] as const;

/** The units query of the page (`member-org.tsx` reads the same key with the same call). */
const unitsQuery = () => queryOptions({ queryKey: UNITS, queryFn: () => api.org.unitsList() });

/**
 * The route's loader: the page's chunk and fresh units before the page shows, for the user the
 * page lets in (`OrgGate`'s check, copied) and nobody else.
 */
export async function loadOrganisationPage(): Promise<void> {
  const me = cachedMe();
  if (!me || !(me.features.includes('org.units') && me.grants.manageMembers === true)) return;
  await Promise.all([
    OrganisationChunk.load(),
    loadFresh(UNITS, () => queryClient.prefetchQuery(unitsQuery())),
  ]);
}

/** The page's loading text: the route's pending view, and the page's while its chunk loads. */
export function OrganisationPending() {
  const { t } = useTranslation('shell');
  return <p className="text-sm text-muted-foreground">{t('organisation.loading')}</p>;
}

function OrganisationData() {
  // The shell's page runtime has a query client of its own: the units are read from the app's
  // client, where the loader put them (no second request; an error it met is drawn as it is).
  const runtimeClient = useQueryClient();
  const listing = useQuery(
    { ...unitsQuery(), refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  const save = useMutation({
    mutationFn: (input: OrgUnitInput) => api.org.unitSave(input),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: UNITS }),
        // The member pages read the same key from the runtime's client.
        runtimeClient === queryClient
          ? undefined
          : runtimeClient.invalidateQueries({ queryKey: UNITS }),
      ]),
  });
  return (
    <OrganisationChunk
      units={listing.data?.units}
      failed={listing.isError}
      save={save.mutateAsync}
    />
  );
}

function OrgGate({ children }: { children: ReactNode }) {
  const me = useQuery(meQuery());
  if (!me.data) return null;
  if (!me.data.features.includes('org.units') || me.data.grants.manageMembers !== true) {
    return <NotFound />;
  }
  return <Suspense fallback={<OrganisationPending />}>{children}</Suspense>;
}

export function OrganisationRoute() {
  return (
    <OrgGate>
      <OrganisationData />
    </OrgGate>
  );
}
