// The preset of module settings on a tenant's plan tab (TUI08, QU08.7): which one is in force (its
// plan's, or a named one from `overrides.get`) and, with `plans.write`, giving a named one or taking
// it back (`settingPresets.assign`). The names are asked when the box opens; only presets with at
// least one value are offered. The server keeps no version of this: the preset is read again before
// the change, so that one somebody else gave meanwhile is not written over.
import type { Overrides } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, errorCode, meQuery } from '../../api';
import { namedPresetsQuery } from '../../routes/setting-presets/queries';
import { ConfirmDialog, Field, issueKeys, issueText, REFUSALS } from '../page-parts';
import { useSameStaff } from '../same-staff';
import { overridesQuery } from './overrides-query';

const NS = 'planTab.preset';

/** `choice` '' is the preset of the plan. */
type Asked = {
  open: boolean;
  from: string;
  choice: string;
  problem?: string | undefined;
};

export function PresetSection({
  tenantId,
  data,
  canWrite,
}: {
  tenantId: string;
  data: Overrides;
  canWrite: boolean;
}) {
  const { t } = useTranslation('admin');
  const client = useQueryClient();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [said, setSaid] = useState('');
  const [stale, setStale] = useState(false);
  const assigned = data.settingPreset ?? '';
  const sameStaff = useSameStaff(asked?.open === true);
  const names = useQuery({ ...namedPresetsQuery(data.planKey), enabled: asked?.open === true });
  const plan = data.planName || data.planKey;

  const open = () => {
    setSaid('');
    setStale(false);
    setAsked({ open: true, from: assigned, choice: assigned });
  };

  const assign = async (q: Asked) => {
    setAsked({ ...q, problem: undefined });
    const preset = q.choice === '' ? null : q.choice;
    const refuse = (keys: string[] | null) =>
      setAsked({ ...q, problem: keys ? t(keys) : undefined });
    const reread = () => client.invalidateQueries({ queryKey: ['tenants'] });
    // Nothing is sent when this read fails: what it is refused for is then the answer.
    const before = await api.overrides.get({ tenantId }).catch((error: unknown) => ({ error }));
    if ('error' in before) {
      const issue = issueText(NS, before.error, []).problem;
      await reread();
      return refuse(issue);
    }
    const now = before.settingPreset ?? '';
    if (now !== q.from) {
      await reread();
      setAsked({ ...q, open: false });
      // The chosen one is in force already: an earlier try arrived without its answer.
      if (now === q.choice) setSaid(t('planTab.saved'));
      else setStale(true);
      return;
    }
    try {
      await sameStaff();
      await api.staff.settingPresets.assign({ tenantId, preset });
    } catch (error) {
      const code = errorCode(error);
      if (REFUSALS.has(code ?? '')) {
        if (code === 'FORBIDDEN') {
          void client.invalidateQueries({ queryKey: meQuery().queryKey });
        }
        const issue = issueText(NS, error, []).problem;
        await reread();
        return refuse(issue);
      }
      // No answer that says anything: the change may have arrived all the same.
      await client.cancelQueries({ queryKey: overridesQuery(tenantId).queryKey });
      const now = await client
        .fetchQuery({ ...overridesQuery(tenantId), staleTime: 0 })
        .catch(() => null);
      if (!now) return refuse(issueKeys(NS, 'unchecked'));
      if ((now.settingPreset ?? null) !== preset) return refuse(issueKeys(NS, 'unknown'));
    }
    // A read that is under way may be older than the change: it is dropped and asked again.
    await reread();
    setAsked({ ...q, open: false });
    setSaid(t('planTab.saved'));
  };

  // The one in force is offered also when its last value was removed since.
  const offered = [
    ...new Set([...(names.data ?? []), ...(asked?.from ? [asked.from] : [])]),
  ].sort();

  return (
    <section data-slot="tenant-preset" className="flex min-w-0 flex-col items-start gap-3">
      <h2 className="m-0 text-lg font-semibold">{t('planTab.preset.title')}</h2>
      <p className="m-0 break-words" data-slot="preset-current">
        {assigned === ''
          ? t('planTab.preset.ofPlan', { plan })
          : t('planTab.preset.ofName', { name: assigned })}
      </p>
      {canWrite ? (
        <Button type="button" variant="outline" onClick={open}>
          {t('planTab.preset.change')}
        </Button>
      ) : null}
      <p role="status" aria-live="polite" data-slot="preset-said" className="m-0 text-sm">
        {said}
      </p>
      {stale ? (
        <p role="alert" data-slot="preset-stale" className="m-0 text-sm text-destructive">
          {t('planTab.preset.issue.stale')}
        </p>
      ) : null}
      <ConfirmDialog
        open={asked?.open === true}
        title={t('planTab.preset.change')}
        text={t('planTab.preset.text')}
        confirm={t('planTab.preset.change')}
        problem={asked?.problem}
        confirmDisabled={!asked || !names.data || asked.choice === asked.from}
        onConfirm={() => (asked ? assign(asked) : undefined)}
        onClose={() => setAsked((q) => (q ? { ...q, open: false } : q))}
      >
        {names.data ? (
          <Field
            id="tenant-preset"
            label={t('planTab.preset.title')}
            help={names.data.length === 0 ? t('planTab.preset.none') : undefined}
          >
            {(control) => (
              <select
                {...control}
                className="h-9 w-full rounded-md border bg-transparent px-3 text-sm"
                value={asked?.choice ?? ''}
                onChange={(event) =>
                  setAsked((q) =>
                    q ? { ...q, choice: event.target.value, problem: undefined } : q,
                  )
                }
              >
                <option value="">{t('planTab.preset.planOption', { plan })}</option>
                {offered.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        ) : names.isError ? (
          <div className="flex flex-wrap items-center gap-3">
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('planTab.preset.namesFailed')}
            </p>
            <Button type="button" variant="outline" onClick={() => void names.refetch()}>
              {t('pageParts.retry')}
            </Button>
          </div>
        ) : (
          <p role="status" className="m-0 text-sm text-muted-foreground">
            {t('common:loading')}
          </p>
        )}
      </ConfirmDialog>
    </section>
  );
}
