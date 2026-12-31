// The website source (TUI18S12; Q37.5): one address, how its reading goes, "Read the site now" and
// "Remove". `add` and `crawl` cost, so one press makes one call, and after an answer that did not
// say what happened the list is read before either is offered again.
import { useTranslation } from '@erp/i18n';
import { type OwnCache, ownCache } from '@erp/runtime';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { api, queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import { formatWhen } from '../../connections';
import { ActionButton } from '../parts/action-button';
import { answerLost, type Refusal, refusalsOf, useErrorText } from '../parts/error-text';
import { AS_LOADED } from '../parts/queries';
import { QueryState } from '../parts/query-state';
import { isReadOnly, ReadOnlyNote } from '../parts/read-only';
import { useFocusAfter } from '../parts/use-focus-after';
import { useSend } from '../parts/use-send';
import {
  isRunning,
  putSources,
  SOURCES_KEY,
  type Source,
  sourcesQuery,
  useSourceWatch,
} from './use-source';

const STATE_WORDS = {
  idle: 'website_source.state.idle',
  queued: 'website_source.state.queued',
  crawling: 'website_source.state.crawling',
  ready: 'website_source.state.ready',
  failed: 'website_source.state.failed',
} as const satisfies Record<Source['status'], string>;

/** The codes a source gets (`lastErrorCode`); any other is named in the general sentence. */
const FAILURES: ReadonlySet<string> = new Set([
  'knowledge_crawl_failed',
  'robots_unavailable',
  'knowledge_url_refused',
  'timeout',
  'connect_failed',
  'dns_failed',
  'tls',
  'response_too_large',
  'address_not_public',
  'host_not_allowed',
  'host_blocked',
  'self_host',
]);

/** The refusals of `add` and `crawl` that have words of this part. */
const REFUSALS: Readonly<Record<string, string>> = {
  knowledge_url_refused: 'website_source.refused.knowledge_url_refused',
  knowledge_one_source: 'website_source.refused.knowledge_one_source',
  knowledge_crawl_limit: 'website_source.refused.knowledge_crawl_limit',
  feature_off: 'website_source.refused.feature_off',
};

/** Why the last press did not do what it asked. */
interface Problem {
  of: 'add' | 'crawl' | 'remove';
  error: unknown;
  /** The source's version at the press: every reading the server takes moves it. */
  before: number | null;
}

/** Reads the list again; false when somebody else signed in since the press: it is not theirs. */
async function reread(cache: OwnCache | undefined): Promise<boolean> {
  if (cache?.mine() === false) return false;
  await queryClient.refetchQueries({ queryKey: SOURCES_KEY });
  return true;
}

function SourceArea({
  me,
  source,
  unread,
}: {
  me: PageMe;
  source: Source | null;
  /** What the list shows may be old: reading it failed, waits for a connection or is under way. */
  unread: boolean;
}) {
  const { t, i18n } = useTranslation('channels');
  const errorText = useErrorText();
  const id = useId();
  const readOnly = isReadOnly(me);
  const readOnlyId = readOnly ? `${id}-read-only` : undefined;
  const [address, setAddress] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [stillSaid, setStillSaid] = useState(false);
  const [asked, setAsked] = useState(false);
  const [removed, setRemoved] = useState(false);
  const watch = useSourceWatch(source);
  /** The wait for the reading of the last press was started. */
  const waitedFor = useRef(false);

  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  // A button or form that held the focus is gone: go on from the heading.
  useFocusAfter(!watch.waiting, heading);
  useFocusAfter(source === null, heading);
  useFocusAfter(source !== null, heading);

  /** At each press; an answer that comes after somebody else signed in is not theirs. */
  const start = () => {
    waitedFor.current = false;
    setProblem(null);
    setStillSaid(false);
    setRemoved(false);
    return ownCache(queryClient);
  };

  const add = useSend<Source, string, OwnCache>({
    mutationFn: (url) => api.knowledge.sources.add({ url }),
    onMutate: start,
    onSuccess: async (made, _url, cache) => {
      await putSources(cache, [made]);
      setAddress('');
      watch.started();
    },
    onError: async (error, _url, cache) => {
      if (!(await reread(cache))) return;
      setProblem({ of: 'add', error, before: null });
    },
  });
  const crawl = useSend<Source, Source, OwnCache>({
    mutationFn: (now) => api.knowledge.sources.crawl({ id: now.id }),
    onMutate: start,
    onSuccess: async (queued, _now, cache) => {
      await putSources(cache, [queued]);
      watch.started();
    },
    onError: async (error, now, cache) => {
      if (!(await reread(cache))) return;
      if (refusalsOf(error).some((r) => r.code === 'knowledge_crawl_running')) {
        // No error: a reading is under way.
        setStillSaid(true);
      } else {
        setProblem({ of: 'crawl', error, before: now.version });
      }
    },
  });
  const remove = useSend<unknown, Source, OwnCache>({
    mutationFn: (now) => api.knowledge.sources.remove({ id: now.id, expectedVersion: now.version }),
    onMutate: start,
    onSuccess: async (_answer, _now, cache) => {
      await putSources(cache, []);
      setRemoved(true);
    },
    onError: async (error, now, cache) => {
      if (!(await reread(cache))) return;
      setProblem({ of: 'remove', error, before: now.version });
    },
  });

  // An answer that got lost says nothing when the list shows that the press went through.
  const lost = problem !== null && answerLost(problem.error);
  const wentThrough =
    lost &&
    (problem.of === 'add'
      ? source !== null
      : problem.of === 'remove'
        ? source === null
        : source !== null && source.version !== problem.before);

  // The server said that a reading runs, or the list shows the one whose answer got lost: wait for
  // it anew, whatever the visitor's clock makes of its age and whenever the list could be read.
  const underWay = isRunning(source) && (stillSaid || (wentThrough && problem.of !== 'remove'));
  useLayoutEffect(() => {
    if (!underWay || waitedFor.current) return;
    waitedFor.current = true;
    watch.started();
  });
  const words = ({ code, path }: Refusal) => {
    const own = code === undefined ? undefined : REFUSALS[code];
    return own === undefined ? errorText(code, path) : t(own);
  };
  const said =
    problem === null || wentThrough ? '' : refusalsOf(problem.error).map(words).join(' ');
  const unreadId = lost && unread ? `${id}-unread` : undefined;
  const offBecause = readOnlyId ?? unreadId;
  const problemId = `${id}-problem`;
  const addRefused = problem?.of === 'add' && said !== '';

  return (
    <div className="flex flex-col gap-3">
      <h2
        ref={heading}
        tabIndex={-1}
        id={`${id}-title`}
        className="m-0 text-base font-bold outline-none"
      >
        {t('website_source.title')}
      </h2>
      {readOnlyId ? <ReadOnlyNote id={readOnlyId} /> : null}
      {source === null ? (
        <form
          noValidate
          className="flex flex-col gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (offBecause === undefined) add.send(address);
          }}
        >
          <p className="m-0 text-[13px] text-muted-foreground">{t('website_source.none')}</p>
          <label htmlFor={`${id}-address`} className="text-sm font-semibold">
            {t('website_source.address')}
          </label>
          <Input
            id={`${id}-address`}
            dir="ltr"
            inputMode="url"
            autoComplete="url"
            spellCheck={false}
            className="max-md:h-11"
            aria-invalid={addRefused || undefined}
            aria-describedby={`${addRefused ? `${problemId} ` : ''}${id}-help`}
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          <p id={`${id}-help`} className="m-0 text-[13px] text-muted-foreground">
            {t('website_source.help')}
          </p>
          <ActionButton
            type="submit"
            className="mt-2 self-start"
            data-action="add-source"
            working={add.working}
            workingLabel={t('saving')}
            offBecause={offBecause}
          >
            {t('website_source.add')}
          </ActionButton>
        </form>
      ) : (
        <div className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card px-4 py-3.5 text-card-foreground">
          <dl className="m-0 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="font-semibold">{t('website_source.address')}</dt>
            <dd data-slot="source-address" className="m-0 break-all">
              <span dir="ltr">{source.url}</span>
            </dd>
            <dt className="font-semibold">{t('website_source.stateLabel')}</dt>
            <dd className="m-0">
              <span role="status" data-slot="source-state">
                {t(STATE_WORDS[source.status])}
              </span>
            </dd>
            <dt className="font-semibold">{t('website_source.lastRun')}</dt>
            <dd data-slot="source-last-run" className="m-0">
              {source.lastCrawlAt === null
                ? t('website_source.never')
                : formatWhen(source.lastCrawlAt, i18n.language)}
            </dd>
          </dl>
          {source.pagesFound > 0 ? (
            <p data-slot="source-pages" className="m-0 text-sm">
              {t('website_source.pages', { count: source.pagesFound })}
            </p>
          ) : null}
          {source.status === 'ready' && source.pagesFound === 0 ? (
            <p data-slot="source-empty" className="m-0 text-sm">
              {t('website_source.noPages')}
            </p>
          ) : null}
          {source.status === 'ready' && source.lastErrorCode === 'ai_off' ? (
            <p data-slot="source-ai-off" className="m-0 text-sm">
              {t('website_source.aiOff')}
            </p>
          ) : null}
          {source.status === 'failed' && source.lastErrorCode !== null ? (
            <p data-slot="source-failure" className="m-0 text-sm text-destructive">
              {FAILURES.has(source.lastErrorCode)
                ? t(`website_source.failure.${source.lastErrorCode}`)
                : t('website_source.failure.unknown', { code: source.lastErrorCode })}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {watch.waiting ? null : (
              <ActionButton
                data-action="read-site"
                working={crawl.working}
                workingLabel={t('saving')}
                offBecause={offBecause}
                onClick={() => crawl.send(source)}
              >
                {t('website_source.readNow')}
              </ActionButton>
            )}
            <ActionButton
              variant="outline"
              data-action="remove-source"
              working={remove.working}
              workingLabel={t('saving')}
              offBecause={readOnlyId}
              onClick={() => {
                opener.current = document.activeElement as HTMLElement | null;
                setAsked(true);
              }}
            >
              {t('website_source.remove')}
            </ActionButton>
          </div>
        </div>
      )}
      <p role="status" data-slot="source-said" className="m-0 text-sm empty:absolute">
        {watch.stalled
          ? t('website_source.stalled')
          : stillSaid && (watch.waiting || unread)
            ? t('website_source.stillReading')
            : removed && source === null
              ? t('website_source.removedSaid')
              : ''}
      </p>
      <p
        id={problemId}
        role="alert"
        data-slot="source-problem"
        className="m-0 text-[13px] text-destructive empty:absolute"
      >
        {said}
      </p>
      {unreadId ? (
        <p
          id={unreadId}
          data-slot="source-unread"
          className="m-0 text-[13px] text-muted-foreground"
        >
          {t('website_source.unread')}
        </p>
      ) : null}
      <Dialog open={asked && source !== null} onOpenChange={setAsked}>
        <DialogContent
          closeLabel={t('common:close')}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            (opener.current?.isConnected ? opener.current : heading.current)?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('website_source.confirm.title')}</DialogTitle>
            <DialogDescription>{t('website_source.confirm.text')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <ActionButton variant="outline" onClick={() => setAsked(false)}>
              {t('common:cancel')}
            </ActionButton>
            <ActionButton
              data-action="confirm-remove"
              onClick={() => {
                setAsked(false);
                if (source !== null) remove.send(source);
              }}
            >
              {t('website_source.confirm.remove')}
            </ActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function WebsiteSource({ me }: { me: PageMe }) {
  const query = useQuery({ ...sourcesQuery(), ...AS_LOADED }, queryClient);
  return (
    <div data-slot="website-source" className="max-w-3xl">
      <QueryState query={query}>
        {({ sources }) => (
          <SourceArea
            me={me}
            source={sources[0] ?? null}
            unread={query.error !== null || query.fetchStatus !== 'idle'}
          />
        )}
      </QueryState>
    </div>
  );
}
