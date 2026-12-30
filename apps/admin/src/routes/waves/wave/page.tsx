// `/upgrades/waves/$rolloutId?state=&wave=`: one upgrade in waves with its report (QU19.4). Needs
// `upgrades.run`; the template's name also needs `templates.read`. This file holds the queries and
// the address; `wave-view.tsx` draws what it is handed. The actions stand in `../control`.
import type { RolloutDetail } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  type UseQueryResult,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useNavigate, useParams, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { errorCode } from '../../../api';
import { TARGET_STATES, validateWaveSearch, type WaveSearch } from '../../../views/care/routes';
import { UpgradeTabs } from '../../../views/care/upgrade-tabs';
import { StaffPage, useMay } from '../../../views/page-parts';
import { useStaffName } from '../../alerts/queries';
import { templatesQuery } from '../../templates/queries';
import { WaveControl } from '../control';
import { waveQuery, waveTargetsKey, waveTargetsQuery } from '../queries';
import { WaveView } from './wave-view';

export function WavePage() {
  const { rolloutId = '' } = useParams({ strict: false });
  // Another upgrade is another page: nothing of the one before stays.
  return <Wave key={rolloutId} rolloutId={rolloutId} />;
}

function Wave({ rolloutId }: { rolloutId: string }) {
  const { t } = useTranslation('admin');
  const may = useMay('upgrades.run');
  const mayTemplates = useMay('templates.read');
  const detail = useQuery({ ...waveQuery(rolloutId), enabled: may });
  const templates = useQuery({
    ...templatesQuery(),
    enabled: mayTemplates && detail.data !== undefined,
  });
  const rollout = may ? detail.data : undefined;
  const template = rollout
    ? (templates.data?.templates.find((x) => x.id === rollout.templateId)?.name ??
      rollout.templateId)
    : '';
  return (
    <div data-care-page="care-page:wave" className="flex min-w-0 flex-col gap-4">
      <UpgradeTabs current="waves" />
      <StaffPage
        title={
          rollout ? t('waves.name', { template, version: rollout.targetVersion }) : t('wave.title')
        }
        intro={t('wave.intro')}
        permission="upgrades.run"
      >
        <Report
          rolloutId={rolloutId}
          detail={detail}
          template={template}
          noTemplates={mayTemplates ? null : t('permissions.templates.read.label')}
        />
      </StaffPage>
    </div>
  );
}

function Report({
  rolloutId,
  detail,
  template,
  noTemplates,
}: {
  rolloutId: string;
  detail: UseQueryResult<RolloutDetail>;
  template: string;
  noTemplates: string | null;
}) {
  const client = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const search = validateWaveSearch(useSearch({ strict: false }));
  const state = detail.data?.state;
  const staffName = useStaffName(detail.data ? [detail.data.createdBy] : []);
  const list = useInfiniteQuery({
    ...waveTargetsQuery(rolloutId, search, state === 'planning'),
    enabled: detail.data !== undefined,
  });
  // A new page moves along while the server plans: the same customer can stand on two of them.
  const targets = [
    ...new Map(list.data?.pages.flatMap((page) => page.items).map((x) => [x.tenantId, x])).values(),
  ];
  // The customers were last read before the state changed: planning ends with their waves.
  const before = useRef(state);
  useEffect(() => {
    if (before.current !== undefined && before.current !== state) {
      void client.invalidateQueries({ queryKey: waveTargetsKey(rolloutId) });
    }
    before.current = state;
  }, [state, client, rolloutId]);

  const code = errorCode(detail.error);
  const go = (next: WaveSearch) =>
    void navigate({
      to: '/upgrades/waves/$rolloutId',
      params: { rolloutId },
      search: next,
      replace: true,
      resetScroll: false,
    });
  return (
    <WaveView
      report={{
        data: detail.data
          ? { rollout: detail.data, template, createdBy: staffName(detail.data.createdBy) }
          : undefined,
        error: detail.error,
        isError: detail.isError,
        refetch: detail.refetch,
        staleSince: detail.isRefetchError ? detail.dataUpdatedAt : null,
        refused: code === 'FORBIDDEN',
      }}
      // `VALIDATION` is the answer to an address whose id is none.
      notFound={code === 'NOT_FOUND' || code === 'VALIDATION'}
      noTemplates={noTemplates}
      control={(shown) => (
        <WaveControl
          rollout={shown}
          template={template}
          readAt={detail.dataUpdatedAt}
          stale={detail.isRefetchError}
        />
      )}
      targets={{
        filter: search,
        states: TARGET_STATES,
        onFilter: go,
        list: {
          data: list.data ? targets : undefined,
          error: list.error,
          // A page that could not be added is said at its button.
          isError: list.isError && !list.isFetchNextPageError,
          refetch: list.refetch,
          staleSince: list.isRefetchError ? list.dataUpdatedAt : null,
          refused: errorCode(list.error) === 'FORBIDDEN',
        },
        more: list.hasNextPage
          ? {
              busy: list.isFetchingNextPage,
              failed: list.isFetchNextPageError,
              onLoad: () => void list.fetchNextPage(),
            }
          : null,
      }}
      listHref="/upgrades/waves"
      upgradesHref="/upgrades"
      onNavigate={(href) => router.history.push(href)}
    />
  );
}
