// The configuration tab of a tenant: the same `Builder` the tenant's own admin uses, on this
// tenant's draft, through `tenantConfig.*` of the staff API (./config-source.ts), and the rollback
// of the newest template upgrade. The preview of the builder shows no records of the tenant.
import type { Builder as BuilderComponent } from '@erp/builder';
import { useTranslation } from '@erp/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import { registry } from '../../blocks';
import { RollbackUpgrade } from '../../routes/upgrades/rollback';
import { tenantEditor } from './config-source';

type BuilderModule = { default: typeof BuilderComponent };

// The dynamic import keeps the builder out of the first load, as in the client app.
const LazyBuilder = lazy(
  async (): Promise<BuilderModule> => ({ default: (await import('@erp/builder')).Builder }),
);

export function ConfigurationTab({
  tenantId,
  canEdit,
  canUpgrade,
}: {
  tenantId: string;
  canEdit: boolean;
  canUpgrade: boolean;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const text = useRef(t);
  text.current = t;
  const editor = useMemo(
    () =>
      tenantEditor(tenantId, {
        recordsRefused: () => text.current('configTab.recordsRefused'),
        themeUploadRefused: () => text.current('configTab.themeUploadRefused'),
      }),
    [tenantId],
  );
  // What the overview shows (version, pins) follows what the builder wrote.
  useEffect(
    () => () => {
      void queryClient.invalidateQueries({ queryKey: ['tenants'] });
    },
    [queryClient],
  );

  return (
    <div className="flex flex-col gap-6" data-slot="configuration-tab">
      {canUpgrade ? <RollbackUpgrade tenantId={tenantId} canEdit={canEdit} /> : null}
      {canEdit ? (
        <Suspense fallback={<p className="text-sm text-muted-foreground">{t('common:loading')}</p>}>
          <LazyBuilder
            api={editor.api}
            registry={registry}
            source={editor.source}
            previewApi={editor.previewApi}
          />
        </Suspense>
      ) : (
        <p role="alert" className="text-sm text-destructive">
          {t('configTab.forbidden')}
        </p>
      )}
    </div>
  );
}
