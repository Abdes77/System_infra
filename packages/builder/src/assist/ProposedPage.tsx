// The proposed page in the builder's own preview, read-only: which one, who opens it, and what is
// not shown. What may be drawn is decided by the server's answer for this person and the server's
// check of every record (`resolveProposed`, proposed-api.ts); nothing here works out a right.
import { type LiveObject, type ResolvedConfig, resolveProposed } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { openablePages } from '@erp/runtime';
import { Label } from '@erp/ui';
import { useId, useMemo, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { selectClass } from '../forms/parts.tsx';
import { Preview } from '../preview/Preview.tsx';
import { themeColorsOf } from '../theme-editor/model.ts';
import type { OpenProposal } from './AssistPanel.tsx';
import type { ProposedChange } from './changes.ts';
import { type Entry, liveObjects, nameOf } from './objects.ts';
import { useSentence } from './parts.tsx';
import { isOpened, proposedApi, proposedPages, withUnread } from './proposed-api.ts';

export interface ProposedPageProps {
  open: OpenProposal;
  changes: readonly ProposedChange[];
  /** Who asked, and so reads the page. */
  userId: string | null;
  /** The draft may hold the proposal by now: the banner must not say that it does not. */
  unsure: boolean;
}

/** What the answer for a page said. */
interface Seen {
  /** The page is not among those the person sees. */
  hidden: boolean;
  /** The person's preview has the fields and views as they are published. */
  published: boolean;
  /** The record types the proposal adds that the person may not read: nothing of them is drawn. */
  unread: readonly string[];
}

export function ProposedPage({ open, changes, userId, unsure }: ProposedPageProps) {
  const { t, i18n } = useTranslation('builder');
  const { previewApi, registry, features } = useBuilder();
  const sentence = useSentence();
  const ids = useId();
  const { proposal, base } = open;
  const { objects, pages, colors } = useMemo(() => {
    const after = liveObjects(base.layers, proposal.doc as OpenProposal['base']['doc']);
    return {
      objects: after,
      pages: proposedPages(changes, after),
      colors: themeColorsOf([...after.values()] as unknown as LiveObject[]),
    };
  }, [base, proposal, changes]);
  const [chosen, setChosen] = useState<string | null>(null);
  const page = pages.find((p) => p.id === chosen) ?? pages[0];
  const pageId = page?.id ?? null;
  const [seen, setSeen] = useState<Record<string, Seen>>({});
  const at = pageId ?? '';

  const client = useMemo(() => {
    if (!previewApi) return undefined;
    return proposedApi(previewApi, async (): Promise<ResolvedConfig> => {
      const { config: drawn } = await previewApi.config.resolved();
      const config = resolveProposed({
        drawn,
        layers: base.layers,
        doc: base.doc,
        proposed: proposal.doc as OpenProposal['base']['doc'],
        features,
        user: { id: userId },
        ...(pageId ? { openPageId: pageId } : {}),
      });
      const hidden = pageId
        ? !config.pages.some((p) => p.id === pageId)
        : openablePages(config).size === 0;
      const published = !config.grants['config.publish'];
      const readable = new Set(config.recordTypes.map((type) => type.id));
      const unread = changes
        .filter((c) => c.kind === 'record_type' && c.op === 'add' && !readable.has(c.id))
        .map((c) => c.id);
      setSeen((all) => ({ ...all, [at]: { hidden, published, unread } }));
      return withUnread(config);
    });
  }, [previewApi, base, proposal, features, userId, pageId, at, changes]);

  if (!client) return null;
  const calledHere = (entry: Entry) => {
    const name = nameOf(entry.body);
    return (name ? text(name, i18n.language) : '') || entry.key || t('pages.untitled');
  };
  const themed = changes.some((c) => c.kind === 'theme');
  if (!page && !themed) {
    return (
      <p data-slot="assist-no-page" className="m-0 text-sm text-muted-foreground">
        {t('assist.preview.none')}
      </p>
    );
  }
  const now = seen[at];
  const feature = page?.body.feature;
  const off = typeof feature === 'string' && !features.includes(feature);
  // Only the types this page is about: the others stand in the list of changes.
  const about = page ? JSON.stringify(page.body) : '';
  const unread = (now?.unread ?? []).flatMap((id) => {
    const type = objects.get(id);
    return type && about.includes(id) ? [type] : [];
  });
  const notes = [
    ...(page && !isOpened(objects, page.id) ? ['unlinked'] : []),
    ...(now?.published && changes.some((c) => c.kind === 'field' || c.kind === 'view')
      ? ['unpublished']
      : []),
    'less',
  ];
  // Also without the page: one about nothing but such a type is left out, and this says why.
  const unreadNotes = unread.map((entry) => (
    <p key={entry.id} data-note="unread" className="m-0 text-sm text-muted-foreground">
      {sentence('assist.preview.unread', { name: calledHere(entry) })}
    </p>
  ));
  return (
    <div data-slot="assist-page" className="flex min-w-0 flex-col gap-3">
      {pages.length > 1 ? (
        <div className="flex flex-col gap-1.5 sm:max-w-80">
          <Label htmlFor={`${ids}-page`}>{t('assist.preview.page')}</Label>
          <select
            id={`${ids}-page`}
            className={selectClass}
            value={at}
            onChange={(e) => setChosen(e.target.value)}
          >
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {calledHere(p)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      {now?.hidden ? (
        <>
          <p role="status" data-slot="assist-no-page" className="m-0 text-sm text-muted-foreground">
            {page
              ? off
                ? sentence('assist.issue.feature_off', { name: calledHere(page) })
                : t('assist.preview.hidden')
              : t('assist.preview.none')}
          </p>
          {unreadNotes}
        </>
      ) : (
        <>
          {unreadNotes}
          {notes.map((note) => (
            <p key={note} data-note={note} className="m-0 text-sm text-muted-foreground">
              {t(`assist.preview.${note}`)}
            </p>
          ))}
          {/* A wide list scrolls in here: its width must not make the whole page wider. */}
          <div className="min-w-0 overflow-x-auto contain-inline-size">
            {/* It reads its page only when it is mounted: another page is another preview. */}
            <Preview
              key={at}
              api={client}
              registry={registry}
              pageId={pageId}
              rev={base.rev}
              colors={colors}
              banner={t(unsure ? 'assist.unsure' : 'assist.preview.banner')}
            />
          </div>
        </>
      )}
    </div>
  );
}
