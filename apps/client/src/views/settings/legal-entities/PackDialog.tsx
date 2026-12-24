// The question before a country's rules are applied to a company or updated: what the API knows
// of the pack and of the country's usual values, and what applying does not change.
import { text, useTranslation } from '@erp/i18n';
import { MONEY_MUTATION } from '@erp/runtime';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@erp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, queryClient } from '../../../api';
import { timeZoneOptions } from '../parts/countries';
import { useReturnFocus } from '../parts/return-focus';
import { monthOptions } from './EntityDrawer';
import {
  applyErrorKey,
  PACK_STATUS_KEY,
  packDefaultsQuery,
  packListQuery,
  packStatusQuery,
} from './pack';
import type { LegalEntity } from './queries';

export function PackDialog({
  entity,
  kind,
  open,
  onClose,
  onApplied,
}: {
  entity: LegalEntity;
  kind: 'apply' | 'update';
  open: boolean;
  onClose: () => void;
  onApplied: (packName: string) => void;
}) {
  const { t, i18n } = useTranslation('money');
  const lang = i18n.language;
  const focus = useReturnFocus();
  const country = entity.country ?? '';
  const status = useQuery({ ...packStatusQuery(entity), enabled: open }, queryClient);
  const list = useQuery({ ...packListQuery(), enabled: open }, queryClient);
  const defaults = useQuery({ ...packDefaultsQuery(country), enabled: open }, queryClient);

  const pack = list.data?.packs.find((p) => p.id === status.data?.packId);
  const name = pack ? text(pack.name, lang) : (status.data?.packId ?? '');
  const version = status.data?.latestVersion;
  const loaded = status.data !== undefined && pack !== undefined && defaults.data !== undefined;
  const loadFailed = !loaded && (status.isError || list.isError || defaults.isError);
  // Read again after a conflict, there may be nothing left to do.
  const applicable = status.data?.status === 'not_applied' || status.data?.status === 'outdated';

  // The provider's client, as for every mutation of this page: the runtime watches it.
  const apply = useMutation({
    mutationKey: [MONEY_MUTATION, 'packs', 'apply'],
    mutationFn: (expectedVersion: number) =>
      api.money.packs.apply({ legalEntityId: entity.id, expectedVersion }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: PACK_STATUS_KEY });
      onApplied(name);
    },
    onError: () => queryClient.invalidateQueries({ queryKey: PACK_STATUS_KEY }),
  });
  const blocked = !loaded || apply.isPending;

  const regionName = (() => {
    try {
      return new Intl.DisplayNames(lang, { type: 'region' }).of(country) ?? country;
    } catch {
      return country;
    }
  })();

  function facts(): [string, string][] {
    const values = defaults.data;
    if (!values) return [];
    const rows: [string, string][] = [];
    if (values.currency !== null) {
      const names = new Intl.DisplayNames(lang, { type: 'currency' });
      rows.push([
        t('entities.fields.baseCurrency'),
        t('entities.currencyName', {
          name: names.of(values.currency) ?? values.currency,
          code: values.currency,
        }),
      ]);
    }
    const zone = values.timeZone;
    if (zone !== null) {
      const label = timeZoneOptions(lang, zone).find((o) => o.value === zone)?.label;
      rows.push([t('entities.fields.timeZone'), label ?? zone]);
    }
    const month = String(values.fiscalYearStartMonth);
    rows.push([
      t('entities.fields.fiscalYearStartMonth'),
      monthOptions(lang).find((o) => o.value === month)?.label ?? month,
    ]);
    const regime = pack?.regime;
    if (regime) {
      rows.push([t('pack.regime'), t(`pack.regimes.${regime}`, { defaultValue: regime })]);
    }
    return rows;
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent
        closeLabel={t('common:close')}
        // The shared dialog starts at the logical middle but shifts to the physical left.
        className="max-h-[90dvh] overflow-y-auto bg-card rtl:translate-x-1/2"
        {...focus}
      >
        {/* Room for the close button, which a long title would run into at phone width. */}
        <DialogHeader className="px-6 sm:ps-0">
          <DialogTitle>
            {t(kind === 'update' ? 'pack.updateTitle' : 'pack.applyTitle', { name: entity.name })}
          </DialogTitle>
          <DialogDescription>{t('pack.keeps')}</DialogDescription>
        </DialogHeader>
        {loadFailed ? (
          <div className="flex flex-col items-start gap-3">
            <Alert variant="destructive">
              <AlertDescription>{t('pack.readFailed')}</AlertDescription>
            </Alert>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void status.refetch();
                void list.refetch();
                void defaults.refetch();
              }}
            >
              {t('common:tryAgain')}
            </Button>
          </div>
        ) : loaded ? (
          <div className="flex flex-col gap-3 text-sm">
            <p className="font-bold">
              <bdi>{name}</bdi> · {t('pack.version', { version })}
            </p>
            <div className="flex flex-col gap-1.5">
              <h3 className="font-bold">{t('pack.usual', { country: regionName })}</h3>
              <dl className="flex flex-col gap-1.5">
                {facts().map(([label, value]) => (
                  <div key={label} className="flex flex-wrap justify-between gap-x-4">
                    <dt className="text-muted-foreground">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {t('common:loading')}
          </p>
        )}
        {apply.error ? (
          <Alert variant="destructive">
            <AlertDescription>{t(applyErrorKey(apply.error))}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('common:cancel')}
          </Button>
          {status.data === undefined || applicable ? (
            <Button
              type="button"
              aria-disabled={blocked || undefined}
              className="aria-disabled:opacity-50"
              onClick={() => {
                if (!blocked && status.data) apply.mutate(status.data.rowVersion);
              }}
            >
              {t(kind === 'update' ? 'pack.updateNow' : 'pack.apply')}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
