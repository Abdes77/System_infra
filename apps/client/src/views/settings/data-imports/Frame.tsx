// One import: its name and state, the steps as a line of links, the open step, one button to the next,
// its options and what was done. It reads the two shared keys and follows the run at work; the steps
// come from `steps.ts`, each a chunk of its own.
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, Badge, Button, StepNav, type StepNavStep } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { createLink, Link, useNavigate } from '@tanstack/react-router';
import { type ComponentProps, useEffect, useId, useRef, useState } from 'react';
import { errorCode, queryClient } from '../../../api';
import type { OwnWork } from '../../../own-api';
import { type PageChunk, pageChunk } from '../../../page-chunk';
import { NotFound } from '../../not-found';
import { countryName, currencyName } from '../parts/countries';
import { PageFrame, type PageState, PageStateView } from '../parts/PageFrame';
import {
  type ActiveRun,
  ActiveRunContext,
  browserClock,
  type Clock,
  isAtWork,
  useActiveRun,
} from './active-run';
import { OptionsDrawer, valuesOf } from './Options';
import {
  type Address,
  FRESH_MS,
  LIST_KEY,
  PAGE,
  type Plan,
  type Project,
  planQuery,
  projectQuery,
  type Run,
  runQuery,
} from './queries';
import { kindWords, Runs } from './Runs';
import { refusalFrom, refusalOf, said } from './refusals';
import {
  type ImportStep,
  type Locked,
  STEPS,
  type StepProps,
  startStep,
  stepOfKind,
} from './steps';

/** The router writes `aria-current="page"` on a link to the open page; here each is a step of it. */
const StepLink = createLink((p: ComponentProps<'a'> & { 'data-state'?: string }) => (
  <a {...p} aria-current={p['data-state'] === 'current' ? 'step' : undefined} />
));

/** The chunk of a step, one for as long as the app is open. */
const chunks = new WeakMap<ImportStep, PageChunk<StepProps>>();
function chunkOf(step: ImportStep): PageChunk<StepProps> {
  const there = chunks.get(step);
  if (there) return there;
  const made = pageChunk(step.load, (m) => m.default) as PageChunk<StepProps>;
  chunks.set(step, made);
  return made;
}

/** The open step and the button to the next one. Drawn anew for each step, so nothing of one is left. */
function StepPart({
  step,
  next,
  isReady,
  hasFocus,
  onNext,
  ...given
}: Omit<StepProps, 'onWaiting'> & {
  step: ImportStep;
  next: ImportStep | undefined;
  isReady: boolean;
  /** The person came here by the button of the step before, which is gone. */
  hasFocus: boolean;
  onNext: () => void;
}) {
  const { t } = useTranslation(['dataImports', 'common']);
  const Step = chunkOf(step);
  const reasonId = useId();
  const box = useRef<HTMLElement>(null);
  const [loaded, setLoaded] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    if (loaded !== 'loading') return;
    let gone = false;
    Step.load().then(
      () => !gone && setLoaded('ready'),
      () => !gone && setLoaded('failed'),
    );
    return () => {
      gone = true;
    };
  }, [Step, loaded]);
  useEffect(() => {
    if (hasFocus) box.current?.focus();
  }, [hasFocus]);

  const state: PageState =
    loaded === 'ready'
      ? { kind: 'ready' }
      : loaded === 'loading'
        ? { kind: 'loading' }
        : { kind: 'error', text: t('frame.stepFailed'), onRetry: () => setLoaded('loading') };
  const isOff = waiting || !isReady;
  return (
    <>
      <section
        ref={box}
        tabIndex={-1}
        aria-label={t(step.labelKey)}
        data-slot="import-step"
        data-step={step.key}
        className="min-w-0 outline-none"
      >
        <PageStateView state={state}>
          <Step {...given} onWaiting={setWaiting} />
        </PageStateView>
      </section>
      {next ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            data-slot="go-on"
            aria-disabled={isOff || undefined}
            aria-describedby={!isReady && !waiting ? reasonId : undefined}
            className="aria-disabled:opacity-50"
            onClick={() => {
              if (!isOff) onNext();
            }}
          >
            {waiting ? t('common:saving') : t('frame.goOn', { step: t(next.labelKey) })}
          </Button>
          {!isReady && !waiting ? (
            <p id={reasonId} className="text-[13px] text-muted-foreground">
              {t('frame.notReady')}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

/** Why nothing may be changed now, in words; null while it may. */
function useLockedWords(locked: Locked, active: ActiveRun): string | null {
  const { t } = useTranslation('dataImports');
  if (locked === null) return null;
  if (locked !== 'run_active') return t(`locked.${locked}`);
  const { run } = active;
  if (!run) return null;
  const how = run.state === 'paused' && !active.goOn ? 'pausedOnly' : run.state;
  return t(`locked.run_active.${how}`, { what: kindWords(run, t) });
}

/** The sentence of the lock and, for a run at work, what may be done with it; then how it ended. */
function Lock({ text, active }: { text: string | null; active: ActiveRun }) {
  const { t } = useTranslation(['dataImports', 'common', 'billing', 'limits']);
  const box = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const { run, ended } = active;

  useEffect(() => {
    if (!ended) return;
    setRefused(null);
    // "Cancel" went with the run, and took the focus along.
    const at = document.activeElement;
    if (at === null || at === document.body) box.current?.focus();
  }, [ended]);

  const act = async (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setRefused(null);
    try {
      await work();
    } catch (error) {
      if (errorCode(error) !== 'UNAUTHENTICATED') setRefused(said(refusalFrom(error), t));
    } finally {
      setBusy(false);
    }
  };
  const { goOn } = active;
  const isStopping = active.isCancelling;
  return (
    <div ref={box} tabIndex={-1} className="flex flex-col gap-3 outline-none empty:hidden">
      {text === null ? null : (
        <Alert role="status" data-slot="import-lock">
          <AlertDescription className="flex flex-col items-start gap-3 text-foreground">
            <span>{text}</span>
            {run ? (
              <span className="flex flex-wrap gap-2">
                {goOn && !isStopping ? (
                  <Button
                    key="go-on"
                    type="button"
                    size="sm"
                    aria-disabled={busy || undefined}
                    className="aria-disabled:opacity-50"
                    onClick={() => void act(goOn)}
                  >
                    {t('frame.resume')}
                  </Button>
                ) : null}
                <Button
                  key="cancel"
                  type="button"
                  size="sm"
                  variant="outline"
                  aria-disabled={busy || isStopping || undefined}
                  className="aria-disabled:opacity-50"
                  onClick={() => {
                    if (!isStopping) void act(active.cancel);
                  }}
                >
                  {t(isStopping ? 'frame.cancelling' : 'frame.cancel')}
                </Button>
              </span>
            ) : null}
          </AlertDescription>
        </Alert>
      )}
      {refused === null ? null : (
        <Alert variant="destructive">
          <AlertDescription>{refused}</AlertDescription>
        </Alert>
      )}
      {ended ? (
        <p role="status" data-slot="run-ended" className="text-sm">
          {t('frame.ended', { what: kindWords(ended, t), state: t(`doing.${ended.state}`) })}
          {ended.errorCode === null ? null : ` ${said(refusalOf(ended.errorCode), t)}`}
        </p>
      ) : null}
    </div>
  );
}

function OptionsPart({
  project,
  work,
  lockedText,
}: {
  project: Project;
  work: OwnWork;
  lockedText: string | null;
}) {
  const { t, i18n } = useTranslation('dataImports');
  const titleId = useId();
  // Kept after closing, so the drawer keeps what it shows while it goes; `n` starts it anew.
  const [drawer, setDrawer] = useState({ n: 0, open: false });
  const [isSaved, setIsSaved] = useState(false);
  const values = valuesOf(project.options);
  const lang = i18n.language;
  const code = values.defaultCurrency;
  const lines = {
    currency: code && t('settings.currencyName', { name: currencyName(code, lang), code }),
    country: values.defaultCountry && countryName(values.defaultCountry, lang),
    zone: values.zone.replaceAll('_', ' '),
  };
  return (
    <section
      aria-labelledby={titleId}
      data-slot="import-options"
      className="flex flex-col gap-3 rounded-xl border bg-card p-6 text-card-foreground"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={titleId} className="text-base font-bold">
          {t('settings.title')}
        </h2>
        {lockedText === null ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setIsSaved(false);
              setDrawer(({ n }) => ({ n: n + 1, open: true }));
            }}
          >
            {t('settings.change')}
          </Button>
        ) : null}
      </div>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        {(['currency', 'country', 'zone'] as const).map((line) => (
          <div key={line} className="contents">
            <dt className="text-muted-foreground max-sm:mt-1">{t(`settings.${line}`)}</dt>
            <dd>{lines[line] || t('settings.none')}</dd>
          </div>
        ))}
      </dl>
      <p role="status" className="text-sm empty:hidden">
        {isSaved ? t('settings.saved') : ''}
      </p>
      {drawer.n > 0 ? (
        <OptionsDrawer
          key={drawer.n}
          open={drawer.open}
          project={project}
          work={work}
          lockedText={lockedText}
          onClose={() => setDrawer(({ n }) => ({ n, open: false }))}
          onSaved={() => {
            setDrawer(({ n }) => ({ n, open: false }));
            setIsSaved(true);
          }}
        />
      ) : null}
    </section>
  );
}

/** The import once both keys and the run of the address are read. */
function Import({
  project,
  plan,
  opened,
  address,
  steps,
  active,
  work,
}: {
  project: Project;
  plan: Plan;
  /** The run the address names. */
  opened: Run | undefined;
  address: Address;
  steps: readonly ImportStep[];
  active: ActiveRun;
  work: OwnWork;
}) {
  const { t } = useTranslation(['dataImports', 'common']);
  const navigate = useNavigate();
  // Where it stood when it was opened: a run that ends does not take the person to another step.
  const [start] = useState(() => startStep(steps, project, plan)?.key);
  const [cameBy, setCameBy] = useState<string | null>(null);

  const ofRun = opened && stepOfKind(steps, opened.kind);
  const named = steps.find((s) => s.key === address.step);
  const shown = ofRun ?? named ?? steps.find((s) => s.key === start);
  const at = shown ? steps.indexOf(shown) : -1;
  const next = shown ? steps[at + 1] : undefined;

  const locked: Locked =
    project.state === 'closed'
      ? 'project_closed'
      : project.state === 'removing'
        ? 'project_removing'
        : active.run
          ? 'run_active'
          : null;
  const lockedText = useLockedWords(locked, active);
  const isReady = (step: ImportStep) => step.ready({ project, plan });
  const line = steps.map(
    (step): StepNavStep => ({
      key: step.key,
      label: t(step.labelKey),
      state: step === shown ? 'current' : isReady(step) ? 'done' : 'open',
      render: { to: PAGE, search: { project: project.id, step: step.key } },
    }),
  );
  // The last answer about a run is newer than the import's own list.
  const newest = active.run ?? active.ended;
  const runs = project.runs.map((r) =>
    r.id === newest?.id && isAtWork(r) ? { ...r, ...newest } : r,
  );

  return (
    <div className="flex flex-col gap-6">
      {/* Close to the name it belongs to. */}
      <p className="-mt-4">
        <Badge variant={project.state === 'open' ? 'default' : 'outline'}>
          {t(`state.${project.state}`)}
        </Badge>
      </p>
      <Lock text={lockedText} active={active} />
      {shown ? (
        <>
          <StepNav
            label={t('frame.steps')}
            doneLabel={t('frame.stepDone')}
            steps={line}
            link={StepLink}
          />
          <StepPart
            key={shown.key}
            step={shown}
            next={next}
            isReady={isReady(shown)}
            hasFocus={cameBy === shown.key}
            onNext={() => {
              if (!next) return;
              setCameBy(next.key);
              void navigate({
                to: PAGE,
                search: { project: project.id, step: next.key } as never,
              });
            }}
            projectId={project.id}
            locked={locked}
            {...(ofRun && opened ? { run: opened.id } : {})}
            {...(address.table === undefined ? {} : { table: address.table })}
          />
        </>
      ) : null}
      <OptionsPart project={project} work={work} lockedText={lockedText} />
      <Runs runs={runs} opened={ofRun ? undefined : opened} />
    </div>
  );
}

export function Frame({
  projectId,
  address,
  work,
  steps = STEPS,
  clock = browserClock,
}: {
  projectId: string;
  address: Address;
  work: OwnWork;
  steps?: readonly ImportStep[];
  clock?: Clock;
}) {
  const { t } = useTranslation(['dataImports', 'common']);
  const anew = { refetchOnMount: true, staleTime: FRESH_MS } as const;
  const project = useQuery({ ...projectQuery(projectId), ...anew }, queryClient);
  const plan = useQuery({ ...planQuery(projectId), ...anew }, queryClient);
  const active = useActiveRun(projectId, work, clock);
  const listed = project.data?.runs.find((r) => r.id === address.run);
  const isOlder = address.run !== undefined && project.data !== undefined && !listed;
  const older = useQuery(
    { ...runQuery(projectId, address.run ?? ''), enabled: isOlder },
    queryClient,
  );
  // What was done here changes the list: its order, a state, a last run.
  useEffect(
    () => () => {
      void work.cache.invalidateQueries({ queryKey: LIST_KEY });
    },
    [work],
  );

  const isGone = (error: unknown) => errorCode(error) === 'NOT_FOUND';
  if (isGone(project.error) || isGone(plan.error) || (isOlder && isGone(older.error))) {
    return <NotFound />;
  }
  const isRead = project.data !== undefined && plan.data !== undefined;
  const isWhole = isRead && (!isOlder || older.data !== undefined);
  const failed = project.isError || plan.isError || (isOlder && older.isError);
  const readAnew = () => {
    if (project.isError) void project.refetch();
    if (plan.isError) void plan.refetch();
    if (isOlder && older.isError) void older.refetch();
  };
  const state: PageState = isWhole
    ? { kind: 'ready' }
    : failed
      ? { kind: 'error', text: t('frame.loadFailed'), onRetry: readAnew }
      : { kind: 'loading' };
  return (
    <ActiveRunContext value={active}>
      {/* The name is the person's own text: any length, any letters, never markup. */}
      <div data-slot="data-import" className="flex flex-col items-start gap-3 wrap-anywhere">
        <Link to={PAGE} search={{} as never} className="text-sm underline underline-offset-4">
          {t('frame.back')}
        </Link>
        <PageFrame title={project.data?.name ?? t('frame.title')} state={state}>
          {isRead && isWhole ? (
            <>
              {failed ? (
                <Alert variant="destructive" className="mb-6">
                  <AlertDescription className="flex flex-col items-start gap-2">
                    {t('refreshFailed')}
                    <Button type="button" size="sm" variant="outline" onClick={readAnew}>
                      {t('common:tryAgain')}
                    </Button>
                  </AlertDescription>
                </Alert>
              ) : null}
              <Import
                project={project.data}
                plan={plan.data}
                opened={address.run === undefined ? undefined : (listed ?? older.data)}
                address={address}
                steps={steps}
                active={active}
                work={work}
              />
            </>
          ) : null}
        </PageFrame>
      </div>
    </ActiveRunContext>
  );
}
