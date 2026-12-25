// `/design`: the platform's default design pack (owner's mockup 27,
// autobuild/designs/vanyre/mockups/DesignAdmin.dc.html). Every built-in pack as a card with a
// picture of it, five of its colours, its mode and its navigation; the platform default is marked,
// and a staff member holding `design.manage` makes another pack the default with its button. The
// default is what every workspace shows unless it chooses its own (`design.platformGet`,
// `design.platformSet`). A change applies at once to this app too, without a reload: the answer
// replaces the key `Root` reads (`platformDesignQuery`).
import type { PlatformDesign } from '@erp/api-contract-admin';
import { designPack } from '@erp/config/design';
import { useTranslation } from '@erp/i18n';
import { Badge, Button, cn, DesignPreview, DesignSwatches } from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api, meQuery } from '../../api';
import { platformDesignQuery } from '../../design';
import { sameSession } from '../../staff-session';

export const platformGetQuery = () => ({
  queryKey: ['platformDesignSettings'] as const,
  queryFn: () => api.design.platformGet(),
});

export function DesignPage() {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const me = useQuery(meQuery());
  const current = useQuery(platformGetQuery());
  const [failed, setFailed] = useState(false);
  const canSet = me.data?.permissions.includes('design.manage') ?? false;
  const set = useMutation({
    mutationFn: (pack: string) => api.design.platformSet({ pack }),
    onMutate: sameSession,
    onSuccess: (answer: PlatformDesign, _pack, isMine) => {
      setFailed(false);
      if (isMine()) queryClient.setQueryData(platformGetQuery().queryKey, answer);
      queryClient.setQueryData(platformDesignQuery().queryKey, answer.pack);
    },
    onError: () => setFailed(true),
  });

  return (
    <div className="flex flex-col gap-6" data-slot="design-page">
      <div className="flex flex-col gap-0.5">
        <h1 className="m-0 text-2xl font-bold">{t('designPage.title')}</h1>
        <p className="m-0 text-sm text-muted-foreground">{t('designPage.intro')}</p>
      </div>
      {current.isError ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('designPage.failed')}
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('designPage.saveFailed')}
        </p>
      ) : null}
      {current.isPending ? <span role="status">{t('common:loading')}</span> : null}
      {current.data ? (
        <div className="flex flex-wrap items-stretch gap-5">
          {current.data.packs.map(({ key, nameKey }) => {
            const pack = designPack(key);
            if (!pack) return null;
            const isDefault = key === current.data.pack;
            return (
              <article
                key={key}
                data-pack={key}
                data-default={isDefault}
                aria-labelledby={`pack-${key}`}
                className={cn(
                  'flex min-w-0 flex-[1_1_300px] flex-col gap-3.5 rounded-xl bg-card p-4 text-card-foreground',
                  isDefault ? 'border-2 border-primary' : 'm-px border border-border',
                )}
              >
                <DesignPreview
                  colors={pack.colors[pack.appearance]}
                  layout={pack.layout}
                  className="h-30"
                />
                <div className="flex items-center justify-between gap-2">
                  <h2 id={`pack-${key}`} className="m-0 text-base font-bold">
                    {t(nameKey)}
                  </h2>
                  {isDefault ? <Badge>{t('designPage.default')}</Badge> : null}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <DesignSwatches colors={pack.colors[pack.appearance]} />
                  <div className="flex gap-1.5">
                    <Badge variant="secondary">{t(`designPage.mode.${pack.appearance}`)}</Badge>
                    <Badge variant="secondary">{t(`designPage.layout.${pack.layout}`)}</Badge>
                  </div>
                </div>
                <div className="mt-auto flex justify-end">
                  <Button
                    variant="outline"
                    aria-describedby={canSet ? undefined : 'design-read-only'}
                    disabled={isDefault || !canSet || set.isPending}
                    onClick={() => set.mutate(key)}
                  >
                    {isDefault ? t('designPage.default') : t('designPage.makeDefault')}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
      {canSet ? null : (
        <p id="design-read-only" className="m-0 text-sm text-muted-foreground">
          {t('designPage.readOnly')}
        </p>
      )}
    </div>
  );
}
