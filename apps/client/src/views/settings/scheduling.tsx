// `/settings/scheduling`: when meetings can be booked, and setting the module up (TUI17S15a,
// autobuild/SPEC.md QU17.22 and QU17.23). Only for a member with the grant `customize` in a
// workspace with the feature `schedule.core`; everyone else gets the not-found page, and nothing is
// read. Data comes from `schedule.settings.*`
// (`bind` through `bindSchedule` of `api.ts`, which says why) and, in the Calendly section
// (`scheduling/Calendly.tsx`), `schedule.calendly.*` and `connections.list`. A save sends the
// version it read, so somebody else's save is never overwritten; what was typed stays at every
// refusal.
import type { ScheduleRules } from '@erp/api-contract/schedule';
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Button } from '@erp/ui';
import { type QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { api, bindSchedule, errorCode, meQuery, queryClient } from '../../api';
import { type OwnWork, ownWork } from '../../own-api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { Calendly, CONNECTIONS_KEY, connectionsQuery } from './scheduling/Calendly';
import { mayListConnections } from './scheduling/calendly-model';
import { fieldId, Section } from './scheduling/fields';
import { WeekHours } from './scheduling/hours';
import { LeaveGuard } from './scheduling/leave';
import {
  afterSave,
  type BindingIssue,
  check,
  type Form,
  formOf,
  type Held,
  heldOf,
  isDirty,
  issuesOf,
  keyOf,
  namesCause,
  ordered,
  type Problem,
  problemOfIssue,
  refusalTextKey,
  sameRules,
  withRead,
} from './scheduling/model';
import { NumberFields } from './scheduling/numbers';
import { SetUp } from './scheduling/setup';
import { TimeZoneField } from './scheduling/zone';

type Settings = Awaited<ReturnType<typeof api.schedule.settings.get>>;

const KEY = ['schedule', 'settings'] as const;
const settingsQuery = () => ({ queryKey: KEY, queryFn: getSettings });

/** Counts the changes of the Calendly section (`cacheCalendly`). */
let calendlyChanges = 0;
/**
 * An answer that holds the settings. When Calendly was connected or disconnected while it was
 * under way, its Calendly part may be older than what the section shows, which is then kept.
 */
async function answered(ask: () => Promise<Settings>): Promise<Settings> {
  const began = calendlyChanges;
  const read = await ask();
  const held = queryClient.getQueryData<Settings>(KEY);
  return held && began !== calendlyChanges ? { ...read, calendly: held.calendly } : read;
}
const getSettings = () => answered(() => api.schedule.settings.get());

/** The page's check, for the loader and the page alike. */
const mayOpen = (me: PageMe): boolean =>
  me.features.includes('schedule.core') && me.grants.customize === true;

/** The route's data loader (`pageChunk`): the fresh settings for the user the page lets in. */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (!mayOpen(me)) return;
  await Promise.all([
    loadFresh(KEY, () => client.prefetchQuery(settingsQuery())),
    me.features.includes('schedule.calendly') && mayListConnections(me)
      ? loadFresh(CONNECTIONS_KEY, () => client.prefetchQuery(connectionsQuery()))
      : undefined,
  ]);
}

export function SchedulingPage() {
  const { t } = useTranslation('meetings');
  const me = useQuery(meQuery());
  const allowed = me.data !== undefined && mayOpen(me.data);
  // From the app's client, where the loader put them (not the page runtime's).
  const listing = useQuery(
    { ...settingsQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );

  if (!me.data) return null;
  if (!allowed) return <NotFound />;
  if (listing.data) return <SchedulingForm me={me.data} settings={listing.data} />;

  return (
    <section
      className="flex w-full max-w-[1000px] flex-col gap-6"
      aria-labelledby="scheduling-title"
    >
      <Heading />
      {listing.isError && !listing.isFetching ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-2">
            <span>{t('loadFailed')}</span>
            <Button
              type="button"
              variant="outline"
              className="max-md:h-11"
              onClick={() => void listing.refetch()}
            >
              {t('tryAgain')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {t('loading')}
        </p>
      )}
    </section>
  );
}

function Heading() {
  const { t } = useTranslation('meetings');
  return (
    <div>
      <h1 id="scheduling-title" tabIndex={-1} className="text-[26px] leading-tight font-bold">
        {t('settings.title')}
      </h1>
      <p className="text-sm text-muted-foreground">{t('settings.intro')}</p>
    </div>
  );
}

/** What the page says about the last change; `key` is a catalog key of `meetings`. */
type Notice =
  | { kind: 'saved' }
  | { kind: 'bound' }
  | { kind: 'conflict' }
  | { kind: 'error'; key: string; loadNew?: boolean }
  | null;

/** The height of the app's bottom bar, so the phone's "Save" stands above it. */
function useBottomBarHeight(): number {
  const [height, setHeight] = useState(0);
  const measure = useRef(() =>
    setHeight(
      document.querySelector<HTMLElement>('[data-slot="bottom-nav-area"]')?.offsetHeight ?? 0,
    ),
  ).current;
  useEffect(() => measure());
  useEffect(() => {
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [measure]);
  return height;
}

/** Keeps the cached settings no older than what was just read. */
const keep = ({ cache }: OwnWork, read: Settings) => cache.setQueryData<Settings>(KEY, read);
const readSettings = async (work: OwnWork): Promise<Settings> => {
  const read = await work.ask(getSettings);
  keep(work, read);
  return read;
};

type Saved =
  | { kind: 'saved'; read: Settings }
  | { kind: 'conflict' }
  | { kind: 'refused'; code: string | undefined; problems: Problem[] }
  | { kind: 'unknown'; read: Settings | null };

/** Offline a change is tried at once and says so; held back it would be sent after leaving. */
const AT_ONCE = { networkMode: 'always' } as const;

/**
 * One save. Without an answer the settings are read: when they are what was sent it is saved,
 * else it is not known. At a conflict they are read too, for the version may have moved without
 * anybody else's save: a bind, or an earlier save of this page that had no answer. `mine` holds the
 * rules (`keyOf`) this page read or sent; when it is those that are stored, the save goes out once
 * more with the version just read. All of it is `work` of the member who pressed: once somebody else
 * is signed in nothing more is sent, and no answer is kept.
 */
async function save(
  work: OwnWork,
  rules: ScheduleRules,
  expectedVersion: number,
  mine: readonly string[],
): Promise<Saved> {
  try {
    const read = await answered(() => work.api.schedule.settings.set({ rules, expectedVersion }));
    keep(work, read);
    return { kind: 'saved', read };
  } catch (error) {
    const code = errorCode(error);
    if (code === 'CONFLICT') {
      const read = await work.ask(getSettings).catch(() => null);
      if (read && sameRules(read.rules, rules)) {
        keep(work, read);
        return { kind: 'saved', read };
      }
      if (read && read.version > expectedVersion && mine.includes(keyOf(formOf(read.rules)))) {
        return save(work, rules, read.version, []);
      }
      return { kind: 'conflict' };
    }
    if (namesCause(code)) {
      const problems = code === 'VALIDATION' || code === 'BAD_REQUEST' ? issuesOf(error) : [];
      return {
        kind: 'refused',
        code,
        problems: problems
          .map((issue) => problemOfIssue(issue.path, issue.code))
          .filter((p) => p !== null),
      };
    }
    const read = await readSettings(work).catch(() => null);
    if (read && sameRules(read.rules, rules)) return { kind: 'saved', read };
    return { kind: 'unknown', read };
  }
}

/** Only the Calendly part changes: the rules and the version a save sends stay as they are. */
const cacheCalendly = ({ cache }: OwnWork, calendly: Settings['calendly']) => {
  if (!cache.mine()) return;
  calendlyChanges += 1;
  cache.setQueryData<Settings>(KEY, (old) => old && { ...old, calendly });
};

function SchedulingForm({ me, settings }: { me: PageMe; settings: Settings }) {
  const { t } = useTranslation('meetings');
  // The shell draws the page anew for another user: this is the member's who sees it now.
  const [work] = useState(ownWork);
  const [held, setHeld] = useState<Held>(() => heldOf(settings));
  const [submitted, setSubmitted] = useState(false);
  const [refused, setRefused] = useState<Problem[]>([]);
  const [notice, setNotice] = useState<Notice>(null);
  /** What the last bind was refused for; the read may only say that a stored setup is stale. */
  const [bindIssues, setBindIssues] = useState<BindingIssue[]>([]);
  const [focusId, setFocusId] = useState<{ id: string } | null>(null);
  /** Set when the version after a bind could not be read: the next save reads it first. */
  const versionBehind = useRef(false);
  /** The rules (`keyOf`) this page sent without an answer: they may be stored later. */
  const unanswered = useRef<string[]>([]);
  /** Drops a second press at once, before the buttons are drawn as busy. */
  const running = useRef(false);
  const settled = () => {
    running.current = false;
  };
  const bottom = useBottomBarHeight();
  const { form } = held;
  const dirty = isDirty(held);

  // A newer read (the loader, a reconnect, a bind) never replaces what is typed.
  useEffect(() => setHeld((h) => withRead(h, settings)), [settings]);
  useEffect(() => {
    if (focusId) document.getElementById(focusId.id)?.focus();
  }, [focusId]);

  const focus = (id: string) => setFocusId({ id });
  const change = (next: Form) => {
    setHeld((h) => ({ ...h, form: next }));
    setRefused([]);
    setNotice((n) => (n?.kind === 'saved' || n?.kind === 'bound' ? null : n));
  };

  const problems = ordered(form, [...(submitted ? check(form).problems : []), ...refused]);
  const problemAt = (path: string) => problems.find((p) => p.path === path);

  const fail = (next: Notice) => {
    setNotice(next);
    focus('scheduling-notice');
  };

  const saving = useMutation(
    {
      ...AT_ONCE,
      onSettled: settled,
      mutationFn: async ({ rules }: { rules: ScheduleRules; sent: Form }) => {
        let { version } = held;
        if (versionBehind.current) {
          const read = await readSettings(work).catch(() => null);
          if (read) {
            // Only the version may move: rules somebody else saved meanwhile stay a conflict.
            if (keyOf(formOf(read.rules)) === keyOf(held.base)) version = read.version;
            versionBehind.current = false;
          }
        }
        return save(work, rules, version, [keyOf(held.base), ...unanswered.current]);
      },
      onSuccess: (result, { rules, sent }) => {
        if (result.kind === 'saved') {
          unanswered.current = [];
          setHeld((h) => afterSave(h, sent, result.read));
          setSubmitted(false);
          setNotice({ kind: 'saved' });
        } else if (result.kind === 'conflict') {
          fail({ kind: 'conflict' });
        } else if (result.kind === 'unknown') {
          const { read } = result;
          unanswered.current.push(keyOf(formOf(rules)));
          if (read) setHeld((h) => withRead(h, read));
          fail({ kind: 'error', key: 'settings.notKnown' });
        } else if (result.problems.length > 0) {
          setNotice(null);
          setRefused(result.problems);
          const first = ordered(sent, result.problems)[0];
          if (first) focus(fieldId(first.path));
        } else {
          // `BAD_REQUEST` at no field: the server does not take what another version gave this
          // page (`Unknown` of the model). The same save never works; what this server reads does.
          const loadNew = result.code === 'BAD_REQUEST';
          fail({ kind: 'error', key: refusalTextKey(result.code), loadNew });
        }
      },
    },
    queryClient,
  );

  const loading = useMutation(
    {
      ...AT_ONCE,
      onSettled: settled,
      mutationFn: () => readSettings(work),
      onSuccess: (read) => {
        unanswered.current = [];
        setHeld(heldOf(read));
        setSubmitted(false);
        setRefused([]);
        setNotice(null);
        focus('scheduling-title');
      },
      onError: () => fail({ kind: 'error', key: 'loadFailed', loadNew: true }),
    },
    queryClient,
  );

  const binding = useMutation(
    {
      ...AT_ONCE,
      onSettled: settled,
      mutationFn: async () => {
        let answer: Awaited<ReturnType<typeof bindSchedule>> | null = null;
        let error: unknown;
        try {
          answer = await work.ask(() => bindSchedule());
        } catch (e) {
          error = e;
        }
        // Read in both cases: a bind raises the version, and a lost answer may have bound.
        const read = await readSettings(work).catch(() => null);
        return { answer, error, read };
      },
      onSuccess: ({ answer, error, read }) => {
        if (read) setHeld((h) => withRead(h, read));
        else {
          versionBehind.current = true;
          // Without a read the answer still says how it stands.
          if (answer) {
            work.cache.setQueryData<Settings>(
              KEY,
              (old) => old && { ...old, binding: answer.binding },
            );
          }
        }
        const missing =
          errorCode(error) === 'VALIDATION'
            ? issuesOf(error).map(({ code, path }) => ({ code, key: path }))
            : [];
        setBindIssues(missing);
        const bound = read ? read.binding : answer?.binding;
        if (bound?.bound && bound.issues.length === 0) {
          setNotice({ kind: 'bound' });
          focus('scheduling-notice');
        } else if (!error || missing.length > 0) {
          // The card says in words how it stands and what is missing; its button may be gone.
          setNotice(null);
          focus('scheduling-set-up');
        } else {
          fail({ kind: 'error', key: refusalTextKey(errorCode(error)) });
        }
      },
    },
    queryClient,
  );

  const busy = saving.isPending || loading.isPending || binding.isPending;

  const start = (change: () => void) => {
    if (running.current) return;
    running.current = true;
    change();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || running.current) return;
    setSubmitted(true);
    setRefused([]);
    setNotice(null);
    const checked = check(form);
    if (!checked.rules) {
      const first = checked.problems[0];
      if (first) focus(fieldId(first.path));
      return;
    }
    const { rules } = checked;
    start(() => saving.mutate({ rules, sent: form }));
  };

  const saveButton = (className: string) => (
    // Not `disabled`, so the focus stays on it; `submit` drops a second press.
    <Button
      type="submit"
      className={`${className} aria-disabled:opacity-50`}
      aria-disabled={busy}
      aria-busy={saving.isPending}
    >
      {t('settings.save')}
    </Button>
  );
  /** Always drawn, so "Saved." is announced when it appears. */
  const savedStatus = (className: string) => (
    <p role="status" className={className}>
      {notice?.kind === 'saved' ? t('settings.saved') : null}
    </p>
  );
  const notSetUp = !settings.binding.bound || settings.binding.issues.length > 0;

  return (
    <section
      className="flex w-full max-w-[1000px] flex-col gap-6"
      aria-labelledby="scheduling-title"
    >
      <form noValidate onSubmit={submit} className="flex flex-col gap-6">
        <div className="flex items-end justify-between gap-4">
          <Heading />
          <div className="flex items-center gap-3 max-md:hidden">
            {savedStatus('text-sm')}
            {saveButton('')}
          </div>
        </div>

        <div id="scheduling-notice" tabIndex={-1} className="empty:hidden">
          {notice?.kind === 'bound' ? (
            <p role="status" className="text-sm">
              {t('settings.notSetUp.done')}
            </p>
          ) : null}
          {notice?.kind === 'conflict' || notice?.kind === 'error' ? (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-col items-start gap-2">
                <span>{t(notice.kind === 'conflict' ? 'settings.conflict' : notice.key)}</span>
                {notice.kind === 'conflict' || notice.loadNew ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="max-md:h-11"
                    disabled={busy}
                    onClick={() => start(() => loading.mutate())}
                  >
                    {t('settings.loadNew')}
                  </Button>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}
        </div>

        {notSetUp ? (
          <SetUp
            issues={bindIssues.length > 0 ? bindIssues : settings.binding.issues}
            busy={busy}
            onSetUp={() => start(() => binding.mutate())}
          />
        ) : null}

        <Section name="hours" title={t('settings.hours.title')} intro={t('settings.hours.intro')}>
          <div className="flex flex-col gap-2">
            <TimeZoneField
              value={form.timeZone}
              saved={held.base.timeZone}
              problem={problemAt('timeZone')}
              onChange={(timeZone) => change({ ...form, timeZone })}
            />
            <WeekHours form={form} onChange={change} problemAt={problemAt} focus={focus} />
          </div>
        </Section>
        <Section
          name="lengths"
          title={t('settings.lengths.title')}
          intro={t('settings.lengths.intro')}
        >
          <NumberFields group="lengths" form={form} onChange={change} problemAt={problemAt} />
        </Section>
        <Section
          name="limits"
          title={t('settings.limits.title')}
          intro={t('settings.limits.intro')}
        >
          <NumberFields group="limits" form={form} onChange={change} problemAt={problemAt} />
        </Section>

        <div
          data-slot="save-bar"
          className="sticky z-10 -mx-4 border-t border-border bg-background px-4 py-3 md:hidden"
          style={{ bottom }}
        >
          {savedStatus('text-center text-sm not-empty:pb-2')}
          {saveButton('h-11 w-full')}
        </div>
      </form>
      {me.features.includes('schedule.calendly') ? (
        <Calendly
          me={me}
          calendly={settings.calendly}
          onState={(state) => cacheCalendly(work, state)}
        />
      ) : null}
      <LeaveGuard dirty={dirty} />
    </section>
  );
}
