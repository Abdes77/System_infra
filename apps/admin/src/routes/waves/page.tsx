// `/upgrades/waves?state=&new=1&template=&version=`: every upgrade in waves, and the form that
// plans a new one (QU19.4). Needs `upgrades.run`; a new one also needs `templates.read`, and
// without `tenants.read` it is for everybody. This file holds the queries, the change and the
// address; `waves-view.tsx` and `form.tsx` draw what they are handed. Creating only plans: nothing
// changes at a customer, and an address alone creates nothing.
import { useTranslation } from '@erp/i18n';
import { inAppHref } from '@erp/ui';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { api, errorCode, issuesOf, plansQuery } from '../../api';
import { validateWavesSearch, WAVE_STATES, type WavesSearch } from '../../views/care/routes';
import { UpgradeTabs } from '../../views/care/upgrade-tabs';
import { conflictReason, issueText, StaffPage, useMay } from '../../views/page-parts';
import { useSameStaff } from '../../views/same-staff';
import { useStaffName } from '../alerts/queries';
import { templatesQuery, templateVersionsQuery } from '../templates/queries';
import {
  checkWaves,
  serverErrors,
  useAlive,
  type WaveErrors,
  type WaveValues,
  waveDefaults,
  waveInput,
} from './form';
import {
  countRegion,
  findOpenRollout,
  ROLLOUTS_KEY,
  rolloutsQuery,
  searchCustomers,
} from './queries';
import { WavesView } from './waves-view';

export function WavesPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const mayCreate = useMay('templates.read');
  const search = validateWavesSearch(useSearch({ strict: false }));
  return (
    <div data-care-page="care-page:waves" className="flex min-w-0 flex-col gap-4">
      <UpgradeTabs current="waves" />
      <StaffPage
        title={t('waves.title')}
        intro={t('waves.intro')}
        permission="upgrades.run"
        action={
          mayCreate
            ? {
                label: t('waves.new'),
                onSelect: () =>
                  void navigate({ to: '/upgrades/waves', search: { ...search, new: 1 } }),
              }
            : undefined
        }
      >
        <Waves />
      </StaffPage>
    </div>
  );
}

function Waves() {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();
  // The router hands on what the route's `validateSearch` dropped, so it is dropped here once more.
  const search = validateWavesSearch(useSearch({ strict: false }));
  const state = search.state ?? null;
  const mayTemplates = useMay('templates.read');
  const mayTenants = useMay('tenants.read');

  const list = useInfiniteQuery(rolloutsQuery(state));
  // A new upgrade moves the pages along: the same one can stand on two of them.
  const rollouts = [
    ...new Map(list.data?.pages.flatMap((page) => page.items).map((r) => [r.id, r])).values(),
  ];
  const templates = useQuery({ ...templatesQuery(), enabled: mayTemplates });
  const templateName = (id: string) =>
    templates.data?.templates.find((template) => template.id === id)?.name ?? id;
  const staffName = useStaffName(rollouts.map((rollout) => rollout.createdBy));

  // ---------- the form ----------
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<WaveValues>(() => waveDefaults());
  const [opened, setOpened] = useState<WaveValues>(values);
  const [errors, setErrors] = useState<WaveErrors>({});
  // Set from the first Save until it is refused: a second click sends nothing, also while the
  // drawer fades out.
  const sending = useRef(false);
  const alive = useAlive();

  const published = (templates.data?.templates ?? []).filter((x) => x.latestVersion !== null);
  // A template of the address that does not exist is no choice.
  const templateId = published.some((x) => x.id === values.templateId) ? values.templateId : '';
  const versions = useQuery({
    ...templateVersionsQuery(templateId),
    enabled: open && templateId !== '',
  });
  const numbers = versions.data?.versions.map((v) => v.version).sort((a, b) => b - a);
  const version =
    values.version === null
      ? (numbers?.[0] ?? null)
      : numbers?.includes(values.version)
        ? values.version
        : null;
  const plans = useQuery({
    ...plansQuery(),
    enabled: open && mayTenants && values.who === 'plans',
  });

  const sameStaff = useSameStaff(open);
  const create = useMutation({
    mutationFn: async (input: ReturnType<typeof waveInput>) => {
      await sameStaff();
      return api.rollouts.create(input);
    },
    onSuccess: async (rollout) => {
      void client.invalidateQueries({ queryKey: ROLLOUTS_KEY });
      // Whoever went to another page in the meantime stays there.
      if (!alive.current) return;
      // The address of the filled form leaves the history: Back does not open it again.
      await navigate({ to: '/upgrades/waves', search: state ? { state } : {}, replace: true });
      router.history.push(`/upgrades/waves/${encodeURIComponent(rollout.id)}`);
    },
    onError: (error) => {
      sending.current = false;
      if (errorCode(error) !== 'VALIDATION') return;
      const refused = serverErrors(issuesOf(error));
      setErrors(refused);
      // The version may have gone since the list was read.
      if (refused.version) void client.invalidateQueries({ queryKey: ['templates'] });
    },
  });
  const openAlready = create.error !== null && conflictReason(create.error) === 'rollout_open';
  const other = useQuery({
    queryKey: [...ROLLOUTS_KEY, 'open', create.variables?.templateId],
    queryFn: () => findOpenRollout(create.variables?.templateId ?? ''),
    enabled: openAlready,
  });

  const wanted = search.new === 1 && mayTemplates;
  const reset = create.reset;
  // Opened by an effect of its own turn: what has the focus now gets it back when the form closes.
  useEffect(() => {
    if (!wanted) {
      setOpen(false);
      return;
    }
    // Opened by its address: nothing has the focus, so the page's title takes it.
    if (document.activeElement === null || document.activeElement === document.body) {
      document.querySelector<HTMLElement>('[data-slot="page-title"]')?.focus();
    }
    const initial = waveDefaults(search.template ?? '', search.version ?? null);
    setValues(initial);
    setOpened(initial);
    setErrors({});
    sending.current = false;
    reset();
    setOpen(true);
  }, [wanted]);

  const submit = () => {
    // After Cancel the drawer is still drawn while it fades: `wanted` holds a click there.
    if (!wanted || sending.current) return;
    // What the role may not list cannot have been chosen.
    const sent = { ...values, templateId, who: mayTenants ? values.who : 'everybody' };
    const found = checkWaves(sent, version);
    setErrors(found);
    create.reset();
    if (Object.keys(found).length > 0 || version === null) return;
    sending.current = true;
    create.mutate(waveInput(sent, version));
  };

  const go = (next: WavesSearch) =>
    void navigate({ to: '/upgrades/waves', search: next, replace: true, resetScroll: false });

  const problem = openAlready ? (
    <>
      <p className="m-0">{t('waves.issue.rollout_open')}</p>
      {other.data ? (
        <a
          className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          href={`/upgrades/waves/${encodeURIComponent(other.data.id)}`}
          onClick={(event) => {
            const path = inAppHref(event);
            if (path === null) return;
            event.preventDefault();
            router.history.push(path);
          }}
        >
          {t('waves.openOne', {
            name: t('waves.name', {
              template: templateName(other.data.templateId),
              version: other.data.targetVersion,
            }),
            state: t(`waves.state.${other.data.state}`),
          })}
        </a>
      ) : null}
    </>
  ) : Object.keys(errors).length > 0 ? (
    t('pageParts.issue.check')
  ) : create.error === null ? null : errorCode(create.error) === 'VALIDATION' ? (
    // A refusal of nothing that the form draws: no field to point at.
    t('pageParts.issue.unknown')
  ) : (
    t(issueText('waves', create.error).problem ?? [])
  );

  return (
    <WavesView
      state={state}
      states={WAVE_STATES}
      onState={(next) => go(next ? { state: next } : {})}
      list={{
        data: list.data
          ? rollouts.map((rollout) => ({
              rollout,
              template: templateName(rollout.templateId),
              createdBy: staffName(rollout.createdBy),
              href: `/upgrades/waves/${encodeURIComponent(rollout.id)}`,
            }))
          : undefined,
        error: list.error,
        // A page that could not be added is said at its button.
        isError: list.isError && !list.isFetchNextPageError,
        refetch: list.refetch,
      }}
      more={
        list.hasNextPage
          ? {
              busy: list.isFetchingNextPage,
              failed: list.isFetchNextPageError,
              onLoad: () => void list.fetchNextPage(),
            }
          : null
      }
      onNew={mayTemplates ? () => go({ ...search, new: 1 }) : null}
      noTemplates={mayTemplates ? null : t('permissions.templates.read.label')}
      form={
        mayTemplates
          ? {
              open,
              values,
              onChange: (patch, ...fields) => {
                setValues((now) => ({ ...now, ...patch(now) }));
                setErrors((now) =>
                  Object.fromEntries(Object.entries(now).filter(([id]) => !fields.includes(id))),
                );
                if (!create.isPending && create.error !== null) create.reset();
              },
              errors,
              problem,
              busy: create.isPending,
              dirty: JSON.stringify(values) !== JSON.stringify(opened),
              onSubmit: submit,
              onClose: () => go(state ? { state } : {}),
              templates: {
                data: templates.data ? published : undefined,
                failed: templates.isError,
                retry: () => void templates.refetch(),
              },
              versions:
                templateId === ''
                  ? null
                  : {
                      data: numbers,
                      failed: versions.isError,
                      retry: () => void versions.refetch(),
                    },
              version,
              noCustomers: mayTenants ? null : t('permissions.tenants.read.label'),
              plans: {
                data: plans.data?.plans,
                failed: plans.isError,
                retry: () => void plans.refetch(),
              },
              countRegion,
              searchCustomers,
            }
          : null
      }
      onNavigate={(href) => router.history.push(href)}
    />
  );
}
