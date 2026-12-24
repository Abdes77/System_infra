// The AI replies page (QU18.12): one form for all of the AI's settings, in tabs. `set` replaces
// every setting at one version, so the page has one "Save" and one "Discard"; what each tab edits
// stands in `form.ts`, the tabs in `tabs.ts`. When someone else saved in the meantime, what the
// person changed stays and is marked, and everything else shows the new settings. A chunk of its
// own; the route's loader waits for `loadData`.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Badge,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@erp/ui';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { type ReactElement, useEffect, useId, useRef, useState } from 'react';
import { api, queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import { loadFresh } from '../../../../page-data';
import { channelsQuery } from '../channel-actions';
import { mayOpen } from '../parts/access';
import { ActionButton } from '../parts/action-button';
import { ConflictNote, useConflict } from '../parts/conflict';
import { type Refusal, refusalsOf } from '../parts/error-text';
import { FailedCall } from '../parts/failed-call';
import { PageFrame } from '../parts/page-frame';
import { AS_LOADED, INBOX_KEY } from '../parts/queries';
import { QueryState } from '../parts/query-state';
import { isReadOnly, ReadOnlyNote } from '../parts/read-only';
import { useSend } from '../parts/use-send';
import type { SetupPage, SetupPageProps } from '../routes';
import type { TabProps } from './fields';
import {
  type AiAnswer,
  type AiForm,
  type AiSettings,
  type EditedKey,
  type Kept,
  keyOfPath,
  merge,
  toForm,
  toSettings,
  touchedKeys,
  withEdit,
} from './form';
import { TABS, type TabId, tabOfPath } from './tabs';

const aiSettingsQuery = () => ({
  queryKey: [...INBOX_KEY, 'ai-settings'],
  queryFn: () => api.inbox.ai.settings.get(),
});

/** Fresh settings and channels before the page shows, for a member the page lets in. */
export async function loadData(me: PageMe, client: QueryClient, entry: SetupPage): Promise<void> {
  if (!mayOpen(me, entry)) return;
  const settings = aiSettingsQuery();
  const channels = channelsQuery();
  await Promise.all([
    loadFresh(settings.queryKey, () => client.prefetchQuery(settings)),
    loadFresh(channels.queryKey, () => client.prefetchQuery(channels)),
  ]);
}

/** Leaving asks first; not on the way to the sign-in page, where nothing can be saved any more. */
const asksFirst = ({ current, next }: { current: Place; next: Place }) =>
  next.pathname !== current.pathname && next.pathname !== '/login';
type Place = { pathname: string };

/** Asks before unsaved changes are left: in the app with a dialog, else with the browser's own. */
function LeaveQuestion({ dirty }: { dirty: boolean }) {
  const { t } = useTranslation('channels');
  const leaving = useBlocker({
    shouldBlockFn: asksFirst,
    enableBeforeUnload: true,
    disabled: !dirty,
    withResolver: true,
  });
  const asked = leaving.status === 'blocked';
  // What held the focus before the dialog took it.
  const opener = useRef<Element | null>(null);
  const wasAsked = useRef(false);
  if (asked && !wasAsked.current) opener.current = document.activeElement;
  wasAsked.current = asked;
  return (
    <Dialog open={asked} onOpenChange={(open) => (open ? null : leaving.reset?.())}>
      <DialogContent
        closeLabel={t('common:close')}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const back = [opener.current, document.querySelector('[data-slot="setup-title"]')].find(
            (e) => e instanceof HTMLElement && e !== document.body && e.isConnected,
          );
          (back as HTMLElement | undefined)?.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('ai.leave.title')}</DialogTitle>
          <DialogDescription>{t('ai.leave.text')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <ActionButton variant="outline" data-action="stay" onClick={() => leaving.reset?.()}>
            {t('ai.leave.stay')}
          </ActionButton>
          <ActionButton
            variant="destructive"
            data-action="leave"
            onClick={() => leaving.proceed?.()}
          >
            {t('ai.leave.leave')}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface State {
  /** The answer the form was made from; a save names its version. */
  loaded: AiAnswer;
  form: AiForm;
  kept: Partial<Record<EditedKey, Kept>>;
}

const start = (loaded: AiAnswer): State => ({ loaded, form: toForm(loaded.settings), kept: {} });

/** The state after a conflict: a field marked `both` stays so through a second one. */
function afterConflict(state: State, fresh: AiAnswer): State {
  const { form, kept } = merge(state.loaded.settings, fresh.settings, state.form);
  for (const key of Object.keys(kept) as EditedKey[]) {
    if (state.kept[key] === 'both') kept[key] = 'both';
  }
  return { loaded: fresh, form, kept };
}

/** What the tabs themselves refuse to send. */
const problemsOf = (form: AiForm): Refusal[] =>
  TABS.flatMap((tab) => ('check' in tab ? tab.check(form) : []));

function AiSettingsForm({
  me,
  pages,
  stored,
}: {
  me: PageMe;
  pages: readonly SetupPage[];
  stored: AiAnswer;
}) {
  const { t } = useTranslation('channels');
  const base = useId();
  const [state, setState] = useState(() => start(stored));
  const [tab, setTab] = useState<TabId>('onOff');
  const [done, setDone] = useState<'saved' | 'discarded' | null>(null);
  // What was sent last: a refusal stands at its field until that field is changed.
  const [sent, setSent] = useState<AiForm | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const saving = useSend({
    mutationFn: (input: { expectedVersion: number; settings: AiSettings }) =>
      api.inbox.ai.settings.set(input),
    onSuccess: async (answer) => {
      // A reading still on its way would put the older settings back.
      await queryClient.cancelQueries({ queryKey: aiSettingsQuery().queryKey });
      queryClient.setQueryData<AiAnswer>(aiSettingsQuery().queryKey, { ...answer, issues: [] });
    },
  });
  const conflict = useConflict(saving.error, async () => {
    const fresh = await api.inbox.ai.settings.get();
    queryClient.setQueryData<AiAnswer>(aiSettingsQuery().queryKey, fresh);
    setState((now) => afterConflict(now, fresh));
  });

  const touched = touchedKeys(state.loaded.settings, state.form);
  const dirty = touched.length > 0;
  // Newer settings, read for another reason, take the place of a form nobody changed.
  if (!dirty && !saving.working && stored.version > state.loaded.version) setState(start(stored));

  const readOnly = isReadOnly(me);
  const readOnlyId = readOnly ? `${base}-read-only` : undefined;
  // Unreadable stored settings can be replaced by the defaults as they stand.
  const unreadable = state.loaded.issues.length > 0;
  const clash = conflict.state !== 'none';

  // The refusal last seen, with the form as it stood when it came.
  const [refused, setRefused] = useState<{ error: unknown; form: AiForm } | null>(null);
  const refusals = clash ? [] : refusalsOf(saving.error);
  // What the form itself found when "Save" was last pressed; 0: nothing was held back.
  const [held, setHeld] = useState(0);
  const problems = held > 0 ? problemsOf(state.form) : [];
  // Everything that stands at a field now: a refusal of the server until that field is changed.
  const standing = [
    ...problems,
    ...refusals.filter(({ path }) => {
      const key = path === undefined ? undefined : keyOfPath(path);
      return key !== undefined && sent?.values[key] === state.form.values[key];
    }),
  ];
  const refusalsUnder = (key: EditedKey) =>
    standing.filter(({ path }) => path !== undefined && keyOfPath(path) === key);
  const refusalOf = (key: EditedKey): Refusal | undefined => refusalsUnder(key)[0];
  const refusalAt = (path: string) => standing.find((refusal) => refusal.path === path);
  // What stands at a field, until the field is changed. A field that was changed while the save was
  // on its way holds another value than the refused one: that refusal stands beside "Save".
  const shown = new Set(
    refusals.flatMap(({ path }) => {
      const key = path === undefined ? undefined : keyOfPath(path);
      return path !== undefined &&
        key !== undefined &&
        sent?.values[key] === refused?.form.values[key]
        ? [path]
        : [];
    }),
  );
  const issuesOf = (id: TabId) =>
    standing.filter(({ path }) => tabOfPath(path ?? '') === id).length;

  // After a refusal the first tab with an issue opens, and the first refused field takes the focus.
  if (saving.error !== (refused?.error ?? null)) {
    setRefused(saving.error === null ? null : { error: saving.error, form: state.form });
    const first = TABS.find(({ id }) => issuesOf(id) > 0);
    if (first !== undefined) setTab(first.id);
  }
  useEffect(() => {
    if (refused === null && held === 0) return;
    const field = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    (field?.querySelector<HTMLElement>('[type="radio"]:checked') ?? field)?.focus();
  }, [refused, held]);

  // A tab opened by a link in another one, and the field in it that the link is for.
  const [goTo, setGoTo] = useState<{ selector: string } | null>(null);
  useEffect(() => {
    if (goTo !== null) form.current?.querySelector<HTMLElement>(goTo.selector)?.focus();
  }, [goTo]);

  const save = () => {
    const { form: sending, loaded } = state;
    // Nothing is sent while the form itself sees a problem: its first tab opens.
    const found = problemsOf(sending);
    if (found.length > 0) {
      saving.clear();
      setDone(null);
      setHeld((times) => times + 1);
      const first = TABS.find(({ id }) => found.some(({ path }) => tabOfPath(path ?? '') === id));
      if (first !== undefined) setTab(first.id);
      return;
    }
    setHeld(0);
    const settings = toSettings(sending);
    setSent(sending);
    setDone(null);
    saving.send({ expectedVersion: loaded.version, settings }, (answer) => {
      // What was typed while the save was on its way stays, as an unsaved change.
      setState((now) => ({
        loaded: { ...answer, issues: [] },
        form: merge(settings, answer.settings, now.form).form,
        kept: {},
      }));
      setDone('saved');
    });
  };
  const discard = () => {
    saving.clear();
    setHeld(0);
    setState(start(state.loaded));
    setDone('discarded');
  };

  const nothing = !dirty && !unreadable;
  const waits = clash && conflict.state !== 'read';
  const saveOff =
    readOnlyId ?? (waits ? `${base}-conflict` : nothing ? `${base}-state` : undefined);
  const tabProps: TabProps = {
    me,
    pages,
    form: state.form,
    edit: (key, value) => {
      setDone(null);
      setState((now) => ({ ...now, form: withEdit(now.form, key, value) }));
    },
    refusalOf,
    refusalAt,
    refusalsUnder,
    openTab: (id, selector) => {
      setTab(id as TabId);
      setGoTo({ selector });
    },
    kept: Object.fromEntries(touched.map((key) => [key, state.kept[key]])),
    readOnlyId,
  };

  return (
    <form
      ref={form}
      noValidate
      aria-label={t('menu.ai')}
      // What takes the focus is not left behind the bar at the bottom.
      className="flex flex-col gap-6 [&_button]:scroll-mb-40 [&_input]:scroll-mb-40 [&_select]:scroll-mb-40 [&_textarea]:scroll-mb-40"
      onSubmit={(event) => {
        event.preventDefault();
        if (!saving.working && saveOff === undefined) save();
      }}
    >
      {readOnlyId ? <ReadOnlyNote id={readOnlyId} /> : null}
      {unreadable ? (
        <Alert data-slot="unreadable">
          <AlertDescription className="text-foreground">
            <p>{t('ai.unreadable')}</p>
          </AlertDescription>
        </Alert>
      ) : null}
      <Tabs value={tab} onValueChange={(id) => setTab(id as TabId)} className="gap-6">
        <div className="max-w-full overflow-x-auto">
          <TabsList aria-label={t('menu.ai')} className="max-md:h-11!">
            {TABS.map(({ id }) => {
              const count = issuesOf(id);
              return (
                <TabsTrigger key={id} value={id} data-tab={id}>
                  {t(`ai.tabs.${id}`)}
                  {count > 0 ? (
                    <Badge variant="destructive" data-slot="tab-issues">
                      <span aria-hidden="true">{count}</span>
                      <span className="sr-only">{t('ai.issues', { count })}</span>
                    </Badge>
                  ) : null}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>
        {TABS.map(({ id, Tab }) => (
          // Every tab stays drawn, the closed ones hidden: a refused field can take the focus at
          // once, and a channel's change on its way still says at its row what became of it.
          <TabsContent key={id} value={id} forceMount hidden={id !== tab}>
            <Tab {...tabProps} />
          </TabsContent>
        ))}
      </Tabs>
      {/* Always in view, and with it what became of the last save. */}
      <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 border-t bg-background py-3">
        <div className="basis-full empty:hidden">
          {clash ? (
            <ConflictNote id={`${base}-conflict`} conflict={conflict} readText={t('ai.conflict')} />
          ) : (
            <FailedCall error={saving.error} shown={shown} />
          )}
        </div>
        <p
          id={`${base}-state`}
          role="status"
          data-slot="save-state"
          data-dirty={dirty || undefined}
          className="m-0 me-auto text-sm text-muted-foreground data-dirty:font-semibold data-dirty:text-foreground"
        >
          {t(`ai.state.${dirty ? 'unsaved' : (done ?? 'clean')}`)}
        </p>
        <div className="flex gap-2">
          <ActionButton
            variant="outline"
            data-action="discard"
            working={saving.working}
            offBecause={dirty ? undefined : `${base}-state`}
            onClick={discard}
          >
            {t('ai.discard')}
          </ActionButton>
          <ActionButton
            type="submit"
            data-action="save"
            working={saving.working}
            workingLabel={t('saving')}
            offBecause={saveOff}
          >
            {t('common:save')}
          </ActionButton>
        </div>
      </div>
      <LeaveQuestion dirty={dirty} />
    </form>
  );
}

function AiSettingsSection({ me, pages }: { me: PageMe; pages: readonly SetupPage[] }) {
  const query = useQuery({ ...aiSettingsQuery(), ...AS_LOADED }, queryClient);
  return (
    <QueryState query={query}>
      {(stored) => <AiSettingsForm me={me} pages={pages} stored={stored} />}
    </QueryState>
  );
}

export function AiPage(props: SetupPageProps): ReactElement | null {
  const { t } = useTranslation('channels');
  return (
    <PageFrame {...props} intro={t('ai.intro')}>
      {(me) => <AiSettingsSection me={me} pages={props.pages} />}
    </PageFrame>
  );
}
