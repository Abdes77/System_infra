// The timeline block in the page: what happened to a record, newest first, in the look of mock-up
// 24 ("Latest activity"). It reads the comments and events (`useTimeline`), the field changes
// (`useRecordHistory`) and the related records (`RelatedChain.tsx`), each by its own pages; what shows and which one loads next is decided in
// `entries.ts`. With `compose` a comment is written above the list, and a comment is answered under
// it; the own ones are changed and deleted. Where the focus goes afterwards is decided here.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button, Card, Skeleton } from '@erp/ui';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { Filling } from '../../fields/index.ts';
import {
  useBlockRuntime,
  usePageScope,
  usePeopleNames,
  useRecordHistory,
  useTimeline,
} from '../../hooks.ts';
import { resolveRecordId } from '../form/model.ts';
import { AddButtons } from './AddButtons.tsx';
import { CommentEditor, changed, type Editors, useEditors, withTarget } from './CommentActions.tsx';
import { Composer, type ComposerKept, useComposerState } from './Composer.tsx';
import { DeleteDialog } from './DeleteDialog.tsx';
import { EntryItem, type EntryTools } from './Entry.tsx';
import {
  arrange,
  type CommentEntry,
  changeFeed,
  commentFeed,
  peopleIn,
  showMore,
  type Thread,
} from './entries.ts';
import { RelatedChain, type Source, useStanding } from './RelatedChain.tsx';
import { type VisibleRelated, visibleRelated } from './related.ts';
import type { TimelineSettings } from './settings.ts';

/** A slot leaves no space between its blocks: the block keeps its own from the one above it. */
const APART = 'not-first:mt-4';

function Notice({ id, children }: { id: string; children: string }) {
  return (
    <section
      data-slot="timeline-block"
      data-block-id={id}
      className={`text-muted-foreground ${APART}`}
    >
      {children}
    </section>
  );
}

export default function TimelineBlock({ id, settings, emit }: BlockProps<TimelineSettings>) {
  const { t } = useTranslation('records');
  const { recordTypes, scope } = usePageScope();
  const type = recordTypes.find((x) => x.id === settings.typeId);
  const recordId = resolveRecordId(settings.recordId, scope);
  if (!type) return <Notice id={id}>{t('detail.unavailable')}</Notice>;
  if (!recordId) return <Notice id={id}>{t('detail.noRecord')}</Notice>;
  // Another record, page size or person starts anew: how much shows belongs to the first two, what
  // is half typed to who typed it (a session may change hands while the page stays open).
  return (
    <RecordTimeline
      key={`${scope.user.id}:${type.id}:${recordId}:${settings.pageSize}`}
      id={id}
      settings={settings}
      emit={emit}
      type={type}
      recordId={recordId}
    />
  );
}

interface TimelineProps {
  id: string;
  settings: TimelineSettings;
  emit: BlockProps<TimelineSettings>['emit'];
  type: ResolvedRecordType;
  recordId: string;
}

/**
 * Keeps how many entries show and what a person is writing, and gives the timeline a key that says
 * whether the runtime offers a history: the tenant may gain or lose `records.history` while the
 * block is on screen, and the number of hooks behind `useRecordHistory` changes with it.
 */
function RecordTimeline(props: TimelineProps) {
  const [limit, setLimit] = useState(props.settings.pageSize);
  const offersHistory = useBlockRuntime().useRecordHistory !== undefined;
  const writing = useComposerState();
  const editors = useEditors();
  const { recordTypes } = usePageScope();
  const related: readonly VisibleRelated[] = useMemo(
    () => visibleRelated(props.settings, recordTypes),
    [props.settings, recordTypes],
  );
  return (
    <RelatedChain sources={related} recordId={props.recordId} pageSize={props.settings.pageSize}>
      {(loaded) => (
        <Timeline
          key={String(offersHistory)}
          {...props}
          related={loaded}
          limit={limit}
          setLimit={setLimit}
          writing={writing}
          editors={editors}
        />
      )}
    </RelatedChain>
  );
}

/** Where the focus goes once the screen shows what was done. */
interface FocusTo {
  /** The entry that was acted on. */
  id: string;
  /** Its button that was used, when the focus goes back to it. */
  opener?: 'reply' | 'menu';
  /** The entries that followed it then, in the order of the page: the next one still there. */
  after: string[];
}

/** The ids of the entries that follow `id` in the page. */
function following(root: HTMLElement | null, id: string): string[] {
  const ids = [...(root?.querySelectorAll<HTMLElement>('[data-entry-id]') ?? [])].map(
    (e) => e.dataset.entryId ?? '',
  );
  const at = ids.indexOf(id);
  return at < 0 ? [] : ids.slice(at + 1);
}

/** The opener, else the next entry, else the composer, else the heading of the list. */
function focusAfter(root: HTMLElement, to: FocusTo): void {
  const find = (selector: string): HTMLElement | null => root.querySelector(selector);
  const entry = (id: string) => find(`[data-entry-id="${CSS.escape(id)}"]`);
  const opener = to.opener
    ? find(`[data-slot="timeline-${to.opener}"][data-comment="${CSS.escape(to.id)}"]`)
    : null;
  const target =
    opener ??
    to.after.map(entry).find((e) => e !== null) ??
    find('[data-compose] textarea') ??
    find('h3');
  target?.focus();
}

const shows = (threads: readonly Thread[], id: string) =>
  threads.some((t) => t.entry.id === id || t.replies.some((r) => r.id === id));

function Timeline({
  id,
  settings,
  emit,
  type,
  recordId,
  related,
  limit,
  setLimit,
  writing,
  editors,
}: TimelineProps & {
  related: readonly Source[];
  limit: number;
  setLimit(limit: number): void;
  writing: ComposerKept;
  editors: Editors;
}) {
  const { t, i18n } = useTranslation('records');
  const headingId = useId();
  const { comments, events, changes, pageSize } = settings;
  const timeline = useTimeline(type.id, comments || events ? recordId : null, { limit: pageSize });
  const history = useRecordHistory(type.id, changes ? recordId : null);
  const commentsStand = useStanding(timeline.error, timeline.status === 'pending');
  const changesStand = useStanding(history?.error ?? null, history?.isLoading ?? false);

  const section = useRef<HTMLElement>(null);
  const [deleting, setDeleting] = useState<CommentEntry | null>(null);
  /**
   * What the last edit, reply or delete came to. For all to see: a comment that is gone, and a text
   * that was refused after its editor had left the screen.
   */
  const [said, setSaid] = useState<'added' | 'changed' | 'deleted' | 'gone' | 'unsaved' | null>(
    null,
  );
  const [focusTo, setFocusTo] = useState<FocusTo | null>(null);
  const afterDelete = useRef<FocusTo | null>(null);
  useLayoutEffect(() => {
    if (!focusTo) return;
    setFocusTo(null);
    if (section.current) focusAfter(section.current, focusTo);
  }, [focusTo]);

  const editor = editors.open;
  // Without an answer of the server nothing says that a comment is not there any more.
  const read = timeline.available && (timeline.status === 'success' || timeline.entries.length > 0);
  const sources: Source[] = [
    {
      // The comment under an open editor stays, also once somebody else has deleted it: what is
      // typed is never taken away.
      ...commentFeed(read ? withTarget(timeline, editor?.comment) : timeline, { comments, events }),
      standing: commentsStand,
      failedText: t(comments ? 'timeline.failed.comments' : 'timeline.failed.events'),
      loadMore: timeline.loadMore,
      refetch: timeline.refetch,
    },
  ];
  if (history) {
    sources.push({
      ...changeFeed(history, type),
      standing: changesStand,
      failedText: t('timeline.failed.changes'),
      loadMore: history.loadMore,
      refetch: history.refetch,
    });
  }
  sources.push(...related);
  let view = arrange(sources, limit);
  // New activity does not push the comment with the open editor out of the list.
  for (let n = limit + 1; editor && view.hidden && !shows(view.threads, editor.comment.id); n++) {
    view = arrange(sources, n);
  }
  const { hidden, next } = view;
  let { threads } = view;
  // Nor do new changes of the record, when what is loaded of those no longer reaches down to it.
  if (editor && !shows(threads, editor.comment.id)) {
    const entry = sources[0]?.page.entries.find((e) => e.id === editor.comment.id);
    if (entry) threads = [...threads, { entry, replies: [] }];
  }
  const names = usePeopleNames(peopleIn(threads));

  // The feeds are read apart: one that says the record is not to be read speaks for them all.
  const gone = sources.some((s) => s.standing === 'gone');
  if (gone && deleting) setDeleting(null);
  if (gone) {
    return <Notice id={id}>{t('detail.notFound')}</Notice>;
  }
  const loading = sources.some((s) => s.standing === 'loading');
  const failed = sources.filter((s) => s.standing === 'failed');
  const filling = sources.filter((s) => s.standing === 'filling');
  const more = hidden || next !== null;
  const empty =
    threads.length === 0 && !more && !loading && failed.length === 0 && filling.length === 0;
  const onMore = () => {
    const step = showMore(sources, limit, pageSize);
    setLimit(step.limit);
    sources.find((s) => s.name === step.load)?.loadMore();
  };
  const canWrite = comments && timeline.available;

  const open = (kind: 'reply' | 'edit', comment: CommentEntry) => {
    setSaid(null);
    editors.start(kind, comment, names);
  };
  /** Closes the editor `key`; the focus goes back to what opened it, if it is still in there. */
  const close = (key: number, came: 'added' | 'changed' | null = null) => {
    const now = editors.current();
    if (now?.key !== key) {
      editors.close(key);
      return;
    }
    const active = document.activeElement;
    const within = active?.closest('[data-slot="timeline-editor"]');
    if (came === null || !active || active === document.body || within) {
      setFocusTo({
        id: now.comment.id,
        opener: now.kind === 'reply' ? 'reply' : 'menu',
        after: following(section.current, now.comment.id),
      });
    }
    setSaid(came);
    editors.close(key);
  };
  /** A write of a comment: one that answers `NOT_FOUND` says so and reads the list again. */
  const writeOr = async <T,>(write: Promise<T>): Promise<T> => {
    try {
      return await write;
    } catch (error) {
      if ((error as { code?: unknown } | null)?.code !== 'NOT_FOUND') throw error;
      timeline.refetch();
      throw { code: 'NOT_FOUND', reason: 'gone' };
    }
  };
  /** The same for the text of the editor `key`; a refusal that no editor can say is said above. */
  const send = async (key: number, write: Promise<unknown>): Promise<void> => {
    try {
      await writeOr(write);
    } catch (error) {
      if (editors.current()?.key !== key) {
        setSaid((error as { reason?: unknown } | null)?.reason === 'gone' ? 'gone' : 'unsaved');
      }
      throw error;
    }
  };
  const tools: EntryTools = {
    canReply: settings.compose && canWrite,
    onOpenRelated: (id, typeId) => emit('openRelated', { id, typeId }),
    onReply: (comment) => open('reply', comment),
    onEdit: (comment) => open('edit', comment),
    onDelete: (comment) => {
      setSaid(null);
      afterDelete.current = null;
      setDeleting(comment);
    },
    editor:
      editor && canWrite && (editor.kind === 'edit' || settings.compose)
        ? {
            kind: editor.kind,
            commentId: editor.comment.id,
            node: (
              <CommentEditor
                key={editor.shown}
                editor={editor}
                kept={editors.kept(editor.key)}
                onCancel={() => close(editor.key)}
                onReply={async (body) => {
                  await send(
                    editor.key,
                    timeline.post({
                      typeId: type.id,
                      recordId,
                      body,
                      parentId: editor.comment.id,
                    }),
                  );
                  close(editor.key, 'added');
                }}
                onEdit={async (body) => {
                  await send(editor.key, timeline.edit(editor.comment.id, body));
                  close(editor.key, 'changed');
                }}
              />
            ),
          }
        : null,
  };
  const remove = async (comment: CommentEntry) => {
    // Read before the write: the list changes as it starts.
    const to = { id: comment.id, after: following(section.current, comment.id) };
    try {
      await writeOr(timeline.remove(comment.id));
      setSaid('deleted');
    } catch (error) {
      if ((error as { reason?: unknown } | null)?.reason !== 'gone') throw error;
      setSaid('gone');
    }
    // An editor nothing was typed into goes with its comment.
    const now = editors.current();
    if (now?.comment.id === comment.id && !changed(now)) editors.close(now.key);
    afterDelete.current = to;
    setDeleting(null);
  };

  return (
    <section
      ref={section}
      data-slot="timeline-block"
      data-block-id={id}
      aria-labelledby={headingId}
      className={APART}
    >
      <Card className="gap-3.5 p-5 shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id={headingId} tabIndex={-1} className="text-base font-bold">
            {pickText(settings.title ?? {}, i18n.language) || t('timeline.title')}
          </h3>
          <AddButtons buttons={settings.add ?? []} emit={emit} />
        </div>
        {/* Only where the comments are read: a refusal of them takes the writing away too. */}
        {settings.compose && canWrite ? (
          <div data-compose="">
            <Composer
              kept={writing}
              label={t('timeline.compose.label')}
              submitLabel={t('timeline.compose.submit')}
              onSubmit={async (body) => {
                await timeline.post({ typeId: type.id, recordId, body });
              }}
            />
          </div>
        ) : null}
        <p
          role="status"
          data-slot="timeline-said"
          className={said === 'gone' || said === 'unsaved' ? 'text-sm text-destructive' : 'sr-only'}
        >
          {said === 'gone'
            ? t('timeline.compose.refused.gone')
            : said === 'unsaved'
              ? t('timeline.compose.refused.other')
              : said === 'added'
                ? t('timeline.compose.added')
                : said
                  ? t(`timeline.actions.${said}`)
                  : ''}
        </p>
        {failed.map((s) => (
          <Failed key={s.name} name={s.name} text={s.failedText} retry={s.refetch} />
        ))}
        {filling.length > 0 ? (
          <Filling
            onRetry={() => {
              for (const s of filling) s.refetch();
            }}
          />
        ) : null}
        {loading ? <Loading /> : null}
        {empty ? (
          <p data-slot="timeline-empty" className="text-sm text-muted-foreground">
            {t('timeline.empty')}
          </p>
        ) : null}
        {threads.length > 0 ? (
          <ol className="flex flex-col gap-3.5">
            {threads.map((thread) => (
              <EntryItem key={thread.entry.id} thread={thread} names={names} tools={tools} />
            ))}
          </ol>
        ) : null}
        {more ? (
          <Button
            type="button"
            variant="outline"
            data-slot="timeline-more"
            className="self-start"
            onClick={onMore}
          >
            {t('timeline.loadMore')}
          </Button>
        ) : null}
      </Card>
      {deleting && canWrite ? (
        <DeleteDialog
          comment={deleting}
          names={names}
          onDelete={() => remove(deleting)}
          onClose={() => setDeleting(null)}
          onClosed={() => {
            // Given up: back to the menu of the comment. Deleted: on to what follows it.
            const to = afterDelete.current ?? { id: deleting.id, opener: 'menu', after: [] };
            afterDelete.current = null;
            setFocusTo(to);
          }}
        />
      ) : null}
    </section>
  );
}

function Failed({ name, text, retry }: { name: string; text: string; retry(): void }) {
  const { t } = useTranslation('records');
  const textId = useId();
  return (
    <div data-slot="timeline-failed" data-feed={name} className="flex flex-wrap items-center gap-2">
      <p id={textId} role="alert" className="text-sm text-destructive">
        {text}
      </p>
      <Button type="button" variant="outline" aria-describedby={textId} onClick={retry}>
        {t('timeline.retry')}
      </Button>
    </div>
  );
}

function Loading() {
  const { t } = useTranslation('records');
  return (
    <div role="status" data-slot="timeline-loading" className="relative flex flex-col gap-2">
      <span className="sr-only">{t('timeline.loading')}</span>
      <Skeleton aria-hidden="true" className="h-4 w-3/4" />
      <Skeleton aria-hidden="true" className="h-4 w-1/2" />
      <Skeleton aria-hidden="true" className="h-4 w-2/3" />
    </div>
  );
}
