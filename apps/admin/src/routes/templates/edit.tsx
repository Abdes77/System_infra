// `/templates/<id>/edit`: the builder, on the draft of a template. It is the `Builder` the client
// app gives tenants, mounted with a `source`, an `api` and a `previewApi` of its own (./source.ts);
// the tenant API is never called. A publish here writes the draft as a new template version.
import type { Builder as BuilderComponent } from '@erp/builder';
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { lazy, Suspense, useEffect, useMemo, useRef } from 'react';
import { meQuery } from '../../api';
import { registry } from '../../blocks';
import { templateQuery } from './queries';
import { templateEditor } from './source';

type BuilderModule = { default: typeof BuilderComponent };

// The dynamic import keeps the builder out of the first load, as in the client app.
const LazyBuilder = lazy(
  async (): Promise<BuilderModule> => ({ default: (await import('@erp/builder')).Builder }),
);

export function EditPage({ templateId }: { templateId: string }) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const me = useQuery(meQuery());
  const template = useQuery(templateQuery(templateId));
  const text = useRef(t);
  text.current = t;
  const editor = useMemo(
    () =>
      templateEditor(templateId, {
        discardRefused: () => text.current('templatesPage.edit.discardRefused'),
        recordsRefused: () => text.current('templatesPage.edit.recordsRefused'),
        themeUploadRefused: () => text.current('templatesPage.edit.themeUploadRefused'),
      }),
    [templateId],
  );
  // What the library and the detail screen show follows what the builder wrote.
  useEffect(
    () => () => {
      void queryClient.invalidateQueries({ queryKey: ['templates'] });
    },
    [queryClient],
  );

  if (!me.data) return null;
  if (!me.data.permissions.includes('templates.write')) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('templatesPage.edit.forbidden')}
      </p>
    );
  }
  if (template.isError) {
    return (
      <section role="alert" className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">{t('templatesPage.notFound')}</h1>
        <Link to="/templates" className="underline">
          {t('templatesPage.back')}
        </Link>
      </section>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button asChild variant="link" className="px-0">
          <Link to="/templates/$templateId" params={{ templateId }}>
            {template.data?.name ?? t('templatesPage.back')}
          </Link>
        </Button>
        <h1 className="m-0 text-xl font-semibold">
          {t('templatesPage.edit.title', { name: template.data?.name ?? '' })}
        </h1>
      </div>
      <Suspense fallback={<p className="text-sm text-muted-foreground">{t('common:loading')}</p>}>
        <LazyBuilder
          api={editor.api}
          registry={registry}
          source={editor.source}
          previewApi={editor.previewApi}
          viewsNote={t('templatesPage.viewsNote')}
          assistTexts={{
            reads: t('templatesPage.assist.reads'),
            dailyLimit: t('templatesPage.assist.dailyLimit'),
          }}
        />
      </Suspense>
    </div>
  );
}
