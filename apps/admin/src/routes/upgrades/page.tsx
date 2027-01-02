// `/upgrades`: pick a template and a newer version, pick the tenants that run an older one, read
// the change list of each, then apply the upgrade to all of them. The tenants are upgraded one
// call after another so that the screen shows the progress and a result for each; a tenant that
// fails stops nobody. Needs the permission `upgrades.run`.
import type { UpgradeApplyResult, UpgradePlanResult } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Checkbox,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api, meQuery } from '../../api';
import { UpgradeTabs } from '../../views/care/upgrade-tabs';
import { templatesQuery, templateVersionsQuery } from '../templates/queries';
import { ChangeList } from './change-list';
import { candidatesQuery } from './queries';
import { UpgradeNotices } from './upgrade-notices';

const SELECT =
  'h-9 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** So many of the tenants that could not be read are named; of the rest only the number is said. */
const UNREAD_SHOWN = 20;

type Names = Record<string, { name: string; subdomain: string }>;

export function UpgradesPage() {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const me = useQuery(meQuery());
  const templates = useQuery(templatesQuery());
  const [templateId, setTemplateId] = useState('');
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [names, setNames] = useState<Names>({});
  const [plans, setPlans] = useState<UpgradePlanResult[] | null>(null);
  const [results, setResults] = useState<Record<string, UpgradeApplyResult>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState(false);

  const versions = useQuery({ ...templateVersionsQuery(templateId), enabled: templateId !== '' });
  const published = (versions.data?.versions ?? []).map((v) => v.version);
  // The newest version is the default target; a template without a version has none.
  useEffect(() => {
    if (published.length > 0 && !published.includes(version)) setVersion(Math.max(...published));
  }, [published, version]);
  const candidates = useQuery({
    ...candidatesQuery(templateId, version),
    enabled: templateId !== '' && version > 0,
  });
  const offered = candidates.data?.tenants ?? [];
  const unread = candidates.data?.unread ?? [];

  function reset(): void {
    setSelected([]);
    setPlans(null);
    setResults({});
    setProgress(null);
    setFailed(false);
  }

  const plan = useMutation({
    mutationFn: () => api.upgrades.plan({ tenantIds: selected, target: { templateId, version } }),
    onSuccess: (answer) => {
      setNames(Object.fromEntries(offered.map((o) => [o.id, o])));
      setResults({});
      setProgress(null);
      setFailed(false);
      setPlans(answer.results);
    },
    onError: () => setFailed(true),
  });

  const apply = useMutation({
    mutationFn: async (ids: string[]) => {
      setProgress({ done: 0, total: ids.length });
      const who = me.data?.staffId;
      for (const [index, tenantId] of ids.entries()) {
        // The loop outlives the page and a sign-out: it goes on only for the one who confirmed.
        const now = await api.staff.me().catch(() => undefined);
        if (!now || now.staffId !== who) {
          for (const left of ids.slice(index)) {
            setResults((all) => ({
              ...all,
              [left]: {
                tenantId: left,
                ok: false,
                code: 'ERROR',
                message: t('upgradesPage.failed'),
              },
            }));
          }
          setProgress({ done: ids.length, total: ids.length });
          return;
        }
        try {
          const answer = await api.upgrades.apply({
            tenantIds: [tenantId],
            target: { templateId, version },
          });
          const result = answer.results[0];
          if (result) setResults((all) => ({ ...all, [tenantId]: result }));
        } catch {
          setResults((all) => ({
            ...all,
            [tenantId]: { tenantId, ok: false, code: 'ERROR', message: t('upgradesPage.failed') },
          }));
        }
        setProgress({ done: index + 1, total: ids.length });
      }
    },
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['upgrades'] });
      await queryClient.invalidateQueries({ queryKey: ['tenants'] });
      await queryClient.invalidateQueries({ queryKey: ['templates'] });
    },
  });

  if (me.data && !me.data.permissions.includes('upgrades.run')) {
    return (
      <div className="flex flex-col gap-4">
        <UpgradeTabs current="single" />
        <h1 className="text-xl font-semibold">{t('upgrades')}</h1>
        <p role="alert" className="m-0 text-sm">
          {t('upgradesPage.notAllowed')}
        </p>
      </div>
    );
  }

  const ready = (plans ?? []).filter((p) => p.ok && p.issues.length === 0).map((p) => p.tenantId);
  const canEdit = me.data?.permissions.includes('config.edit') ?? false;
  const applying = apply.isPending;
  const finished = progress !== null && progress.done === progress.total && !applying;
  const toggle = (id: string, on: boolean) => {
    setSelected((list) => (on ? [...list, id] : list.filter((x) => x !== id)));
    setPlans(null);
  };
  const nameOf = (id: string) => names[id]?.name ?? id;

  return (
    <div className="flex flex-col gap-4">
      <UpgradeTabs current="single" />
      <h1 className="text-xl font-semibold">{t('upgrades')}</h1>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1 text-sm">
          {t('upgradesPage.template')}
          <select
            aria-label={t('upgradesPage.template')}
            className={SELECT}
            value={templateId}
            onChange={(e) => {
              setTemplateId(e.target.value);
              setVersion(0);
              reset();
            }}
          >
            <option value="">{t('upgradesPage.pickTemplate')}</option>
            {templates.data?.templates
              .filter((x) => x.latestVersion !== null)
              .map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name} ({x.key})
                </option>
              ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {t('upgradesPage.target')}
          <select
            aria-label={t('upgradesPage.target')}
            className={SELECT}
            value={version || ''}
            disabled={published.length === 0}
            onChange={(e) => {
              setVersion(Number(e.target.value));
              reset();
            }}
          >
            {[...published]
              .sort((a, b) => b - a)
              .map((v) => (
                <option key={v} value={v}>
                  {t('upgradesPage.versionN', { version: v })}
                </option>
              ))}
          </select>
        </label>
      </div>

      {versions.isError || candidates.isError ? (
        <p role="alert" data-slot="upgrade-failed" className="m-0 text-sm text-destructive">
          {t(versions.isError ? 'templatesPage.versionsFailed' : 'upgradesPage.tenantsFailed')}
        </p>
      ) : null}

      {templateId !== '' && version > 0 ? (
        <>
          <h2 className="m-0 text-lg font-semibold">{t('upgradesPage.tenants')}</h2>
          <Table data-slot="upgrade-tenants">
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    aria-label={t('upgradesPage.selectAll')}
                    checked={offered.length > 0 && selected.length === offered.length}
                    disabled={offered.length === 0 || applying}
                    onCheckedChange={(on) => {
                      setSelected(on === true ? offered.map((o) => o.id) : []);
                      setPlans(null);
                    }}
                  />
                </TableHead>
                <TableHead>{t('upgradesPage.tenant')}</TableHead>
                <TableHead>{t('upgradesPage.subdomain')}</TableHead>
                <TableHead>{t('upgradesPage.runs')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {offered.map((tenant) => (
                <TableRow key={tenant.id} data-tenant={tenant.subdomain}>
                  <TableCell>
                    <Checkbox
                      aria-label={t('upgradesPage.select', { name: tenant.name })}
                      checked={selected.includes(tenant.id)}
                      disabled={applying}
                      onCheckedChange={(on) => toggle(tenant.id, on === true)}
                    />
                  </TableCell>
                  <TableCell>{tenant.name}</TableCell>
                  <TableCell>{tenant.subdomain}</TableCell>
                  <TableCell>{t('upgradesPage.versionN', { version: tenant.version })}</TableCell>
                </TableRow>
              ))}
              {candidates.data && offered.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    {t(unread.length > 0 ? 'upgradesPage.noneRead' : 'upgradesPage.noTenants')}
                  </TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
          {unread.length > 0 ? (
            <div role="alert" data-slot="upgrade-unread" className="text-sm text-destructive">
              <p className="m-0">{t('upgradesPage.unread', { count: unread.length })}</p>
              <ul className="m-0 ps-5">
                {unread.slice(0, UNREAD_SHOWN).map((tenant) => (
                  <li key={tenant.id}>
                    {t('upgradesPage.unreadTenant', {
                      name: tenant.name,
                      subdomain: tenant.subdomain,
                    })}
                  </li>
                ))}
              </ul>
              {unread.length > UNREAD_SHOWN ? (
                <p className="m-0">
                  {t('upgradesPage.unreadMore', { count: unread.length - UNREAD_SHOWN })}
                </p>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={selected.length === 0 || plan.isPending || applying}
              onClick={() => plan.mutate()}
            >
              {t('upgradesPage.showChanges')}
            </Button>
            {failed ? (
              <p role="alert" className="m-0 text-sm text-destructive">
                {t('upgradesPage.planFailed')}
              </p>
            ) : null}
          </div>
        </>
      ) : null}

      {plans ? (
        <div className="flex flex-col gap-4" data-slot="upgrade-plans">
          <h2 className="m-0 text-lg font-semibold">{t('upgradesPage.changes')}</h2>
          {plans.map((p) => (
            <section
              key={p.tenantId}
              data-slot="upgrade-plan"
              data-tenant-name={nameOf(p.tenantId)}
              className="flex flex-col gap-2 rounded-md border p-3"
            >
              <h3 className="m-0 text-base font-semibold">
                {nameOf(p.tenantId)}
                {p.ok ? (
                  <span className="ms-2 text-sm font-normal text-muted-foreground">
                    {t('upgradesPage.fromTo', { from: p.from.version, to: p.to.version })}
                  </span>
                ) : null}
              </h3>
              {p.ok ? (
                <ChangeList plan={p} review={{ tenantId: p.tenantId, templateId, version }} />
              ) : (
                <p role="alert" className="m-0 text-sm text-destructive">
                  {t('upgradesPage.cannotPlan', { code: p.code })}
                </p>
              )}
              {results[p.tenantId] ? <Result result={results[p.tenantId]} /> : null}
              <Notices plan={p} result={results[p.tenantId]} canEdit={canEdit} />
            </section>
          ))}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              disabled={ready.length === 0 || applying || progress !== null}
              onClick={() => apply.mutate(ready)}
            >
              {t('upgradesPage.apply', { count: ready.length })}
            </Button>
            {progress ? (
              <p role="status" data-slot="upgrade-progress" className="m-0 text-sm">
                {finished
                  ? t('upgradesPage.finished', { done: progress.done, total: progress.total })
                  : t('upgradesPage.progress', { done: progress.done, total: progress.total })}
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** What the upgrade says of the tenant: before it, that of its plan; once made, its own. */
function Notices({
  plan,
  result,
  canEdit,
}: {
  plan: UpgradePlanResult;
  result: UpgradeApplyResult | undefined;
  canEdit: boolean;
}) {
  const from = result ?? plan;
  if (!from.ok || (!result && plan.ok && plan.issues.length > 0)) return null;
  return (
    <UpgradeNotices
      tenantId={plan.tenantId}
      notices={from.notices}
      about={result ? 'upgraded' : 'planned'}
      canEdit={canEdit}
    />
  );
}

function Result({ result }: { result: UpgradeApplyResult | undefined }) {
  const { t } = useTranslation('admin');
  if (!result) return null;
  return (
    <p
      role={result.ok ? 'status' : 'alert'}
      data-slot="upgrade-result"
      data-status={result.ok ? 'ok' : 'failed'}
      className={result.ok ? 'm-0 text-sm font-medium' : 'm-0 text-sm font-medium text-destructive'}
    >
      {result.ok
        ? t('upgradesPage.upgraded', { version: result.to.version, config: result.version })
        : t('upgradesPage.notUpgraded', { code: result.code, message: result.message })}
    </p>
  );
}
