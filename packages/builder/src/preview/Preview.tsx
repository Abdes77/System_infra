// The preview: the app drawn from the draft. The runtime gets the configuration and the data
// through an API client whose requests carry `x-config-preview: 1`, so the server gives this user
// the pages, navigation and views of the open draft, over records read with the published record
// types, fields and roles (a field only the draft has is drawn empty until it is published);
// everyone else keeps seeing the published version. The
// preview is read-only (the server refuses every record write) unless a holder of
// `config.publish` switches on "Live actions", which sends `x-config-preview: live` instead; the
// switch is off each time the preview opens (configuration.md §8.3). With the feature
// `builder.role_preview`, "View as" shows the app as the roles ticked: the client sends
// `x-config-preview-roles`, and the server answers with what those roles see within what the
// user may see, always read-only, so "Live actions" is off and disabled meanwhile.
import type { BlockRegistry } from '@erp/blocks';
import type { LocalizedText, ResolvedConfig, RoleAudience } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { AppRuntime, openablePages, type RuntimeApi } from '@erp/runtime';
import { InlineActions, Label, Switch, type ThemeColors, themeVariables } from '@erp/ui';
import { type CSSProperties, useCallback, useEffect, useId, useMemo, useState } from 'react';
import { RolePicker } from '../forms/RolePicker.tsx';
import { describeError } from '../store.ts';

/** The API client of the preview: the runtime's calls and the resolved configuration. */
export type PreviewApi = RuntimeApi & {
  config: { resolved(): Promise<{ version: number; config: ResolvedConfig }> };
};

/** What a preview client asks for: live actions, or the roles of "View as". */
export interface PreviewRequest {
  live?: boolean;
  roles?: readonly string[];
}
/** A role "View as" offers: one of the draft's roles. */
export interface PreviewRole {
  id: string;
  key: string;
  name: LocalizedText;
  /** A role for customers of the portal is marked in the picker. */
  audience?: RoleAudience | undefined;
}
/** The most roles "View as" shows the app as at once. */
export const VIEW_AS_MAX = 50;
/** The feature that offers "View as". */
export const ROLE_PREVIEW_FEATURE = 'builder.role_preview';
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
  /** The tenant's feature keys; "View as" needs `builder.role_preview`. */
  features?: readonly string[] | undefined;
  /** The draft's roles, offered by "View as". */
  roles?: readonly PreviewRole[] | undefined;
  /**
   * The colours of the theme of the preview stack (the draft's, for anyone who may preview). They
   * are set as variables on the preview's own element only, so the builder around it keeps the
   * published colours.
   */
  colors?: ThemeColors | undefined;
  /** What the banner says; by default that this is the draft. */
  banner?: string | undefined;
}

export function Preview({
  api,
  apiFor,
  canGoLive = false,
  registry,
  pageId,
  rev,
  features = [],
  roles = [],
  colors,
  banner,
}: PreviewProps) {
  const { t, i18n } = useTranslation('builder');
  const liveId = useId();
  const viewAsId = useId();
  // Off at first; the component is drawn anew each time the preview opens.
  const [live, setLive] = useState(false);
  // The ids of the roles ticked under "View as", in the order of `roles`.
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const offersViewAs =
    apiFor !== undefined && features.includes(ROLE_PREVIEW_FEATURE) && roles.length > 0;
  const viewing = offersViewAs ? roles.filter((r) => chosen.includes(r.id)) : [];
  const viewingKey = viewing.map((r) => r.id).join(',');
  const offersLive = canGoLive && apiFor !== undefined;
  const isLive = offersLive && live && viewing.length === 0;
  const client = useMemo(() => {
    if (apiFor && viewingKey) return apiFor({ roles: viewingKey.split(',') });
    return apiFor && isLive ? apiFor({ live: true }) : api;
  }, [api, apiFor, isLive, viewingKey]);
  const nameOf = (r: PreviewRole) => text(r.name, i18n.language) || r.key;
  const choose = (ids: readonly string[]) => {
    setLive(false);
    setChosen(ids);
  };
  const primary = colors?.primary;
  const accent = colors?.accent;
  const themeStyle = useMemo(
    () => themeVariables({ primary, accent }) as CSSProperties,
    [primary, accent],
  );
  const [config, setConfig] = useState<ResolvedConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [href, setHref] = useState(pageId ? `/p/${pageId}` : '/');
  // The roles the server answered as (configuration.md §8.3): a ticked role that is no live role
  // of the preview stack, such as one that exists only in the draft for a user who may not
  // publish, is ignored there. The mark names only the roles of the configuration that came
  // back; the others are named as not viewed, so the user's own view is never shown as a role's.
  const answered = config ? viewing.filter((r) => config.heldRoleIds.includes(r.id)) : [];
  const ignored = config ? viewing.filter((r) => !config.heldRoleIds.includes(r.id)) : [];

  // The runtime draws no page at `/`: without a page to open first it is the home page, or, when no
  // role names one, the first page that opens.
  const home = useMemo(() => {
    const first = config ? (config.homePageId ?? [...openablePages(config)][0]) : undefined;
    return first === undefined ? '/' : `/p/${first}`;
  }, [config]);

  /** The preview draws pages alone: a link to another address of the app leads nowhere here. */
  const openPage = useCallback((to: string) => {
    if (to === '/' || to.startsWith('/p/')) setHref(to);
  }, []);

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
        {banner ?? t('previewBanner')}
      </p>
      <div data-slot="preview-bar" className="flex flex-wrap items-center gap-3 text-sm">
        {isLive ? (
          <span data-slot="preview-live" className="font-medium text-destructive">
            {t('previewLiveMark')}
          </span>
        ) : (
          <span data-slot="preview-read-only" className="font-medium">
            {t('previewReadOnly')}
          </span>
        )}
        {answered.length > 0 ? (
          <span data-slot="preview-viewing-as" className="font-medium">
            {t('previewViewingAs', { roles: answered.map(nameOf).join(', ') })}
          </span>
        ) : null}
        {ignored.length > 0 ? (
          <span data-slot="preview-view-as-ignored" role="status" className="text-destructive">
            {t('previewViewAsIgnored', { roles: ignored.map(nameOf).join(', ') })}
          </span>
        ) : null}
        {offersLive ? (
          <span className="ms-auto flex items-center gap-2">
            <Switch
              id={liveId}
              checked={isLive}
              disabled={viewing.length > 0}
              onCheckedChange={(on) => setLive(on === true)}
            />
            <Label htmlFor={liveId}>{t('previewLive')}</Label>
          </span>
        ) : null}
      </div>
      {offersViewAs ? (
        <div data-slot="preview-view-as" className="flex min-w-0 flex-col gap-1 text-sm">
          <RolePicker
            label={t('previewViewAs')}
            roles={roles}
            value={chosen}
            max={VIEW_AS_MAX}
            describedBy={`${viewAsId}-hint`}
            onChange={choose}
          />
          <span id={`${viewAsId}-hint`} className="text-muted-foreground">
            {t('previewViewAsHint')}
          </span>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {t('previewFailed')} {error}
        </p>
      ) : config ? (
        <div
          data-slot="preview-page"
          data-preview-rev={rev}
          data-preview-live={isLive}
          data-preview-roles={viewingKey}
          style={themeStyle}
        >
          <InlineActions>
            <AppRuntime
              key={`${rev}:${viewingKey ? `roles:${viewingKey}` : isLive ? 'live' : 'read-only'}`}
              config={config}
              registry={registry}
              api={client}
              location={href === '/' ? home : href}
              navigate={openPage}
              building={viewing.length === 0}
            />
          </InlineActions>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('previewLoading')}</p>
      )}
    </div>
  );
}
