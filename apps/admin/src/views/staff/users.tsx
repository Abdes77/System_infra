// `/staff/users`: the staff users. A table (name, email, role, disabled, authenticator enrolled)
// with add, change of role, disable or enable, and, for somebody without an authenticator whose time
// to set one up is over, opening it again, for staff holding `staff.manage`. Refusals of
// `staffUsers.*` show next to the field or the row they name, from their `code` (docs/design
// part-12.md 4.2); `FORBIDDEN` is an empty state.
import type { StaffRole, StaffUser } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api, errorCode, issuesOf, meQuery, staffRolesQuery, staffUsersQuery } from '../../api';
import { EmptyState } from '../shell';

/** The keys of the seeded roles show their catalog labels; others show the name staff entered. */
const SEEDED = new Set(['owner', 'support']);
const SELECT = 'h-9 rounded-md border bg-transparent px-3 text-sm';

type Issues = Record<string, string>;
type Translate = ReturnType<typeof useTranslation>['t'];

/** The text of a refusal by its code; a code without text reads as "not valid". */
function issueText(t: Translate, code: string): string {
  return t(`usersPage.issue.${code}`, { defaultValue: t('usersPage.issue.invalid') });
}

export function UsersPage() {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const users = useQuery({ ...staffUsersQuery(), refetchOnMount: false, retryOnMount: false });
  const roles = useQuery({ ...staffRolesQuery(), refetchOnMount: false, retryOnMount: false });
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);
  /** The refusal of the last change of each row, by staff id. */
  const [rowIssues, setRowIssues] = useState<Record<string, string>>({});

  const forbidden =
    errorCode(users.error) === 'FORBIDDEN' || errorCode(roles.error) === 'FORBIDDEN';
  if (forbidden) {
    return <EmptyState title={t('staffPage.forbidden')} text={t('staffPage.forbiddenText')} />;
  }
  if (users.isError || roles.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('usersPage.failed')}
      </p>
    );
  }
  const data = users.data;
  const roleList = roles.data?.roles ?? [];
  if (!data) return null;
  const roleLabel = (key: string | null): string => {
    if (key === null) return t('usersPage.noRole');
    if (SEEDED.has(key)) return t(`roles.${key}`);
    return roleList.find((r) => r.key === key)?.name ?? key;
  };

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['staff', 'users'] });
  const rowFailed = (staffId: string, error: unknown) => {
    const code = errorCode(error);
    const found = issuesOf(error)[0];
    const message =
      code === 'FORBIDDEN'
        ? t('staffPage.forbidden')
        : found
          ? issueText(t, found.code)
          : t('usersPage.changeFailed');
    setRowIssues((now) => ({ ...now, [staffId]: message }));
  };
  const rowDone = async (staffId: string) => {
    setRowIssues((now) => {
      const { [staffId]: _gone, ...rest } = now;
      return rest;
    });
    await refresh();
  };

  return (
    <section className="flex flex-col gap-4" data-slot="staff-users">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-lg font-semibold">{t('usersPage.title')}</h2>
        <Button onClick={() => setAdding(true)}>{t('usersPage.add')}</Button>
      </div>
      {data.users.length === 0 ? (
        <EmptyState title={t('usersPage.none')} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('usersPage.name')}</TableHead>
              <TableHead>{t('usersPage.email')}</TableHead>
              <TableHead>{t('usersPage.role')}</TableHead>
              <TableHead>{t('usersPage.status')}</TableHead>
              <TableHead>{t('usersPage.authenticator')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.users.map((user) => (
              <UserRow
                key={user.staffId}
                user={user}
                self={me.data?.staffId === user.staffId}
                roles={roleList}
                roleLabel={roleLabel}
                issue={rowIssues[user.staffId]}
                onFailed={rowFailed}
                onDone={rowDone}
              />
            ))}
          </TableBody>
        </Table>
      )}
      <Dialog open={adding} onOpenChange={setAdding}>
        {adding ? (
          <AddDialog roles={roleList} roleLabel={roleLabel} onClose={() => setAdding(false)} />
        ) : null}
      </Dialog>
    </section>
  );
}

function UserRow({
  user,
  self,
  roles,
  roleLabel,
  issue,
  onFailed,
  onDone,
}: {
  user: StaffUser;
  self: boolean;
  roles: StaffRole[];
  roleLabel: (key: string | null) => string;
  issue: string | undefined;
  onFailed: (staffId: string, error: unknown) => void;
  onDone: (staffId: string) => Promise<void>;
}) {
  const { t } = useTranslation('admin');
  const setRole = useMutation({
    mutationFn: (roleKey: string) => api.staffUsers.setRole({ staffId: user.staffId, roleKey }),
    onSuccess: () => onDone(user.staffId),
    onError: (error) => onFailed(user.staffId, error),
  });
  const setDisabled = useMutation({
    mutationFn: (disabled: boolean) =>
      api.staffUsers.setDisabled({ staffId: user.staffId, disabled }),
    onSuccess: () => onDone(user.staffId),
    onError: (error) => onFailed(user.staffId, error),
  });
  const openEnrolment = useMutation({
    mutationFn: () => api.staffUsers.openEnrolment({ staffId: user.staffId }),
    onSuccess: () => onDone(user.staffId),
    onError: (error) => onFailed(user.staffId, error),
  });
  const busy = setRole.isPending || setDisabled.isPending || openEnrolment.isPending;
  const closed =
    !user.twoFactor && (user.enrolUntil === null || Date.parse(user.enrolUntil) <= Date.now());
  const roleKeys = roles.map((r) => r.key);
  return (
    <TableRow data-user={user.email} data-disabled={user.disabled ? 'true' : 'false'}>
      <TableCell className="font-medium">
        {user.name}
        {self ? (
          <span className="ms-2 text-sm text-muted-foreground">{t('usersPage.you')}</span>
        ) : null}
        {issue ? (
          <p role="alert" className="m-0 mt-1 text-sm font-normal text-destructive">
            {issue}
          </p>
        ) : null}
      </TableCell>
      <TableCell>{user.email}</TableCell>
      <TableCell>
        <select
          className={SELECT}
          aria-label={t('usersPage.roleOf', { name: user.name })}
          value={user.roleKey ?? ''}
          disabled={busy}
          onChange={(e) => setRole.mutate(e.target.value)}
        >
          {user.roleKey === null || !roleKeys.includes(user.roleKey) ? (
            <option value={user.roleKey ?? ''}>{roleLabel(user.roleKey)}</option>
          ) : null}
          {roles.map((role) => (
            <option key={role.key} value={role.key}>
              {roleLabel(role.key)}
            </option>
          ))}
        </select>
      </TableCell>
      <TableCell>
        <Badge variant={user.disabled ? 'secondary' : 'default'}>
          {user.disabled ? t('usersPage.disabled') : t('usersPage.active')}
        </Badge>
      </TableCell>
      <TableCell>
        {user.twoFactor
          ? t('usersPage.enrolled')
          : closed
            ? t('usersPage.enrolmentClosed')
            : t('usersPage.notEnrolled')}
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap justify-end gap-2">
          {closed && !user.disabled && !self ? (
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              aria-label={`${t('usersPage.openEnrolment')} ${user.name}`}
              onClick={() => openEnrolment.mutate()}
            >
              {t('usersPage.openEnrolment')}
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            aria-label={`${user.disabled ? t('usersPage.enable') : t('usersPage.disable')} ${user.name}`}
            onClick={() => setDisabled.mutate(!user.disabled)}
          >
            {user.disabled ? t('usersPage.enable') : t('usersPage.disable')}
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

/** The form that adds a staff user: email, name and role; refusals show under their field. */
function AddDialog({
  roles,
  roleLabel,
  onClose,
}: {
  roles: StaffRole[];
  roleLabel: (key: string | null) => string;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [roleKey, setRoleKey] = useState('');
  const [issues, setIssues] = useState<Issues>({});
  const [message, setMessage] = useState<string | null>(null);
  const chosen = roleKey || roles.find((r) => r.key === 'support')?.key || roles[0]?.key || '';

  const add = useMutation({
    mutationFn: () => api.staffUsers.add({ email, name, roleKey: chosen }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['staff', 'users'] });
      await queryClient.invalidateQueries({ queryKey: ['staff', 'roles'] });
      onClose();
    },
    onError: (error) => {
      if (errorCode(error) === 'FORBIDDEN') return setMessage(t('staffPage.forbidden'));
      const found = issuesOf(error);
      setIssues(Object.fromEntries(found.map((i) => [i.path, i.code])));
      setMessage(found.length === 0 ? t('usersPage.addFailed') : null);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setIssues({});
    setMessage(null);
    add.mutate();
  }
  const problem = (field: string, id: string) =>
    issues[field] ? (
      <p id={id} role="alert" className="text-sm text-destructive">
        {issueText(t, issues[field])}
      </p>
    ) : null;

  return (
    <DialogContent closeLabel={t('common:close')}>
      <form onSubmit={submit} className="flex flex-col gap-4" data-slot="user-form">
        <DialogHeader>
          <DialogTitle>{t('usersPage.addTitle')}</DialogTitle>
          <DialogDescription>{t('usersPage.addDescription')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="user-email">{t('usersPage.email')}</Label>
          <Input
            id="user-email"
            type="email"
            required
            autoCapitalize="none"
            aria-describedby={issues.email ? 'user-email-issue' : undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {problem('email', 'user-email-issue')}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="user-name">{t('usersPage.name')}</Label>
          <Input
            id="user-name"
            required
            aria-describedby={issues.name ? 'user-name-issue' : undefined}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {problem('name', 'user-name-issue')}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="user-role">{t('usersPage.role')}</Label>
          <select
            id="user-role"
            className={SELECT}
            aria-describedby={issues.roleKey ? 'user-role-issue' : undefined}
            value={chosen}
            onChange={(e) => setRoleKey(e.target.value)}
          >
            {roles.map((role) => (
              <option key={role.key} value={role.key}>
                {roleLabel(role.key)}
              </option>
            ))}
          </select>
          {problem('roleKey', 'user-role-issue')}
        </div>
        {message ? (
          <p role="alert" className="text-sm text-destructive">
            {message}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('usersPage.cancel')}
          </Button>
          <Button type="submit" disabled={add.isPending}>
            {t('usersPage.save')}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}
