// A page that ships with the app (design part 60, 4.7): its file is loaded when it is opened, its
// texts come from the catalog, and the `PageView` of every page draws it. Around it stand the way
// back and the row of its neighbours, which a page in the configuration cannot know.
import { BlockRuntimeContext, useBlockRuntime } from '@erp/blocks';
import { text, useTranslation } from '@erp/i18n';
import { Button, inAppHref, PageHeader } from '@erp/ui';
import { type ReactNode, use, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { RuntimeCtx, type RuntimeShared, useRuntime } from '../render/context.tsx';
import { DrawerHost } from '../render/DrawerHost.tsx';
import type { RouteParams } from '../render/location.ts';
import { ModalHost } from '../render/ModalHost.tsx';
import { PageView } from '../render/PageView.tsx';
import type { FilePages, StandardPages } from './file.ts';
import { drawnWith } from './key.ts';
import { openedNow, openStandard } from './opened.ts';

export interface StandardPageLink {
  label: string;
  href: string;
}

export interface StandardPageProps {
  /** The app's list of its pages. */
  pages: StandardPages;
  name: string;
  /** What the route gives; a name here is never read from the query. */
  params?: RouteParams;
  /** The way back to the page this one belongs to. */
  back?: StandardPageLink;
  /** The neighbouring pages the server answered for this person; `label` names the row. */
  links?: { label: string; items: readonly StandardPageLink[] };
}

/** A link of the app, 44 px high on a phone. */
function Way({ label, href }: StandardPageLink) {
  const { navigate } = useRuntime('StandardPage');
  return (
    <a
      href={href}
      className="inline-flex items-center underline max-md:min-h-11"
      onClick={(event) => {
        const to = inAppHref(event);
        if (to === null) return;
        event.preventDefault();
        navigate(to);
      }}
    >
      {label}
    </a>
  );
}

/**
 * What the pages of the file are drawn in: a runtime that knows them beside the company's pages and
 * says that they are ours. A drawer or dialog of the file is opened by a host of its own, which opens
 * no other page; one of the company stays with the app's host, outside of this.
 */
function Ours({ pages, children }: { pages: FilePages; children: ReactNode }) {
  const rt = useRuntime('StandardPage');
  const blocks = useBlockRuntime('StandardPage');
  // An id the company's own pages have opens theirs, in the app's host: never two at once.
  const own = useMemo(() => pages.filter(({ id }) => !rt.openable.has(id)), [pages, rt.openable]);
  const ids = useMemo(() => new Set(own.map(({ id }) => id)), [own]);
  const shared = useMemo<RuntimeShared>(
    () => ({
      ...rt,
      config: {
        ...rt.config,
        pages: [...rt.config.pages.filter(({ id }) => !ids.has(id)), ...own],
      },
      openable: new Set([...rt.openable, ...ids]),
      ours: true,
    }),
    [rt, own, ids],
  );
  const drawing = useMemo(() => ({ ...blocks, features: drawnWith(blocks.features) }), [blocks]);
  return (
    <RuntimeCtx.Provider value={shared}>
      <BlockRuntimeContext.Provider value={drawing}>
        {children}
        {/* Always here, though they mostly open nothing: a host notes what has the focus before it
            opens, to give it back. */}
        <DrawerHost only={ids} />
        <ModalHost only={ids} />
      </BlockRuntimeContext.Provider>
    </RuntimeCtx.Provider>
  );
}

function NotOpened({ retry }: { retry: () => Promise<unknown> }) {
  const { t } = useTranslation('modules');
  const [busy, setBusy] = useState(false);
  return (
    <section
      role="alert"
      data-slot="standard-page-failed"
      className="flex flex-col items-start gap-2"
    >
      <PageHeader title={t('page.failed')} />
      <Button
        type="button"
        variant="outline"
        className="max-md:min-h-11"
        // Not disabled: it would lose the focus.
        aria-disabled={busy}
        aria-busy={busy}
        onClick={async () => {
          if (busy) return;
          setBusy(true);
          await retry();
          setBusy(false);
        }}
      >
        {t('page.retry')}
      </Button>
    </section>
  );
}

function Coming({ title }: { title: string }) {
  const { t } = useTranslation('common');
  return (
    <section data-slot="standard-page-loading" aria-busy="true" className="flex flex-col gap-4">
      <PageHeader title={title} />
      <p role="status" className="text-sm text-muted-foreground">
        {t('loading')}
      </p>
    </section>
  );
}

/**
 * The page `name` of the app. Until its file is there it suspends, so that the pending view of the
 * route stands in its place; a page that cannot be opened says so and offers to try again.
 */
export function StandardPage({ pages, name, params, back, links }: StandardPageProps) {
  const { i18n } = useTranslation();
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const root = useRef<HTMLDivElement>(null);
  const retried = useRef(false);
  /** What is on screen: it stays while the page is opened in another language. */
  const last = useRef<{ name: string; pages: FilePages }>(undefined);
  const now = openedNow(pages, name, i18n);
  const before = last.current?.name === name ? last.current.pages : undefined;
  if ('wait' in now && !before) use(now.wait);
  const opened = 'opened' in now ? now.opened : before;
  const waits = !('opened' in now);

  useEffect(() => {
    if (!waits) return;
    let here = true;
    void openStandard(pages, name, i18n).then(() => {
      if (here) redraw();
    });
    return () => {
      here = false;
    };
  }, [waits, pages, name, i18n, i18n.language]);
  useEffect(() => {
    if (!opened) return;
    last.current = { name, pages: opened };
    if (!retried.current) return;
    retried.current = false;
    // "Try again" is gone, and the focus with it.
    const title = root.current?.querySelector('h1');
    if (!title || (document.activeElement && document.activeElement !== document.body)) return;
    title.tabIndex = -1;
    title.focus();
  }, [name, opened]);

  const retry = async () => {
    retried.current = true;
    await openStandard(pages, name, i18n);
    redraw();
  };
  return (
    <div ref={root} data-slot="standard-page" className="flex flex-col gap-4">
      {back ? (
        <p className="m-0 text-sm">
          <Way {...back} />
        </p>
      ) : null}
      {links?.items.length ? (
        <nav aria-label={links.label} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {links.items.map((link) => (
            <Way key={link.href} {...link} />
          ))}
        </nav>
      ) : null}
      {opened ? (
        <Ours pages={opened}>
          <PageView page={opened[0]} {...(params ? { params } : {})} />
        </Ours>
      ) : 'title' in now ? (
        <Coming title={text(now.title, i18n.language)} />
      ) : (
        <NotOpened retry={retry} />
      )}
    </div>
  );
}
