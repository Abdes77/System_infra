// Where one company stands with the rules of its country, in its row or card. Each company reads
// its own state, so a read that fails shows in its row only.
import { text, useTranslation } from '@erp/i18n';
import { Badge, Button } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { queryClient } from '../../../api';
import { dayOf, packListQuery, packStatusQuery } from './pack';
import type { LegalEntity } from './queries';

export function PackState({
  entity,
  onApply,
  onChooseCountry,
}: {
  entity: LegalEntity;
  onApply: (kind: 'apply' | 'update') => void;
  onChooseCountry: () => void;
}) {
  const { t, i18n } = useTranslation('money');
  const lang = i18n.language;
  const status = useQuery(packStatusQuery(entity), queryClient);
  const list = useQuery({ ...packListQuery(), enabled: status.data?.applied != null }, queryClient);
  // A retry was pressed: the button stays while the state is read again, so it keeps the focus.
  const [retried, setRetried] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const reading = retried && status.isFetching;
  const failed = status.isError || (reading && status.data === undefined);

  useEffect(() => {
    if (!retried || status.isFetching || !status.isSuccess) return;
    setRetried(false);
    if (document.activeElement === null || document.activeElement === document.body)
      box.current?.focus();
  }, [retried, status.isFetching, status.isSuccess]);

  const data = status.data;
  const archived = entity.archivedAt !== null;
  const button = (label: string, onClick: () => void) => (
    // Keyed by its label: a button that was pressed must not live on as another one.
    <Button
      key={label}
      type="button"
      size="sm"
      variant="outline"
      aria-label={`${label}: ${entity.name}`}
      onClick={onClick}
    >
      {label}
    </Button>
  );
  const muted = (words: string) => <p className="text-[13px] text-muted-foreground">{words}</p>;

  function content() {
    if (failed)
      return (
        <>
          <p role="alert" className="text-[13px] text-destructive">
            {t('pack.readFailed')}
          </p>
          <Button
            key="retry"
            type="button"
            size="sm"
            variant="outline"
            aria-label={`${t('common:tryAgain')}: ${entity.name}`}
            aria-disabled={reading || undefined}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (reading) return;
              setRetried(true);
              void status.refetch();
            }}
          >
            {t('common:tryAgain')}
          </Button>
        </>
      );
    if (!data) return muted(t('common:loading'));
    if (data.status === 'no_pack') return muted(t('pack.noPack'));
    if (data.status === 'no_country')
      return archived ? muted(t('pack.noCountry')) : button(t('pack.noCountry'), onChooseCountry);
    const { applied, latestVersion, packId } = data;
    if (!applied)
      return (
        <>
          <Badge variant="outline">{t('pack.notApplied')}</Badge>
          {archived ? null : button(t('pack.apply'), () => onApply('apply'))}
        </>
      );
    const pack = list.data?.packs.find((p) => p.id === packId);
    const parts = Object.entries(applied.parts);
    const update = t('pack.update', { version: latestVersion });
    return (
      <>
        <p className="text-[13px] font-semibold">
          <bdi>{pack ? text(pack.name, lang) : packId}</bdi>
        </p>
        {muted(
          t('pack.applied', { version: applied.version, day: dayOf(applied.appliedAt, lang) }),
        )}
        {parts.length > 0
          ? muted(
              t('pack.parts', {
                parts: parts.map(([part, version]) => `${part} (${version})`).join(', '),
              }),
            )
          : null}
        {data.status !== 'outdated'
          ? null
          : archived
            ? muted(update)
            : button(update, () => onApply('update'))}
      </>
    );
  }

  return (
    <div
      ref={box}
      tabIndex={-1}
      data-slot="pack-state"
      className="flex flex-col items-start gap-1 outline-none"
    >
      {content()}
    </div>
  );
}
