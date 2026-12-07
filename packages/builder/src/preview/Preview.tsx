// The preview: the app drawn from the draft. The runtime gets the configuration and the data
// through an API client whose requests carry `x-config-preview: 1`, so the server answers from
// the open draft for this user only; everyone else keeps seeing the published version. The
// preview is read-only (the server refuses every record write) unless a holder of
// `config.publish` switches on "Live actions", which sends `x-config-preview: live` instead; the
// switch is off each time the preview opens (configuration.md §8.3).
import type { BlockRegistry } from '@erp/blocks';
import type { ResolvedConfig } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { AppRuntime, type RuntimeApi } from '@erp/runtime';
import { Label, Switch } from '@erp/ui';
import { useEffect, useId, useState } from 'react';
import { describeError } from '../store.ts';

/** The API client of the preview: the runtime's calls and the resolved configuration. */
export type PreviewApi = RuntimeApi & {
  config: { resolved(): Promise<{ version: number; config: ResolvedConfig }> };
};

/** What a preview client asks for: live actions; `roles` is for "View as" (T04S04). */
export interface PreviewRequest {
  live?: boolean;
  roles?: readonly string[];
}
/** Gives the preview client of a request; the same client for the same request. */
export type PreviewApiFor = (request: PreviewRequest) => PreviewApi;

export interface PreviewProps {
  /** The read-only preview client. */
  api: PreviewApi;
  /** The clients of the other kinds of preview; without it there are no live actions. */
  apiFor?: PreviewApiFor | undefined;
  /** Whether the user may switch on live actions (`config.publish`). */
  canGoLive?: boolean;
  registry: BlockRegistry;
  /** The page to open first. */
  pageId: string | null;
  /** The draft's revision; a new one draws the preview again. */
  rev: number;
}

export function Preview({ api, apiFor, canGoLive = false, registry, pageId, rev }: PreviewProps) {
  const { t } = useTranslation('builder');
  const liveId = useId();
  // Off at first; the component is drawn anew each time the preview opens.
  const [live, setLive] = useState(false);
  const offersLive = canGoLive && apiFor !== undefined;
  const client = offersLive && live ? apiFor({ live: true }) : api;
  const [config, setConfig] = useState<ResolvedConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [href, setHref] = useState(pageId ? `/p/${pageId}` : '/');

  useEffect(() => {
    let current = true;
    setConfig(null);
    setError(null);
    client.config
      .resolved()
      .then((r) => current && setConfig(r.config))
      .catch((e) => current && setError(describeError(e)));
    return () => {
      current = false;
    };
  }, [client, rev]);

  return (
    <div data-slot="preview" className="flex flex-col gap-3">
      <p
        role="status"
        data-slot="preview-banner"
        className="m-0 rounded-md border border-ring bg-accent px-3 py-2 text-sm"
      >
        {t('previewBanner')}
      </p>
      <div data-slot="preview-bar" className="flex flex-wrap items-center gap-3 text-sm">
        {live && offersLive ? (
          <span data-slot="preview-live" className="font-medium text-destructive">
            {t('previewLiveMark')}
          </span>
        ) : (
          <span data-slot="preview-read-only" className="font-medium">
            {t('previewReadOnly')}
          </span>
        )}
        {offersLive ? (
          <span className="ms-auto flex items-center gap-2">
            <Switch id={liveId} checked={live} onCheckedChange={(on) => setLive(on === true)} />
            <Label htmlFor={liveId}>{t('previewLive')}</Label>
          </span>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t('previewFailed')} {error}
        </p>
      ) : config ? (
        <div data-slot="preview-page" data-preview-rev={rev} data-preview-live={live && offersLive}>
          <AppRuntime
            key={`${rev}:${client === api ? 'read-only' : 'live'}`}
            config={config}
            registry={registry}
            api={client}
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
