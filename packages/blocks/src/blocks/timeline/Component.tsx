// The timeline block in the page: what happened to a record, newest first, in the look of mock-up
// 24 ("Latest activity"). It reads the comments and events (`useTimeline`) and the field changes
// (`useRecordHistory`), each by its own pages; what shows and which one loads next is decided in
// `entries.ts`. With `compose` a comment is written above the list.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button, Card, Skeleton } from '@erp/ui';
import { useId, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import {
  type BlockDataError,
  useBlockRuntime,
  usePageScope,
  usePeopleNames,
  useRecordHistory,
  useTimeline,
} from '../../hooks.ts';
import { resolveRecordId } from '../form/model.ts';
import { Composer, type ComposerKept, useComposerState } from './Composer.tsx';
import { EntryItem } from './Entry.tsx';
import { arrange, changeFeed, commentFeed, type Feed, peopleIn, showMore } from './entries.ts';
import type { TimelineSettings } from './settings.ts';

function Notice({ id, children }: { id: string; children: string }) {
  return (
    <section data-slot="timeline-block" data-block-id={id} className="text-muted-foreground">
      {children}
    </section>
  );
}

export default function TimelineBlock({ id, settings }: BlockProps<TimelineSettings>) {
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
      type={type}
      recordId={recordId}
    />
  );
}

interface TimelineProps {
  id: string;
  settings: TimelineSettings;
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
  return (
    <Timeline
      key={String(offersHistory)}
      {...props}
      limit={limit}
      setLimit={setLimit}
      writing={writing}
    />
  );
}

/** Answers that say the user may not read the record now, or that it is gone. */
const UNREADABLE = new Set(['NOT_FOUND', 'FORBIDDEN']);

type Standing = 'ready' | 'loading' | 'failed' | 'gone';

/**
 * How a feed stands. One that was refused stays so while it is read again (every 30 seconds, or by
 * "Try again"), so that its line neither flickers nor is read out again and again. One whose
 * record may not be read stays so until a read succeeds: another failure after it does not give
 * the record back.
 */
function useStanding(error: BlockDataError | null, loading: boolean): Standing {
  const [last, setLast] = useState<'failed' | 'gone' | null>(null);
  const gone = error !== null && (UNREADABLE.has(error.code) || last === 'gone');
  const refused = gone ? 'gone' : error ? 'failed' : null;
  const fault = refused ?? (loading ? last : null);
  if (fault !== last) setLast(fault);
  return fault ?? (loading ? 'loading' : 'ready');
}

/** A feed as the list draws it: its loaded entries, how it stands, and its calls. */
interface Source extends Feed {
  standing: Standing;
  /** What the person reads when it could not be loaded. */
  failedText: string;
  loadMore(): void;
  refetch(): void;
}

function Timeline({
  id,
  settings,
  type,
  recordId,
  limit,
  setLimit,
  writing,
}: TimelineProps & { limit: number; setLimit(limit: number): void; writing: ComposerKept }) {
  const { t, i18n } = useTranslation('records');
  const headingId = useId();
  const { comments, events, changes, pageSize } = settings;
  const timeline = useTimeline(type.id, comments || events ? recordId : null, { limit: pageSize });
  const history = useRecordHistory(type.id, changes ? recordId : null);
  const commentsStand = useStanding(timeline.error, timeline.status === 'pending');
  const changesStand = useStanding(history?.error ?? null, history?.isLoading ?? false);

  const sources: Source[] = [
    {
      ...commentFeed(timeline, { comments, events }),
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
  const { threads, hidden, next } = arrange(sources, limit);
  const names = usePeopleNames(peopleIn(threads));

  // The feeds are read apart: one that says the record is not to be read speaks for them all.
  if (sources.some((s) => s.standing === 'gone')) {
    return <Notice id={id}>{t('detail.notFound')}</Notice>;
  }
  const loading = sources.some((s) => s.standing === 'loading');
  const failed = sources.filter((s) => s.standing === 'failed');
  const more = hidden || next !== null;
  const empty = threads.length === 0 && !more && !loading && failed.length === 0;
  const onMore = () => {
    const step = showMore(sources, limit, pageSize);
    setLimit(step.limit);
    sources.find((s) => s.name === step.load)?.loadMore();
  };
  return (
    <section data-slot="timeline-block" data-block-id={id} aria-labelledby={headingId}>
      <Card className="gap-3.5 p-5 shadow-none">
        <h3 id={headingId} className="text-base font-bold">
          {pickText(settings.title ?? {}, i18n.language) || t('timeline.title')}
        </h3>
        {/* Only where the comments are read: a refusal of them takes the writing away too. */}
        {settings.compose && comments && timeline.available ? (
          <Composer
            kept={writing}
            label={t('timeline.compose.label')}
            submitLabel={t('timeline.compose.submit')}
            onSubmit={async (body) => {
              await timeline.post({ typeId: type.id, recordId, body });
            }}
          />
        ) : null}
        {failed.map((s) => (
          <Failed key={s.name} name={s.name} text={s.failedText} retry={s.refetch} />
        ))}
        {loading ? <Loading /> : null}
        {empty ? <p className="text-sm text-muted-foreground">{t('timeline.empty')}</p> : null}
        {threads.length > 0 ? (
          <ol className="flex flex-col gap-3.5">
            {threads.map((thread) => (
              <EntryItem key={thread.entry.id} thread={thread} names={names} />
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
