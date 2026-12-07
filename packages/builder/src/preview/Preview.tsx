// The preview: the app drawn from the draft. The runtime gets the configuration and the data
// through an API client whose requests carry `x-config-preview: 1`, so the server answers from
// the open draft for this user only; everyone else keeps seeing the published version.
import type { BlockRegistry } from '@erp/blocks';
import type { ResolvedConfig } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { AppRuntime, type RuntimeApi } from '@erp/runtime';
import { useEffect, useState } from 'react';
import { describeError } from '../store.ts';

/** The API client of the preview: the runtime's calls and the resolved configuration. */
export type PreviewApi = RuntimeApi & {
  config: { resolved(): Promise<{ version: number; config: ResolvedConfig }> };
};

export interface PreviewProps {
  api: PreviewApi;
  registry: BlockRegistry;
  /** The page to open first. */
  pageId: string | null;
  /** The draft's revision; a new one draws the preview again. */
  rev: number;
}

export function Preview({ api, registry, pageId, rev }: PreviewProps) {
  const { t } = useTranslation('builder');
  const [config, setConfig] = useState<ResolvedConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [href, setHref] = useState(pageId ? `/p/${pageId}` : '/');

  useEffect(() => {
    let current = true;
    setConfig(null);
    setError(null);
    api.config
      .resolved()
      .then((r) => current && setConfig(r.config))
      .catch((e) => current && setError(describeError(e)));
    return () => {
      current = false;
    };
  }, [api, rev]);

  return (
    <div data-slot="preview" className="flex flex-col gap-3">
      <p
        role="status"
        data-slot="preview-banner"
        className="m-0 rounded-md border border-ring bg-accent px-3 py-2 text-sm"
      >
        {t('previewBanner')}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t('previewFailed')} {error}
        </p>
      ) : config ? (
        <div data-slot="preview-page" data-preview-rev={rev}>
          <AppRuntime
            key={rev}
            config={config}
            registry={registry}
            api={api}
            location={href}
            navigate={setHref}
          />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('previewLoading')}</p>
      )}
    </div>
  );
}
