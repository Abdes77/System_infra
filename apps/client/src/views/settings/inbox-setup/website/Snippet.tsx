// The line for the website with its title and colour, and what to look at when the chat does not
// connect. Title and colour are part of the line only: nothing here is stored.
import { useTranslation } from '@erp/i18n';
import { Input } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { type KeyboardEvent, useId, useState } from 'react';
import { queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import { CopyButton } from '../../email/common';
import type { Channel } from '../kinds';
import { Field } from '../parts/field';
import { AS_LOADED, inboxSettingsQuery } from '../parts/queries';
import { QueryState } from '../parts/query-state';
import { wwwTwin } from './origins';
import { firstColor, firstTitle, MAX_TITLE, snippetOf } from './snippet';

/** The sites the server holds for a chat. */
export const sitesOf = (channel: Channel | undefined): string[] => {
  const stored = channel?.settings.allowedOrigins;
  return Array.isArray(stored) ? stored.filter((site) => typeof site === 'string') : [];
};

/** Enter in these inputs would save, or close, the form around them. */
const keepOpen = (event: KeyboardEvent) => {
  if (event.key === 'Enter') event.preventDefault();
};

function Site({ origin, all }: { origin: string; all: readonly string[] }) {
  const { t } = useTranslation('channels');
  const twin = wwwTwin(origin);
  return (
    <li>
      <span dir="ltr" className="break-all">
        {origin}
      </span>
      {twin === null || all.includes(twin) ? null : (
        <span className="block">{t('website.help.notTwin', { site: twin })}</span>
      )}
    </li>
  );
}

export function Snippet({ channel, me }: { channel: Channel; me: PageMe }) {
  const { t } = useTranslation('channels');
  const base = useId();
  const settings = useQuery({ ...inboxSettingsQuery(), ...AS_LOADED }, queryClient);
  const [title, setTitle] = useState(() => firstTitle(me.tenant?.name ?? ''));
  const [color, setColor] = useState(firstColor);
  const sites = sitesOf(channel);
  return (
    <QueryState query={settings}>
      {({ origin }) => {
        const line = snippetOf({ origin, key: channel.externalId, title, color });
        return (
          <>
            <section aria-labelledby={`${base}-line`} className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <h3 id={`${base}-line`} className="m-0 text-sm font-semibold">
                  {t('website.snippet.title')}
                </h3>
                <p className="m-0 text-[13px] text-muted-foreground">{t('website.snippet.text')}</p>
              </div>
              <Field label={t('website.snippet.name')}>
                {(control) => (
                  <Input
                    {...control}
                    data-field="title"
                    dir="auto"
                    autoComplete="off"
                    maxLength={MAX_TITLE}
                    className="max-md:h-11"
                    value={title}
                    onKeyDown={keepOpen}
                    onChange={(event) => setTitle(event.target.value)}
                  />
                )}
              </Field>
              <Field label={t('website.snippet.color')} help={t('website.snippet.notStored')}>
                {(control) => (
                  <input
                    {...control}
                    data-field="color"
                    type="color"
                    className="h-9 w-16 cursor-pointer rounded-md border border-input bg-transparent p-1 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:h-11"
                    value={color}
                    onKeyDown={keepOpen}
                    onChange={(event) => setColor(event.target.value)}
                  />
                )}
              </Field>
              <div className="flex flex-col items-start gap-2 rounded-lg border bg-muted p-3">
                <code dir="ltr" data-slot="snippet" className="text-[13px] break-all">
                  {line}
                </code>
                {/* By its line: "Copied" said of one line must not stand beside another. */}
                <CopyButton key={line} text={line} label={t('website.snippet.copy')} />
              </div>
            </section>
            <section
              aria-labelledby={`${base}-help`}
              data-slot="snippet-help"
              className="flex flex-col gap-2 text-[13px] text-muted-foreground"
            >
              <h3 id={`${base}-help`} className="m-0 text-sm font-semibold text-foreground">
                {t('website.help.title')}
              </h3>
              {channel.status === 'active' ? null : (
                <p className="m-0">{t('website.help.notActive')}</p>
              )}
              {sites.length === 0 ? (
                <p className="m-0">{t('website.noSites')}</p>
              ) : (
                <>
                  <p className="m-0">{t('website.help.sites')}</p>
                  <ul className="m-0 ps-5">
                    {sites.map((site) => (
                      <Site key={site} origin={site} all={sites} />
                    ))}
                  </ul>
                </>
              )}
              <p className="m-0">{t('website.help.policy')}</p>
              <p dir="ltr" data-slot="policy-address" className="m-0 self-start break-all">
                {origin}
              </p>
              <p className="m-0">{t('website.help.files')}</p>
            </section>
          </>
        );
      }}
    </QueryState>
  );
}
