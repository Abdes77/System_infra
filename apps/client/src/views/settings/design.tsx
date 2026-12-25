// `/settings/design`: the workspace's design (owner's mockup 28,
// autobuild/designs/vanyre/mockups/DesignClient.dc.html). One card per choice, with a picture of
// it: "Platform default" (the pack staff set for every workspace, named), then every built-in
// pack; below, the mode: the design's own, light or dark. For a user who holds `customize` in a
// workspace with the feature `design.packs`; everyone else gets the not-found page. A change is one
// `design.settingsSet`; the branding is then read again, so every open page of the workspace
// switches in place at its next read and this one at once.
import { designPack } from '@erp/config/design';
import { useTranslation } from '@erp/i18n';
import { ownCache } from '@erp/runtime';
import { Alert, AlertDescription, cn, DesignPreview } from '@erp/ui';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { api, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';

type Mode = 'light' | 'dark';
type Settings = Awaited<ReturnType<typeof api.design.settingsGet>>;

const VIEW_KEY = ['settings-design'] as const;
const viewQuery = () => ({ queryKey: VIEW_KEY, queryFn: () => api.design.settingsGet() });

const mayOpen = (me: PageMe | undefined) =>
  me?.features.includes('design.packs') === true && me.grants.customize === true;

/** One choice: `null` is the platform default. */
function Choice({
  value,
  checked,
  busy,
  title,
  detail,
  packKey,
  onChoose,
}: {
  value: string | null;
  checked: boolean;
  /** A save is running: the choice stays focusable and the page ignores it. */
  busy: boolean;
  title: string;
  detail: string;
  packKey: string;
  onChoose: () => void;
}) {
  const pack = designPack(packKey);
  const id = `design-${value ?? 'platform'}`;
  return (
    <label
      htmlFor={id}
      data-choice={value ?? 'platform'}
      data-checked={checked}
      className={cn(
        'flex min-w-0 flex-[1_1_220px] cursor-pointer flex-col gap-3 rounded-xl bg-card p-3.5 text-card-foreground has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
        checked ? 'border-2 border-primary' : 'm-px border border-border',
      )}
    >
      {pack ? <DesignPreview colors={pack.colors[pack.appearance]} layout={pack.layout} /> : null}
      <span className="flex items-start gap-2.5">
        <input
          id={id}
          type="radio"
          name="design-pack"
          className="mt-0.5 size-4 shrink-0 accent-primary"
          checked={checked}
          aria-disabled={busy || undefined}
          onChange={onChoose}
        />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-[15px] font-bold">{title}</span>
          <span className="text-[13px] leading-snug text-muted-foreground">{detail}</span>
        </span>
      </span>
    </label>
  );
}

export function DesignSettingsPage() {
  const { t } = useTranslation('shell');
  const me = useQuery(meQuery());
  const allowed = mayOpen(me.data);
  // The shell's page runtime has a query client of its own: read from the app's client, where the
  // loader put the answer.
  const view = useQuery({ ...viewQuery(), enabled: allowed }, queryClient);
  const [busy, setBusy] = useState(false);
  // The choice being saved, shown at once; the answer (or a failure) replaces it.
  const [shown, setShown] = useState<{ pack: string | null; mode: Mode | null } | null>(null);
  const [note, setNote] = useState<'saved' | 'saveFailed' | null>(null);

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  async function save(next: { pack: string | null; mode?: Mode | null }): Promise<void> {
    // A save at a time; the controls stay focusable meanwhile (a disabled control loses focus).
    if (busy || !view.data) return;
    setBusy(true);
    setShown({
      pack: next.pack,
      mode: next.mode === undefined ? view.data.mode : next.mode,
    });
    setNote(null);
    // An answer that comes after somebody else signed in is not theirs.
    const cache = ownCache(queryClient);
    try {
      const answer: Settings = await api.design.settingsSet(next);
      cache.setQueryData(VIEW_KEY, answer);
      setNote('saved');
    } catch {
      setNote('saveFailed');
    } finally {
      // The branding names the pack and the mode the workspace shows: read it again.
      setShown(null);
      await queryClient.invalidateQueries({ queryKey: ['branding'] });
      setBusy(false);
    }
  }

  const data = view.data;
  const pack = shown ? shown.pack : (data?.pack ?? null);
  const mode = shown ? shown.mode : (data?.mode ?? null);
  const describe = (key: string) => {
    const pack = designPack(key);
    return pack
      ? `${t(`design.mode.${pack.appearance}`)} · ${t(`design.layout.${pack.layout}`)}`
      : '';
  };
  const nameOf = (key: string) => {
    const entry = data?.packs.find((p) => p.key === key);
    return entry ? t(`common:design.packs.${entry.key}`, { defaultValue: entry.key }) : key;
  };

  return (
    <section className="flex flex-col gap-6" aria-labelledby="design-title">
      <div className="flex flex-col gap-0.5">
        <h1 id="design-title" className="m-0 text-2xl font-bold">
          {t('design.title')}
        </h1>
        <p className="m-0 text-sm text-muted-foreground">{t('design.intro')}</p>
      </div>
      {view.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t('design.loadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {view.isPending && !view.isError ? (
        <p className="text-sm text-muted-foreground">{t('design.loading')}</p>
      ) : null}
      <p
        role="status"
        data-slot="design-note"
        className="m-0 min-h-5 text-sm text-muted-foreground"
      >
        {note ? t(`design.${note}`) : ''}
      </p>
      {data ? (
        <>
          <section className="flex flex-col gap-3" aria-labelledby="design-packs-title">
            <h2 id="design-packs-title" className="m-0 text-base font-bold">
              {t('design.packsTitle')}
            </h2>
            <div
              role="radiogroup"
              aria-labelledby="design-packs-title"
              className="flex flex-wrap gap-4"
            >
              <Choice
                value={null}
                checked={pack === null}
                busy={busy}
                title={t('design.platform')}
                detail={t('design.platformHelp', {
                  brand: t('common:brand'),
                  pack: nameOf(data.platform),
                })}
                packKey={data.platform}
                onChoose={() => void save({ pack: null })}
              />
              {data.packs.map((p) => (
                <Choice
                  key={p.key}
                  value={p.key}
                  checked={pack === p.key}
                  busy={busy}
                  title={nameOf(p.key)}
                  detail={describe(p.key)}
                  packKey={p.key}
                  onChoose={() => void save({ pack: p.key })}
                />
              ))}
            </div>
          </section>
          <section className="flex flex-col gap-3" aria-labelledby="design-mode-title">
            <div className="flex flex-col gap-0.5">
              <h2 id="design-mode-title" className="m-0 text-base font-bold">
                {t('design.modeTitle')}
              </h2>
              <p id="design-mode-help" className="m-0 text-[13px] text-muted-foreground">
                {t('design.modeHelp')}
              </p>
            </div>
            <fieldset
              aria-labelledby="design-mode-title"
              aria-describedby="design-mode-help"
              data-slot="design-mode"
              className="m-0 flex h-9 min-w-0 gap-0.5 self-start rounded-lg border-0 bg-muted p-1"
            >
              {([null, 'light', 'dark'] as const).map((choice) => {
                const on = mode === choice;
                return (
                  <button
                    key={choice ?? 'own'}
                    type="button"
                    data-mode={choice ?? 'own'}
                    aria-pressed={on}
                    aria-disabled={busy || undefined}
                    onClick={() => {
                      if (!on) void save({ pack, mode: choice });
                    }}
                    className={cn(
                      'h-7 rounded-md px-3.5 text-[13px] font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-disabled:opacity-50',
                      on ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground',
                    )}
                  >
                    {t(`design.modeChoice.${choice ?? 'own'}`)}
                  </button>
                );
              })}
            </fieldset>
          </section>
        </>
      ) : null}
    </section>
  );
}

/** Loads the page's settings before it shows, for a user the page lets in (`screens/`). */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!mayOpen(me)) return;
  await loadFresh(VIEW_KEY, () => client.prefetchQuery(viewQuery()));
}

/** The page's loading text, as the route's pending view. */
export function DesignSettingsPending() {
  const { t } = useTranslation('shell');
  return <p className="text-sm text-muted-foreground">{t('design.loading')}</p>;
}
