// `/settings/members`: the people of the workspace, their roles and open invitations, the seats
// used and the limit; a member can be signed out of the workspace (`signin.sessionsEnd`). Only for a
// user who holds `manageMembers`; everyone else gets the not-found page. Data comes only from
// `api.members.*` and `api.signin.*`; every change of the listing is shown at once and put back when
// the API refuses it.
import { isMemberRole, isPortalRole } from '@erp/config';
import { type LocalizedText, text, useTranslation } from '@erp/i18n';
import { ownCache } from '@erp/runtime';
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { problemOf } from '@erp/ui/problem';
import { type QueryClient, useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { type FormEvent, lazy, Suspense, useRef, useState } from 'react';
import { api, configQuery, errorCode, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { NotFound } from '../not-found';
import { Question } from '../question';
import { orgDeps } from './org-deps';
import { rulesQuery } from './sign-in/queries';

type Listing = Awaited<ReturnType<typeof api.members.list>>;
type Member = Listing['members'][number];
type Role = { id: string; name: LocalizedText; audience?: 'portal' | undefined };

// The dialog "Units and groups" is its own chunk and only loaded for a workspace with `org.units`.
const MemberOrg = lazy(() => import('./member-org'));

const KEY = ['members'] as const;
const membersQuery = () => ({ queryKey: KEY, queryFn: () => api.members.list() });

/**
 * The route's data loader (`pageChunk` calls it once this chunk is in): fresh members before the
 * page shows, for the user the page lets in (its check, copied) and nobody else (TNAV2S04). The
 * configuration the page reads is already in the app's client (the sign-in check put it there).
 */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (me.grants.manageMembers !== true) return;
  await loadFresh(KEY, () => client.prefetchQuery(membersQuery()));
}

/**
 * The keys (under `shell:members.errors`) for what the API refused with. The long codes are those
 * of the sign-in library, which an invitation is refused with.
 */
export const MEMBER_PROBLEMS = {
  SEAT_LIMIT: 'seatLimit',
  NOT_FOUND: 'notFound',
  FORBIDDEN: 'forbidden',
  'VALIDATION:already_invited': 'alreadyInvited',
  'VALIDATION:user_is_already_invited_to_this_organization': 'alreadyInvited',
  'VALIDATION:already_a_member': 'alreadyMember',
  'VALIDATION:user_is_already_a_member_of_this_organization': 'alreadyMember',
  'VALIDATION:invalid_email': 'invalidEmail',
  'VALIDATION:unknown_role': 'unknownRole',
  'VALIDATION:portal_role': 'portalRole',
  'VALIDATION:self': 'self',
  'VALIDATION:exceeds_own_rights': 'exceeds',
  'VALIDATION:last_admin': 'lastAdmin',
  'VALIDATION:out_of_range': 'tooManyRoles',
} as const;

/** The text of a refused change; the seats read 0 when the answer does not name them. */
export function memberProblem(error: unknown) {
  const { key, values } = problemOf(error, MEMBER_PROBLEMS);
  return { key, values: { used: values?.used ?? 0, limit: values?.limit ?? 0 } };
}

type Problem = { key: string; values?: ReturnType<typeof memberProblem>['values'] };
/** What a refusal says of a choice of roles: under a role, and above all of them. */
interface RolesRefused {
  roleIds: readonly string[];
  /** The fields that such a role opens beside the others: their ids, empty for one not to be named. */
  opened?: ReadonlyMap<string, readonly string[]>;
  above: readonly Problem[];
}
const NOT_REFUSED: RolesRefused = { roleIds: [], above: [] };

/** An issue of a refusal, as far as it is read here. */
interface Refused {
  path?: string;
  code?: string;
  message?: string;
  fieldId?: string;
}

/**
 * What the API refused of a choice of roles, null when it refused something else. A role that is not
 * among the choices (`offered`) is not named: the sentence above the list stands for it.
 */
function rolesRefused(error: unknown, offered: readonly Role[]): RolesRefused | null {
  if (errorCode(error) !== 'VALIDATION') return null;
  const issues = (error as { data?: { issues?: Refused[] } }).data?.issues ?? [];
  const roleIds = new Set<string>();
  const above = new Set<string>();
  const opened = new Map<string, string[]>();
  for (const { path = '', code, message, fieldId } of issues) {
    if (code === 'last_admin') above.add('lastAdmin');
    if (code === 'out_of_range' && path === 'roleIds') above.add('tooManyRoles');
    if (code === 'portal_role') above.add('portalRole');
    if (code !== 'exceeds_own_rights') continue;
    const id = path.replace(/^roleIds\./, '');
    if (message === 'field_opened' && offered.some((r) => r.id === id)) {
      opened.set(id, [...(opened.get(id) ?? []), ...(fieldId ? [fieldId] : [])]);
    }
    if (offered.some((r) => r.id === id)) roleIds.add(id);
    else above.add('exceeds');
  }
  if (roleIds.size + above.size === 0) return null;
  return { roleIds: [...roleIds], opened, above: [...above].map((key) => ({ key })) };
}

/** A choice was changed: what was said of that role, and of the whole choice, holds no longer. */
const afterChoice = (said: RolesRefused, roleId: string): RolesRefused => ({
  roleIds: said.roleIds.filter((id) => id !== roleId),
  ...(said.opened && { opened: said.opened }),
  above: [],
});

type Notice =
  | { kind: 'error'; error: unknown }
  | { kind: 'done'; email: string }
  | { kind: 'signedOut'; name: string; ended: number }
  | null;

const nameOf = (member: Member): string => member.name || member.email;
/** The button that opens a member's menu: it gets the keyboard back after a question. */
const menuId = (member: Member): string => `member-menu-${member.userId}`;

/** A change to the listing: shown at once, put back when the call fails, refetched afterwards. */
function useChange<V, R>(
  run: (variables: V) => Promise<R>,
  patch: (current: Listing, variables: V) => Listing,
  onResult: (notice: Notice, variables: V) => void,
) {
  return useMutation({
    mutationFn: run,
    onMutate: async (variables: V) => {
      // The listing lives in the app's client, where the route's loader put it. A call that ends
      // after somebody else signed in puts nothing back into it.
      const client = ownCache(queryClient);
      await client.cancelQueries({ queryKey: KEY });
      const previous = client.getQueryData<Listing>(KEY);
      if (previous) client.setQueryData<Listing>(KEY, patch(previous, variables));
      return { client, previous };
    },
    onError: (error, variables, context) => {
      if (context?.previous) context.client.setQueryData<Listing>(KEY, context.previous);
      onResult({ kind: 'error', error }, variables);
    },
    onSuccess: (_result, variables) => onResult(null, variables),
    onSettled: () => {
      // What Check access kept of a person is asked anew after a change.
      void queryClient.invalidateQueries({ queryKey: ['access'] });
      return queryClient.invalidateQueries({ queryKey: KEY });
    },
  });
}

function RoleChoices({
  idPrefix,
  roles,
  value,
  onChange,
  refused,
  fieldName,
  disabled = false,
  lang,
}: {
  idPrefix: string;
  roles: Role[];
  value: string[];
  onChange: (next: string[], changed: string) => void;
  refused: RolesRefused;
  /** The name of a field, for a refusal that is about one. */
  fieldName: (id: string) => string | undefined;
  disabled?: boolean;
  lang: string;
}) {
  const { t } = useTranslation('shell');
  const sayRefused = (opened: readonly string[] | undefined): string => {
    if (opened === undefined) return t('members.errors.exceedsRole');
    const names = opened.flatMap((id) => fieldName(id) ?? []);
    return names.length === 0
      ? t('members.errors.opensHidden')
      : t('members.errors.opensField', { field: names.join(', ') });
  };
  return (
    <>
      {refused.above.map(({ key, values }) => (
        <p key={key} role="alert" data-slot="roles-refused" className="text-sm text-destructive">
          {t(`members.errors.${key}`, values ?? {})}
        </p>
      ))}
      <div className="flex flex-wrap gap-4">
        {roles.filter(isMemberRole).map((role) => {
          const id = `${idPrefix}-${role.id}`;
          const says = refused.roleIds.includes(role.id);
          return (
            <div key={role.id} className="flex min-w-0 flex-col gap-1">
              <div className="flex items-center gap-2">
                <Checkbox
                  id={id}
                  checked={value.includes(role.id)}
                  disabled={disabled}
                  aria-describedby={says ? `${id}-refused` : undefined}
                  onCheckedChange={(on) =>
                    onChange(
                      on === true ? [...value, role.id] : value.filter((r) => r !== role.id),
                      role.id,
                    )
                  }
                />
                <Label htmlFor={id}>{text(role.name, lang)}</Label>
              </div>
              {says ? (
                <p
                  id={`${id}-refused`}
                  role="alert"
                  data-slot="role-refused"
                  className="text-sm text-destructive"
                >
                  {sayRefused(refused.opened?.get(role.id))}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

const sameSet = (a: string[], b: string[]) =>
  a.length === b.length && a.every((x) => b.includes(x));

export function MembersPage() {
  const { t, i18n } = useTranslation('shell');
  const me = useQuery(meQuery());
  // The shell's page runtime has a query client of its own: the configuration and the members are
  // read from the app's client, where the sign-in check and the loader put them (no second
  // request; an error the loader met is drawn as it is).
  const config = useQuery(configQuery(), queryClient);
  const allowed = me.data?.grants.manageMembers === true;
  const listing = useQuery(
    { ...membersQuery(), enabled: allowed, refetchOnMount: false, retryOnMount: false },
    queryClient,
  );
  // The sign-in rules, with the feature or kept from before: only then is there a page to lead to.
  const rules = useQuery(
    { ...rulesQuery(), enabled: allowed, refetchOnMount: true, retryOnMount: true },
    queryClient,
  );
  const [notice, setNotice] = useState<Notice>(null);
  const [email, setEmail] = useState('');
  const [inviteRoles, setInviteRoles] = useState<string[]>([]);
  const [editing, setEditing] = useState<Member | null>(null);
  const [editRoles, setEditRoles] = useState<string[]>([]);
  /** What was refused, in the invitation form and in the dialog. */
  const [inviteRefused, setInviteRefused] = useState(NOT_REFUSED);
  const [editRefused, setEditRefused] = useState(NOT_REFUSED);
  // The dialog as it is when an answer comes: it may be closed, or open for somebody else.
  const dialogOf = useRef<Member | null>(null);
  dialogOf.current = editing;
  const [removing, setRemoving] = useState<Member | null>(null);
  const [signingOut, setSigningOut] = useState<Member | null>(null);
  const [orgFor, setOrgFor] = useState<Member | null>(null);

  const roles: Role[] = config.data?.config.roles ?? [];
  const fieldName = (id: string): string | undefined => {
    const types = config.data?.config.recordTypes ?? [];
    const field = types.flatMap((type) => type.fields).find((f) => f.id === id);
    return field && (text(field.name, lang) || field.key);
  };
  const offered = roles.filter(isMemberRole);

  const invite = useChange(
    (v: { email: string; roleIds: string[] }) => api.members.invite(v),
    (current, v) => ({
      ...current,
      invitations: [
        ...current.invitations,
        {
          id: 'optimistic',
          email: v.email,
          roleIds: v.roleIds,
          createdAt: new Date().toISOString(),
          expiresAt: new Date().toISOString(),
        },
      ],
      seats: { ...current.seats, used: current.seats.used + 1 },
    }),
    (result, v) => {
      // About the roles it stands at the roles, everything else at the head of the page.
      const refused = result?.kind === 'error' ? rolesRefused(result.error, offered) : null;
      setInviteRefused(refused ?? NOT_REFUSED);
      setNotice(refused ? null : (result ?? { kind: 'done', email: v.email }));
      if (result === null) {
        setEmail('');
        setInviteRoles([]);
      }
    },
  );
  const revoke = useChange(
    (v: { invitationId: string }) => api.members.revokeInvitation(v),
    (current, v) => ({
      ...current,
      invitations: current.invitations.filter((i) => i.id !== v.invitationId),
      seats: { ...current.seats, used: current.seats.used - 1 },
    }),
    (result) => setNotice(result),
  );
  const remove = useChange(
    (v: { userId: string }) => api.members.remove(v),
    (current, v) => ({
      ...current,
      members: current.members.filter((m) => m.userId !== v.userId),
      seats: { ...current.seats, used: current.seats.used - 1 },
    }),
    (result) => setNotice(result),
  );
  const setRoles = useChange(
    ({ userId, roleIds }: { userId: string; roleIds: string[]; from: Member }) =>
      api.members.setRoles({ userId, roleIds }),
    (current, v) => ({
      ...current,
      members: current.members.map((m) =>
        m.userId === v.userId ? { ...m, roleIds: v.roleIds } : m,
      ),
    }),
    (result, v) => {
      if (dialogOf.current !== v.from) return setNotice(result);
      if (result?.kind !== 'error') return setEditing(null);
      const { error } = result;
      setEditRefused(
        rolesRefused(error, offered) ?? { roleIds: [], above: [memberProblem(error)] },
      );
    },
  );
  // It changes nothing in the listing, so nothing is shown before the answer or read after it.
  const signOut = useMutation({
    mutationFn: (member: Member) => api.signin.sessionsEnd({ userId: member.userId }),
    onSuccess: ({ ended }, member) => setNotice({ kind: 'signedOut', name: nameOf(member), ended }),
    onError: (error) => setNotice({ kind: 'error', error }),
    onSettled: () => setSigningOut(null),
  });

  if (!me.data) return null;
  if (!allowed) return <NotFound />;

  const lang = i18n.language;
  const roleName = (id: string) => {
    const role = roles.find((r) => r.id === id);
    return role ? text(role.name, lang) : id;
  };
  const data = listing.data;

  /**
   * Opens the dialog that changes roles. While roles of this person are being saved it is the dialog
   * it was: the listing shows the new roles in advance, and the server may still refuse them.
   */
  function openRoles(member: Member) {
    setNotice(null);
    setEditRefused(NOT_REFUSED);
    const saving = setRoles.isPending ? setRoles.variables : undefined;
    if (saving?.userId === member.userId) {
      setEditing(saving.from);
      setEditRoles(saving.roleIds);
      return;
    }
    // An object of its own: it stands for this opening of the dialog.
    setEditing({ ...member });
    // An old row may hold a portal role: the next save drops it.
    setEditRoles(member.roleIds.filter((id) => !roles.some((r) => r.id === id && isPortalRole(r))));
  }

  function submitInvite(event: FormEvent) {
    event.preventDefault();
    if (invite.isPending) return;
    setNotice(null);
    setInviteRefused(NOT_REFUSED);
    invite.mutate({ email: email.trim(), roleIds: inviteRoles });
  }

  const problem = notice?.kind === 'error' ? memberProblem(notice.error) : null;

  return (
    <section className="flex max-w-4xl flex-col gap-6" aria-labelledby="members-title">
      <div className="flex flex-col gap-1">
        <h1 id="members-title" className="text-xl font-semibold">
          {t('members.title')}
        </h1>
        {data ? (
          <p data-slot="seats" className="text-sm text-muted-foreground">
            {data.seats.limit === null
              ? t('members.seatsUnlimited', { used: data.seats.used })
              : t('members.seats', { used: data.seats.used, limit: data.seats.limit })}
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">{t('members.seatsHelp')}</p>
        <p className="text-sm">
          {/* Pages found by file (`screens/`): the typed route tree does not name them. */}
          <Link to={'/settings/usage' as string} className="underline">
            {t('billing:links.usage')}
          </Link>
        </p>
        <p className="text-sm">
          <Link to={'/settings/staff-access' as string} className="underline">
            {t('staffAccess.link')}
          </Link>
        </p>
        {rules.data ? (
          <p className="text-sm">
            <Link to={'/settings/sign-in' as string} className="underline">
              {t('members.signInRules')}
            </Link>
          </p>
        ) : null}
      </div>

      {problem ? (
        <Alert variant="destructive">
          <AlertDescription>{t(`members.errors.${problem.key}`, problem.values)}</AlertDescription>
        </Alert>
      ) : null}
      {notice?.kind === 'done' ? (
        <p role="status" className="text-sm">
          {t('members.invited', { email: notice.email })}
        </p>
      ) : null}
      {notice?.kind === 'signedOut' ? (
        <p role="status" className="text-sm">
          {notice.ended > 0
            ? t('members.signedOut', { name: notice.name, count: notice.ended })
            : t('members.notSignedIn', { name: notice.name })}
        </p>
      ) : null}
      {listing.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{t('members.loadFailed')}</AlertDescription>
        </Alert>
      ) : null}
      {!data && !listing.isError ? (
        <p className="text-sm text-muted-foreground">{t('members.loading')}</p>
      ) : null}

      <form
        onSubmit={submitInvite}
        className="flex flex-col gap-3"
        aria-label={t('members.inviteHeading')}
      >
        <h2 className="text-lg font-medium">{t('members.inviteHeading')}</h2>
        <div className="flex flex-col gap-2">
          <Label htmlFor="invite-email">{t('members.inviteEmail')}</Label>
          <Input
            id="invite-email"
            type="email"
            autoComplete="off"
            required
            // While it sends nothing is taken in: the answer empties the form.
            readOnly={invite.isPending}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">{t('members.inviteRoles')}</legend>
          <RoleChoices
            idPrefix="invite-role"
            roles={roles}
            value={inviteRoles}
            refused={inviteRefused}
            disabled={invite.isPending}
            onChange={(next, changed) => {
              setInviteRoles(next);
              setInviteRefused((said) => afterChoice(said, changed));
            }}
            lang={lang}
            fieldName={fieldName}
          />
        </fieldset>
        <div>
          {/* Not `disabled` while it sends: the focus stays on it when the server refuses. */}
          <Button
            type="submit"
            disabled={inviteRoles.length === 0}
            aria-disabled={invite.isPending}
          >
            {t('members.invite')}
          </Button>
        </div>
      </form>

      {data ? (
        <>
          <div className="flex flex-col gap-2">
            <h2 className="text-lg font-medium">{t('members.membersHeading')}</h2>
            <Table aria-label={t('members.membersHeading')}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('members.name')}</TableHead>
                  <TableHead>{t('members.email')}</TableHead>
                  <TableHead>{t('members.roles')}</TableHead>
                  <TableHead>{t('members.actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.members.map((m) => {
                  const own = m.userId === me.data?.user.id;
                  return (
                    <TableRow key={m.userId} data-member={m.email}>
                      <TableCell>
                        {m.name || m.email}
                        {own ? (
                          <span className="ms-2 text-xs text-muted-foreground">
                            {t('members.you')}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell>{m.email}</TableCell>
                      <TableCell data-slot="member-roles">
                        {m.roleIds.length > 0
                          ? m.roleIds.map(roleName).join(', ')
                          : t('members.noRoles')}
                      </TableCell>
                      <TableCell className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => openRoles(m)}
                        >
                          {t('members.changeRoles')}
                        </Button>
                        {me.data?.features.includes('access.explain') ? (
                          <Button asChild size="sm" variant="outline">
                            <Link
                              to={'/settings/access-explain' as string}
                              search={{ member: m.userId } as never}
                              aria-label={t('access:explain.openFor', { name: m.name || m.email })}
                            >
                              {t('access:explain.open')}
                            </Link>
                          </Button>
                        ) : null}
                        {me.data?.features.includes('org.units') ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={t('memberOrg.openFor', { name: m.name || m.email })}
                            onClick={() => {
                              setNotice(null);
                              setOrgFor(m);
                            }}
                          >
                            {t('memberOrg.open')}
                          </Button>
                        ) : null}
                        {own ? null : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setNotice(null);
                              setRemoving(m);
                            }}
                          >
                            {t('members.remove')}
                          </Button>
                        )}
                        {own ? null : (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                id={menuId(m)}
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-label={t('members.moreFor', { name: nameOf(m) })}
                              >
                                {t('members.more')}
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                className="max-md:min-h-11"
                                onSelect={() => {
                                  setNotice(null);
                                  setSigningOut(m);
                                }}
                              >
                                {t('members.signOut')}
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>

          <div className="flex flex-col gap-2">
            <h2 className="text-lg font-medium">{t('members.invitationsHeading')}</h2>
            {data.invitations.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('members.noInvitations')}</p>
            ) : (
              <Table aria-label={t('members.invitationsHeading')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('members.email')}</TableHead>
                    <TableHead>{t('members.roles')}</TableHead>
                    <TableHead>{t('members.expires')}</TableHead>
                    <TableHead>{t('members.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.invitations.map((i) => (
                    <TableRow key={`${i.id}:${i.email}`} data-invitation={i.email}>
                      <TableCell>{i.email}</TableCell>
                      <TableCell>{i.roleIds.map(roleName).join(', ')}</TableCell>
                      <TableCell>
                        {i.id === 'optimistic'
                          ? ''
                          : new Date(i.expiresAt).toLocaleDateString(lang)}
                      </TableCell>
                      <TableCell>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={i.id === 'optimistic'}
                          onClick={() => {
                            setNotice(null);
                            revoke.mutate({ invitationId: i.id });
                          }}
                        >
                          {t('members.revoke')}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </>
      ) : null}

      <Dialog open={editing !== null} onOpenChange={(open) => (open ? null : setEditing(null))}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>
              {t('members.changeRolesFor', { name: editing?.name || editing?.email })}
            </DialogTitle>
            <DialogDescription>{editing?.email}</DialogDescription>
          </DialogHeader>
          <RoleChoices
            idPrefix="edit-role"
            roles={roles}
            value={editRoles}
            refused={editRefused}
            disabled={setRoles.isPending}
            onChange={(next, changed) => {
              setEditRoles(next);
              setEditRefused((said) => afterChoice(said, changed));
            }}
            lang={lang}
            fieldName={fieldName}
          />
          <p role="status" className="text-sm text-muted-foreground empty:hidden">
            {setRoles.isPending ? t('common:saving') : null}
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              {t('members.cancel')}
            </Button>
            <Button
              type="button"
              disabled={editing === null || sameSet(editRoles, editing.roleIds)}
              // Not `disabled` while it saves: the focus stays on it when the server refuses.
              aria-disabled={setRoles.isPending}
              onClick={() => {
                if (!editing || setRoles.isPending) return;
                setEditRefused(NOT_REFUSED);
                setRoles.mutate({ userId: editing.userId, roleIds: editRoles, from: editing });
              }}
            >
              {t('members.saveRoles')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {orgFor ? (
        <Suspense fallback={null}>
          <MemberOrg
            deps={orgDeps}
            key={orgFor.userId}
            userId={orgFor.userId}
            name={orgFor.name || orgFor.email}
            onClose={() => setOrgFor(null)}
          />
        </Suspense>
      ) : null}

      <Dialog open={removing !== null} onOpenChange={(open) => (open ? null : setRemoving(null))}>
        <DialogContent closeLabel={t('common:close')}>
          <DialogHeader>
            <DialogTitle>
              {t('members.removeTitle', { name: removing?.name || removing?.email })}
            </DialogTitle>
            <DialogDescription>
              {t('members.removeText', { name: removing?.name || removing?.email })}
              {me.data.features.includes('portal.links') ? (
                <span className="block">
                  {t('members.removeLinks', { name: removing?.name || removing?.email })}
                </span>
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setRemoving(null)}>
              {t('members.cancel')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (!removing) return;
                remove.mutate({ userId: removing.userId });
                setRemoving(null);
              }}
            >
              {t('members.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {signingOut ? (
        <Question
          title={t('members.signOutTitle', { name: nameOf(signingOut) })}
          text={
            <span className="flex flex-col gap-2">
              <span>{t('members.signOutText', { name: nameOf(signingOut) })}</span>
              <span>{t('members.signOutAgain', { name: nameOf(signingOut) })}</span>
            </span>
          }
          confirm={t('members.signOutConfirm')}
          busy={signOut.isPending}
          opener={() => document.getElementById(menuId(signingOut))}
          onConfirm={() => {
            if (!signOut.isPending) signOut.mutate(signingOut);
          }}
          onClose={() => {
            if (!signOut.isPending) setSigningOut(null);
          }}
        />
      ) : null}
    </section>
  );
}
