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
import { ENTITIES_KEY, type LegalEntity } from './queries';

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
  const status = useQuery({ ...packStatusQuery(entity), enabled: open }, queryClient);
  // The country the state was read for: what applying uses, also when the list is behind.
  const country = (status.data ? status.data.country : entity.country) ?? '';
  const list = useQuery({ ...packListQuery(), enabled: open }, queryClient);
  const defaults = useQuery(
    { ...packDefaultsQuery(country), enabled: open && country !== '' },
    queryClient,
  );

  const pack = list.data?.packs.find((p) => p.id === status.data?.packId);
  const name = pack ? text(pack.name, lang) : (status.data?.packId ?? '');
  const version = status.data?.latestVersion;
  // The country was changed or taken away meanwhile: there is nothing to apply.
  const without = status.data?.packId === null;
  const loaded =
    status.data !== undefined && !without && list.data !== undefined && defaults.data !== undefined;
  const loadFailed = !loaded && !without && (status.isError || list.isError || defaults.isError);
  // Read again after a conflict, there may be nothing left to do.
  const applicable = status.data?.status === 'not_applied' || status.data?.status === 'outdated';

  // The companies too: a refusal can mean that the list shows an older country.
  const readAgain = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: PACK_STATUS_KEY }),
      queryClient.invalidateQueries({ queryKey: ENTITIES_KEY }),
    ]);

  // The provider's client, as for every mutation of this page: the runtime watches it.
  const apply = useMutation({
    mutationKey: [MONEY_MUTATION, 'packs', 'apply'],
    mutationFn: (expectedVersion: number) =>
      api.money.packs.apply({ legalEntityId: entity.id, expectedVersion }),
    onSuccess: async () => {
      await readAgain();
      onApplied(name);
    },
    onError: readAgain,
  });
  const blocked = !loaded || apply.isPending;

  /** Not while it is applied: the answer would then be told to nobody, or close the next dialog. */
  function close() {
    if (!apply.isPending) onClose();
  }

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
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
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
        ) : without ? (
          // A refused apply says it below.
          apply.error ? null : (
            <p className="text-sm text-muted-foreground">
              {t(country === '' ? 'pack.noCountry' : 'pack.noPack')}
            </p>
          )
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
          <Button
            type="button"
            variant="outline"
            aria-disabled={apply.isPending || undefined}
            className="aria-disabled:opacity-50"
            onClick={close}
          >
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
