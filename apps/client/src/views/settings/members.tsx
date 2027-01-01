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
import { type FormEvent, lazy, Suspense, useState } from 'react';
import { api, configQuery, meQuery, queryClient } from '../../api';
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
} as const;

/** The text of a refused change; the seats read 0 when the answer does not name them. */
export function memberProblem(error: unknown) {
  const { key, values } = problemOf(error, MEMBER_PROBLEMS);
  return { key, values: { used: values?.used ?? 0, limit: values?.limit ?? 0 } };
}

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
    onSettled: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
}

function RoleChoices({
  idPrefix,
  roles,
  value,
  onChange,
  lang,
}: {
  idPrefix: string;
  roles: Role[];
  value: string[];
  onChange: (next: string[]) => void;
  lang: string;
}) {
  return (
    <div className="flex flex-wrap gap-4">
      {roles.filter(isMemberRole).map((role) => {
        const id = `${idPrefix}-${role.id}`;
        return (
          <div key={role.id} className="flex items-center gap-2">
            <Checkbox
              id={id}
              checked={value.includes(role.id)}
              onCheckedChange={(on) =>
                onChange(on === true ? [...value, role.id] : value.filter((r) => r !== role.id))
              }
            />
            <Label htmlFor={id}>{text(role.name, lang)}</Label>
          </div>
        );
      })}
    </div>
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
  const [removing, setRemoving] = useState<Member | null>(null);
  const [signingOut, setSigningOut] = useState<Member | null>(null);
  const [orgFor, setOrgFor] = useState<Member | null>(null);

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
      setNotice(result ?? { kind: 'done', email: v.email });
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
    (v: { userId: string; roleIds: string[] }) => api.members.setRoles(v),
    (current, v) => ({
      ...current,
      members: current.members.map((m) =>
        m.userId === v.userId ? { ...m, roleIds: v.roleIds } : m,
      ),
    }),
    (result) => setNotice(result),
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
  const roles: Role[] = config.data?.config.roles ?? [];
  const roleName = (id: string) => {
    const role = roles.find((r) => r.id === id);
    return role ? text(role.name, lang) : id;
  };
  const data = listing.data;

  function submitInvite(event: FormEvent) {
    event.preventDefault();
    setNotice(null);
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
            onChange={setInviteRoles}
            lang={lang}
          />
        </fieldset>
        <div>
          <Button type="submit" disabled={invite.isPending || inviteRoles.length === 0}>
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
                          onClick={() => {
                            setNotice(null);
                            setEditing(m);
                            // An old row may hold a portal role: the next save drops it.
                            setEditRoles(
                              m.roleIds.filter(
                                (id) => !roles.some((r) => r.id === id && isPortalRole(r)),
                              ),
                            );
                          }}
                        >
                          {t('members.changeRoles')}
                        </Button>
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
            onChange={setEditRoles}
            lang={lang}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              {t('members.cancel')}
            </Button>
            <Button
              type="button"
              disabled={editing === null || sameSet(editRoles, editing.roleIds)}
              onClick={() => {
                if (!editing) return;
                setRoles.mutate({ userId: editing.userId, roleIds: editRoles });
                setEditing(null);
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
