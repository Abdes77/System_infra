// `/settings/personal`: what members may change for themselves (the personal layer,
// docs/design/part-47.md section 8). For the company: a switch for each part it has. With the part
// `layout`: the menu entries nobody may hide. For a user who also holds `manageMembers`: the members
// the layer is off for. Who sees it is `personalSettingsParts`; everyone else gets the not-found
// page and nothing is read. The values are the settings `personal.*`, read and written through
// `api.settings.module`; what is drawn is always what the server answered last. What the page sends
// is the work of whoever opened it (`ownWork`): left open, it sends nothing as the next to sign in.
//
// The list of members is the admin's own. Nothing here tells, or asks, whether a colleague has
// changed anything for themselves: all members are offered alike.
import type { ResolvedNavItem } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Label,
  Switch,
} from '@erp/ui';
import { type QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { api, configQuery, errorCode, meQuery, queryClient } from '../../api';
import { type OwnWork, ownWork } from '../../own-api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { PERSONAL_PARTS, type PersonalPart, personalSettingsParts } from './personal-access';

const MODULE = 'personal';
const KEEP_VISIBLE = 'keep_visible';
const OFF_FOR = 'off_for';

type View = Awaited<ReturnType<typeof api.settings.module.get>>;
type Setting = View['settings'][number];
type Member = Awaited<ReturnType<typeof api.members.list>>['members'][number];

const VIEW_KEY = ['settings-module', MODULE] as const;
const viewQuery = () => ({
  queryKey: VIEW_KEY,
  queryFn: () => api.settings.module.get({ module: MODULE }),
});
const PEOPLE_KEY = ['settings-personal-members'] as const;
const peopleQuery = () => ({ queryKey: PEOPLE_KEY, queryFn: () => api.members.list() });

const listsMembers = (me: PageMe | undefined): boolean => me?.grants.manageMembers === true;

/**
 * The route's data loader (`pageChunk` calls it once this chunk is in): the settings, and the
 * members for whoever may see them, fresh before the page shows.
 */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (personalSettingsParts(me).length === 0) return;
  await Promise.all([
    loadFresh(VIEW_KEY, () => client.prefetchQuery(viewQuery())),
    listsMembers(me) ? loadFresh(PEOPLE_KEY, () => client.prefetchQuery(peopleQuery())) : undefined,
  ]);
}

const SELECT =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

/** The ids a list setting holds, as they are stored. */
const idsOf = (setting: Setting): string[] =>
  Array.isArray(setting.value) ? setting.value.filter((id) => typeof id === 'string') : [];
/** The setting takes ids in any letters and keeps them as sent; they name the same thing. */
const sameId = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
/** How many ids the list takes, as the server's answer says; the server refuses more in any case. */
const mostOf = (setting: Setting): number =>
  typeof setting.field.maxItems === 'number' ? setting.field.maxItems : Number.POSITIVE_INFINITY;

type Change = { key: string; value: boolean | string[]; expectedVersion: number | null };
/** Stores one setting; `done` runs once it is stored. */
type Write = (setting: Setting, value: Change['value'], done?: () => void) => void;

/**
 * The one save of the page, in the name of whoever `work` is of: once somebody else is signed in it
 * sends nothing, and what follows a save touches nothing of theirs. It ends once the settings and
 * the configuration were read again, also after a refusal, so what is said about it stands beside
 * the newest values.
 */
function useSave(work: OwnWork) {
  const save = useMutation(
    {
      mutationFn: (change: Change) => work.api.settings.module.set({ module: MODULE, ...change }),
      onSettled: async () => {
        await Promise.all([
          work.cache.invalidateQueries({ queryKey: VIEW_KEY }),
          work.cache.invalidateQueries({ queryKey: configQuery().queryKey }),
        ]);
      },
    },
    queryClient,
  );
  /** Set at the click: a second one before the controls are drawn disabled sends nothing. */
  const sending = useRef(false);
  /** The control that had the focus, which a disabled control loses. */
  const focused = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (save.isPending) return;
    sending.current = false;
    const from = focused.current;
    focused.current = null;
    if (!from || (document.activeElement !== document.body && document.activeElement !== from)) {
      return;
    }
    if (from.isConnected && !from.matches(':disabled')) from.focus();
    // A removed row, or a button with nothing left to do: on to the list it belonged to.
    else document.getElementById('personal-off-for')?.focus();
  }, [save.isPending, save.submittedAt]);

  const write: Write = (setting, value, done) => {
    if (sending.current) return;
    sending.current = true;
    focused.current = document.activeElement as HTMLElement | null;
    save.mutate(
      { key: setting.key, value, expectedVersion: setting.tenantVersion },
      { onSuccess: done },
    );
  };
  return { save, write };
}

type Save = ReturnType<typeof useSave>['save'];

export function PersonalSettingsPage() {
  const { t } = useTranslation('shell');
  // The shell's page runtime has a query client of its own: the page reads from the app's client,
  // where the loader put its data and which the menu follows too.
  const me = useQuery(meQuery(), queryClient);
  const parts = personalSettingsParts(me.data);
  const allowed = parts.length > 0;
  const withMembers = allowed && listsMembers(me.data);
  // What the loader met is drawn, an error too; it is not asked twice.
  const loaded = { refetchOnMount: false, retryOnMount: false };
  const view = useQuery({ ...viewQuery(), ...loaded, enabled: allowed }, queryClient);
  const people = useQuery({ ...peopleQuery(), ...loaded, enabled: withMembers }, queryClient);
  const config = useQuery({ ...configQuery(), enabled: allowed }, queryClient);
  // Taken once, as the page opens: the shell draws it anew for another user.
  const [work] = useState(ownWork);
  const { save, write } = useSave(work);

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const setting = (key: string) => view.data?.settings.find((s) => s.key === key);
  const keep = parts.includes('layout') ? setting(KEEP_VISIBLE) : undefined;
  const offFor = withMembers ? setting(OFF_FOR) : undefined;

  return (
    <section className="flex max-w-4xl flex-col gap-6" aria-labelledby="personal-title">
      <div className="flex flex-col gap-1">
        <h1 id="personal-title" className="text-xl font-semibold">
          {t('personal.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('personal.intro')}</p>
      </div>
      {view.isError ? (
        // Also when the values could not be read again after a save: older ones are not shown.
        <LoadFailed
          text={t('personal.loadFailed')}
          busy={view.isFetching}
          onRetry={() => void view.refetch()}
        />
      ) : !view.data ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('personal.loading')}
        </p>
      ) : (
        <>
          <Parts parts={parts} setting={setting} save={save} write={write} />
          {keep && config.data ? (
            <KeepVisible
              setting={keep}
              navigation={config.data.config.navigation}
              save={save}
              write={write}
            />
          ) : null}
          {offFor ? (
            <OffFor
              setting={offFor}
              members={people.isError ? undefined : people.data?.members}
              failed={people.isError}
              reading={people.isFetching}
              onRetry={() => void people.refetch()}
              save={save}
              write={write}
            />
          ) : null}
        </>
      )}
    </section>
  );
}

function LoadFailed(props: { text: string; busy: boolean; onRetry: () => void }) {
  const { t } = useTranslation('common');
  return (
    <Alert variant="destructive">
      <AlertDescription className="flex flex-col items-start gap-2">
        <span>{props.text}</span>
        <Button type="button" variant="outline" disabled={props.busy} onClick={props.onRetry}>
          {t('tryAgain')}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

/** What the last save came to, said in the card whose setting it was. */
function SaveNote({ save, keys }: { save: Save; keys: readonly string[] }) {
  const { t } = useTranslation('shell');
  const mine = save.variables !== undefined && keys.includes(save.variables.key);
  // Not a failed save: the session ended, or somebody else is signed in (`work.api`).
  const failed = save.isError && errorCode(save.error) !== 'UNAUTHENTICATED';
  return (
    <>
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {mine && save.isPending ? t('common:saving') : null}
        {mine && save.isSuccess ? t('personal.saved') : null}
      </p>
      {mine && failed ? (
        <Alert variant="destructive">
          <AlertDescription>
            {t(errorCode(save.error) === 'CONFLICT' ? 'personal.conflict' : 'personal.saveFailed')}
          </AlertDescription>
        </Alert>
      ) : null}
    </>
  );
}

function Parts(props: {
  parts: PersonalPart[];
  setting: (key: string) => Setting | undefined;
  save: Save;
  write: Write;
}) {
  const { t } = useTranslation('shell');
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t('personal.partsTitle')}</h2>
        </CardTitle>
        <CardDescription>{t('personal.partsHelp')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {props.parts.map((part) => {
          const setting = props.setting(part);
          if (!setting) return null;
          return (
            <div key={part} className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <Label htmlFor={`personal-${part}`}>{t(`personal.${part}`)}</Label>
                <p id={`personal-${part}-help`} className="text-sm text-muted-foreground">
                  {t(`personal.${part}Help`)}
                </p>
              </div>
              <Switch
                id={`personal-${part}`}
                aria-describedby={`personal-${part}-help`}
                checked={setting.value === true}
                disabled={props.save.isPending}
                onCheckedChange={(checked) => props.write(setting, checked)}
              />
            </div>
          );
        })}
        <SaveNote save={props.save} keys={PERSONAL_PARTS} />
      </CardContent>
    </Card>
  );
}

/** The entries of a menu, each with its depth, in the order they are drawn. */
const flat = (items: ResolvedNavItem[], depth = 0): { item: ResolvedNavItem; depth: number }[] =>
  items.flatMap((item) => [{ item, depth }, ...flat(item.children, depth + 1)]);

function KeepVisible(props: {
  setting: Setting;
  navigation: ResolvedNavItem[];
  save: Save;
  write: Write;
}) {
  const { t, i18n } = useTranslation('shell');
  const { setting, save, write } = props;
  const kept = idsOf(setting);
  const entries = flat(props.navigation);
  const full = kept.length >= mostOf(setting);
  // Blocks, and entries this admin does not see: they have no name here, and stay in the list.
  const others = kept.filter((id) => !entries.some(({ item }) => sameId(item.id, id)));
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{t('personal.keepVisible')}</h2>
        </CardTitle>
        <CardDescription>{t('personal.keepIntro')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('personal.keepEmpty')}</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {entries.map(({ item, depth }) => {
              const checked = kept.some((id) => sameId(id, item.id));
              const id = `personal-keep-${item.id}`;
              return (
                <li
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
                  style={{ paddingInlineStart: `${depth}rem` }}
                >
                  <span id={`${id}-name`} className="min-w-0 text-sm font-medium break-words">
                    {text(item.label, i18n.language)}
                  </span>
                  <span className="flex items-center gap-2">
                    <Checkbox
                      id={id}
                      aria-labelledby={`${id}-label ${id}-name`}
                      checked={checked}
                      disabled={save.isPending || (full && !checked)}
                      onCheckedChange={(on) =>
                        write(
                          setting,
                          on === true
                            ? [...kept, item.id]
                            : kept.filter((other) => !sameId(other, item.id)),
                        )
                      }
                    />
                    <Label id={`${id}-label`} htmlFor={id} className="font-normal">
                      {t('personal.keepEntry')}
                    </Label>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {others.length > 0 ? (
          <p data-slot="personal-keep-others" className="text-sm text-muted-foreground">
            {t('personal.keepOthers', { count: others.length })}
          </p>
        ) : null}
        {full ? (
          <p className="text-sm text-muted-foreground">
            {t('personal.keepFull', { most: mostOf(setting) })}
          </p>
        ) : null}
        <SaveNote save={save} keys={[KEEP_VISIBLE]} />
      </CardContent>
    </Card>
  );
}

const labelOf = (member: Member): string =>
  member.name ? `${member.name} (${member.email})` : member.email;

function OffFor(props: {
  setting: Setting;
  /** Unset until they are known: an id is never drawn in place of a name. */
  members: Member[] | undefined;
  failed: boolean;
  reading: boolean;
  onRetry: () => void;
  save: Save;
  write: Write;
}) {
  const { t } = useTranslation('shell');
  const { setting, members, save, write } = props;
  const [adding, setAdding] = useState('');
  const listed = idsOf(setting);
  const full = listed.length >= mostOf(setting);
  const free = (members ?? []).filter((m) => !listed.some((id) => sameId(id, m.userId)));
  const chosen = free.find((m) => m.userId === adding)?.userId ?? '';
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2 id="personal-off-for" tabIndex={-1}>
            {t('personal.offFor')}
          </h2>
        </CardTitle>
        <CardDescription>{t('personal.offForHelp')}</CardDescription>
        <CardDescription>{t('personal.offForNote')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {props.failed ? (
          <LoadFailed
            text={t('personal.membersFailed')}
            busy={props.reading}
            onRetry={props.onRetry}
          />
        ) : !members ? (
          <p role="status" className="text-sm text-muted-foreground">
            {t('personal.membersLoading')}
          </p>
        ) : (
          <>
            {listed.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('personal.offForEmpty')}</p>
            ) : (
              <ul aria-labelledby="personal-off-for" className="flex flex-col divide-y">
                {listed.map((id) => {
                  const member = members.find((m) => sameId(m.userId, id));
                  const name = member ? labelOf(member) : t('personal.former');
                  return (
                    <li key={id} className="flex items-center justify-between gap-4 py-2">
                      <span className="min-w-0 text-sm break-words">{name}</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={save.isPending}
                        aria-label={`${t('personal.remove')}: ${name}`}
                        onClick={() =>
                          write(
                            setting,
                            listed.filter((other) => other !== id),
                          )
                        }
                      >
                        {t('personal.remove')}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
            {full ? (
              <p className="text-sm text-muted-foreground">
                {t('personal.offForFull', { most: mostOf(setting) })}
              </p>
            ) : (
              <div className="flex max-w-md flex-wrap items-end gap-2">
                <div className="flex min-w-0 flex-[1_1_12rem] flex-col gap-2">
                  <Label htmlFor="personal-add-member">{t('personal.offForMember')}</Label>
                  <select
                    id="personal-add-member"
                    className={SELECT}
                    disabled={save.isPending || free.length === 0}
                    value={chosen}
                    onChange={(e) => setAdding(e.target.value)}
                  >
                    <option value="">{t('personal.chooseMember')}</option>
                    {free.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {labelOf(m)}
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  type="button"
                  disabled={save.isPending || chosen === ''}
                  onClick={() => write(setting, [...listed, chosen], () => setAdding(''))}
                >
                  {t('personal.addMember')}
                </Button>
              </div>
            )}
          </>
        )}
        <SaveNote save={save} keys={[OFF_FOR]} />
      </CardContent>
    </Card>
  );
}
