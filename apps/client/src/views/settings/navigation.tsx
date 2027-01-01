// `/settings/navigation`: which navigation the workspace shows (owner's mockup 21 v2,
// autobuild/designs/vanyre/mockups/NavSettingsV2.dc.html). For the desktop and for the phone apart:
// the side menu, the bottom bar, or both (one of the two is always on). Below, the members who
// have a choice of their own. For a user who holds `customize` in a workspace with the feature
// `settings.module`; everyone else gets the not-found page. The values are the settings
// `shell.navigation.*`, read and written through `api.settings.module`; the list of members comes
// from `api.members.list` and is shown to a user who also holds `manageMembers`.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Label,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { api, errorCode, meQuery, queryClient } from '../../api';
import { cachedMe, loadFresh } from '../../page-data';
import { NotFound } from '../not-found';

const MODULE = 'shell';
const DEVICES = ['desktop', 'mobile'] as const;
type Device = (typeof DEVICES)[number];
const MODES = ['side', 'bottom', 'both'] as const;
type Mode = (typeof MODES)[number];
/** The most members with a choice of their own (`NAVIGATION_MEMBERS_MAX` of the server). */
const MEMBERS_MAX = 100;
const MEMBERS_KEY = 'navigation.members';

interface MemberChoice {
  user: string;
  desktop: Mode | null;
  mobile: Mode | null;
}

const SELECT =
  'h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50';

const isMode = (value: unknown): value is Mode => MODES.includes(value as Mode);

/** The mode of two switches; `null` when both are off, which the page never stores. */
function modeOf(side: boolean, bottom: boolean): Mode | null {
  if (side && bottom) return 'both';
  if (side) return 'side';
  return bottom ? 'bottom' : null;
}

const VIEW_KEY = ['settings-module', MODULE] as const;
const viewQuery = () => ({
  queryKey: VIEW_KEY,
  queryFn: () => api.settings.module.get({ module: MODULE }),
});
const PEOPLE_KEY = ['settings-navigation-members'] as const;
const peopleQuery = () => ({ queryKey: PEOPLE_KEY, queryFn: () => api.members.list() });

const mayOpen = (me: ReturnType<typeof cachedMe>) =>
  me?.features.includes('settings.module') === true && me.grants.customize === true;

export function NavigationSettingsPage() {
  const { t } = useTranslation('shell');
  const { t: tr } = useTranslation('records');
  const me = useQuery(meQuery());
  const allowed = mayOpen(me.data);
  const listsMembers = allowed && me.data?.grants.manageMembers === true;
  // The shell's page runtime has a query client of its own: the settings are read from the app's
  // client, where the loader put them.
  const view = useQuery({ ...viewQuery(), enabled: allowed }, queryClient);
  const people = useQuery({ ...peopleQuery(), enabled: listsMembers }, queryClient);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<'saved' | 'saveFailed' | 'conflict' | null>(null);
  const [adding, setAdding] = useState('');

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const entry = (key: string) => view.data?.settings.find((s) => s.key === key);
  const modeFor = (device: Device): Mode => {
    const value = entry(`navigation.${device}`)?.value;
    return isMode(value) ? value : 'side';
  };
  const stored = entry(MEMBERS_KEY)?.value;
  const choices: MemberChoice[] = Array.isArray(stored) ? (stored as MemberChoice[]) : [];

  /** Stores one setting, then reads the settings and `me` again so the shell follows at once. */
  async function save(key: string, value: unknown): Promise<void> {
    setBusy(true);
    setNote(null);
    try {
      await api.settings.module.set({
        module: MODULE,
        key,
        value,
        expectedVersion: entry(key)?.tenantVersion ?? null,
      });
      setNote('saved');
    } catch (error) {
      setNote(errorCode(error) === 'CONFLICT' ? 'conflict' : 'saveFailed');
    } finally {
      await queryClient.invalidateQueries({ queryKey: VIEW_KEY });
      await queryClient.invalidateQueries({ queryKey: ['me'] });
      setBusy(false);
    }
  }

  const saveChoices = (next: MemberChoice[]) => save(MEMBERS_KEY, next);
  const nameOf = (userId: string) => {
    if (!people.data)
      return tr(listsMembers && !people.isError ? 'user.loading' : 'user.unavailable');
    const person = people.data.members.find((m) => m.userId === userId);
    return person ? person.name || person.email : t('personal.former');
  };
  // Rows with the same words (two former members, names that are not here) are told apart by number.
  const rowNames = choices.map((c) => nameOf(c.user));
  const rowName = (index: number): string => {
    const name = rowNames[index] ?? '';
    const alone = rowNames.filter((other) => other === name).length === 1;
    return alone ? name : tr('user.numbered', { name, n: index + 1 });
  };
  const free = (people.data?.members ?? []).filter(
    (m) => !choices.some((c) => c.user === m.userId),
  );

  return (
    <section className="flex max-w-4xl flex-col gap-6" aria-labelledby="navigation-title">
      <div className="flex flex-col gap-1">
        <h1 id="navigation-title" className="text-xl font-semibold">
          {t('navigation.title')}
        </h1>
        <p className="text-sm text-muted-foreground">{t('navigation.intro')}</p>
        <p className="text-sm">
          <Link
            to={'/settings/modules' as string}
            className="inline-flex items-center underline max-md:min-h-11"
          >
            {t('moduleSettings.all')}
          </Link>
        </p>
      </div>

      {view.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t('navigation.loadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {view.isPending && !view.isError ? (
        <p className="text-sm text-muted-foreground">{t('navigation.loading')}</p>
      ) : null}
      <p
        role="status"
        data-slot="navigation-note"
        className="min-h-5 text-sm text-muted-foreground"
      >
        {note ? t(`navigation.${note}`) : ''}
      </p>

      {view.data ? (
        <div className="grid gap-4 md:grid-cols-2">
          {DEVICES.map((device) => {
            const mode = modeFor(device);
            const side = mode !== 'bottom';
            const bottom = mode !== 'side';
            const change = (nextSide: boolean, nextBottom: boolean) => {
              const next = modeOf(nextSide, nextBottom);
              if (next && next !== mode) void save(`navigation.${device}`, next);
            };
            return (
              <Card key={device} data-navigation-device={device} data-navigation-mode={mode}>
                <CardHeader>
                  <CardTitle>{t(`navigation.${device}`)}</CardTitle>
                  <CardDescription>{t(`navigation.${device}Help`)}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor={`navigation-${device}-side`}>
                        {t('navigation.sideMenu')}
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        {t('navigation.sideMenuHelp')}
                      </p>
                    </div>
                    <Switch
                      id={`navigation-${device}-side`}
                      checked={side}
                      // The only one that is on stays on.
                      disabled={busy || (side && !bottom)}
                      onCheckedChange={(checked) => change(checked, bottom)}
                    />
                  </div>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor={`navigation-${device}-bottom`}>
                        {t('navigation.bottomBar')}
                      </Label>
                      <p className="text-sm text-muted-foreground">
                        {t('navigation.bottomBarHelp')}
                      </p>
                    </div>
                    <Switch
                      id={`navigation-${device}-bottom`}
                      checked={bottom}
                      disabled={busy || (bottom && !side)}
                      onCheckedChange={(checked) => change(side, checked)}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">{t('navigation.oneNeeded')}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : null}

      {view.data && listsMembers ? (
        <div className="flex flex-col gap-3" data-slot="navigation-members">
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-semibold">{t('navigation.members')}</h2>
            <p className="text-sm text-muted-foreground">{t('navigation.membersHelp')}</p>
          </div>
          {choices.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('navigation.noMembers')}</p>
          ) : (
            <Table aria-label={t('navigation.members')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('navigation.member')}</TableHead>
                  <TableHead>{t('navigation.desktop')}</TableHead>
                  <TableHead>{t('navigation.mobile')}</TableHead>
                  <TableHead>
                    <span className="sr-only">{t('navigation.remove')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {choices.map((choice, index) => (
                  <TableRow key={choice.user} data-navigation-member={choice.user}>
                    <TableCell>{rowName(index)}</TableCell>
                    {DEVICES.map((device) => (
                      <TableCell key={device}>
                        <select
                          className={SELECT}
                          aria-label={`${rowName(index)}: ${t(`navigation.${device}`)}`}
                          disabled={busy}
                          value={choice[device] ?? ''}
                          onChange={(e) => {
                            const value = e.target.value;
                            void saveChoices(
                              choices.map((c) =>
                                c.user === choice.user
                                  ? { ...c, [device]: isMode(value) ? value : null }
                                  : c,
                              ),
                            );
                          }}
                        >
                          <option value="">{t('navigation.workspaceDefault')}</option>
                          {MODES.map((m) => (
                            <option key={m} value={m}>
                              {t(`navigation.modes.${m}`)}
                            </option>
                          ))}
                        </select>
                      </TableCell>
                    ))}
                    <TableCell className="text-end">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        aria-label={`${t('navigation.remove')}: ${rowName(index)}`}
                        onClick={() =>
                          void saveChoices(choices.filter((c) => c.user !== choice.user))
                        }
                      >
                        {t('navigation.remove')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {choices.length >= MEMBERS_MAX ? (
            <p className="text-sm text-muted-foreground">{t('navigation.tooMany')}</p>
          ) : (
            <div className="flex max-w-md items-end gap-2">
              <div className="flex flex-1 flex-col gap-2">
                <Label htmlFor="navigation-add-member">{t('navigation.addMember')}</Label>
                <select
                  id="navigation-add-member"
                  className={SELECT}
                  disabled={busy || free.length === 0}
                  value={adding}
                  onChange={(e) => setAdding(e.target.value)}
                >
                  <option value="">{t('navigation.chooseMember')}</option>
                  {free.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name || m.email}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                type="button"
                disabled={busy || adding === ''}
                onClick={() => {
                  const user = adding;
                  setAdding('');
                  void saveChoices([...choices, { user, desktop: null, mobile: null }]);
                }}
              >
                {t('navigation.addMember')}
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}

/**
 * The route's data loader (`pageChunk` calls it once this chunk is in): the settings, fresh, before
 * the page shows, for the user the page lets in.
 */
export async function loadData(): Promise<void> {
  const me = cachedMe();
  if (!mayOpen(me)) return;
  await loadFresh(VIEW_KEY, () => queryClient.prefetchQuery(viewQuery()));
  if (me?.grants.manageMembers === true) {
    await loadFresh(PEOPLE_KEY, () => queryClient.prefetchQuery(peopleQuery()));
  }
}
