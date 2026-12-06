// `/builder`: the builder, loaded as its own chunk and only for a user who may use it: the
// feature `builder` is on for the workspace and the user holds `customize` (`me.get`).
import type { Builder as BuilderComponent } from '@erp/builder';
import { useTranslation } from '@erp/i18n';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense } from 'react';
import { api, meQuery, previewApi } from '../api';
import { NotFound } from './not-found';
import { registry } from './shell';

type BuilderModule = { default: typeof BuilderComponent };

// The dynamic import is what keeps the builder out of the first load.
const LazyBuilder = lazy(
  async (): Promise<BuilderModule> => ({ default: (await import('@erp/builder')).Builder }),
);

export function BuilderPage() {
  const { t } = useTranslation('builder');
  const me = useQuery(meQuery());
  if (!me.data) return null;
  if (!me.data.features.includes('builder') || me.data.grants.customize !== true) {
    return <NotFound />;
  }
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">{t('loading')}</p>}>
      <LazyBuilder api={api} registry={registry} previewApi={previewApi} />
    </Suspense>
  );
}
