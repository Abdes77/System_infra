// `/staff/roles`: the staff roles. A table (name, key, number of users) with create, edit and
// remove for staff holding `staff.manage`. The form lists every permission with its catalog label
// and description; `owner` is shown read-only. Refusals of `staffRoles.save` and `remove` show
// next to the field they name, from their `code`; `CONFLICT` reloads the role.
import type { StaffRole } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import {
  Button,
  Checkbox,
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
  Textarea,
} from '@erp/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { api, errorCode, issuesOf, queryClient as sharedClient, staffRolesQuery } from '../../api';
import { EmptyState } from '../shell';

/** The keys of the seeded roles show their catalog labels; others show the name staff entered. */
const SEEDED = new Set(['owner', 'support']);
const OWNER = 'owner';

type Issues = Record<string, string>;
/** What the form dialog is doing: a new role, a role being edited, or the read-only owner. */
type Editing =
  | { mode: 'create' }
  | { mode: 'edit'; role: StaffRole }
  | { mode: 'view'; role: StaffRole };

export function RolesPage() {
  const { t } = useTranslation('admin');
  const roles = useQuery({ ...staffRolesQuery(), refetchOnMount: false, retryOnMount: false });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [removing, setRemoving] = useState<StaffRole | null>(null);

  if (roles.isError) {
    if (errorCode(roles.error) === 'FORBIDDEN') {
      return <EmptyState title={t('staffPage.forbidden')} text={t('staffPage.forbiddenText')} />;
    }
    return (
      <p role="alert" className="text-sm text-destructive">
        {t('rolesPage.failed')}
      </p>
    );
  }
  const data = roles.data;
  if (!data) return null;
  const labelOf = (role: StaffRole) => (SEEDED.has(role.key) ? t(`roles.${role.key}`) : role.name);

  return (
    <section className="flex flex-col gap-4" data-slot="staff-roles">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="m-0 text-lg font-semibold">{t('rolesPage.title')}</h2>
        <Button onClick={() => setEditing({ mode: 'create' })}>{t('rolesPage.create')}</Button>
      </div>
      {data.roles.length === 0 ? (
        <EmptyState title={t('rolesPage.none')} />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('rolesPage.name')}</TableHead>
              <TableHead>{t('rolesPage.key')}</TableHead>
              <TableHead>{t('rolesPage.users')}</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.roles.map((role) => (
              <TableRow key={role.key} data-role={role.key}>
                <TableCell className="font-medium">{labelOf(role)}</TableCell>
                <TableCell>{role.key}</TableCell>
                <TableCell>{role.userCount}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap justify-end gap-2">
                    {role.key === OWNER ? (
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`${t('rolesPage.view')} ${labelOf(role)}`}
                        onClick={() => setEditing({ mode: 'view', role })}
                      >
                        {t('rolesPage.view')}
                      </Button>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`${t('rolesPage.edit')} ${labelOf(role)}`}
                          onClick={() => setEditing({ mode: 'edit', role })}
                        >
                          {t('rolesPage.edit')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={`${t('rolesPage.remove')} ${labelOf(role)}`}
                          onClick={() => setRemoving(role)}
                        >
                          {t('rolesPage.remove')}
                        </Button>
                      </>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing ? (
          <RoleDialog
            editing={editing}
            permissions={data.permissions}
            labelOf={labelOf}
            onChange={setEditing}
            onClose={() => setEditing(null)}
          />
        ) : null}
      </Dialog>
      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        {removing ? (
          <RemoveDialog
            role={removing}
            label={labelOf(removing)}
            onClose={() => setRemoving(null)}
          />
        ) : null}
      </Dialog>
    </section>
  );
}

/** The role form in a dialog: create, edit (sends `version`) or the read-only owner. */
function RoleDialog({
  editing,
  permissions,
  labelOf,
  onChange,
  onClose,
}: {
  editing: Editing;
  permissions: string[];
  labelOf: (role: StaffRole) => string;
  onChange: (next: Editing) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const role = editing.mode === 'create' ? null : editing.role;
  const readOnly = editing.mode === 'view';
  const [key, setKey] = useState(role?.key ?? '');
  const [name, setName] = useState(role?.name ?? '');
  const [description, setDescription] = useState(role?.description ?? '');
  const [held, setHeld] = useState<string[]>(role?.permissions ?? []);
  const [issues, setIssues] = useState<Issues>({});
  const [message, setMessage] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () =>
      api.staffRoles.save({
        key,
        name,
        description,
        permissions: held,
        ...(editing.mode === 'edit' ? { version: editing.role.version } : {}),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['staff', 'roles'] });
      onClose();
    },
    onError: async (error) => {
      const code = errorCode(error);
      if (code === 'CONFLICT' && editing.mode === 'edit') {
        // Someone else changed the role: show what is stored now.
        const fresh = await sharedClient.fetchQuery({ ...staffRolesQuery(), staleTime: 0 });
        const current = fresh.roles.find((r) => r.key === editing.role.key);
        await queryClient.invalidateQueries({ queryKey: ['staff', 'roles'] });
        if (!current) {
          onClose();
          return;
        }
        setName(current.name);
        setDescription(current.description);
        setHeld(current.permissions);
        setIssues({});
        setMessage(t('rolesPage.conflict'));
        onChange({ mode: 'edit', role: current });
        return;
      }
      if (code === 'FORBIDDEN') {
        setMessage(t('staffPage.forbidden'));
        return;
      }
      const found = issuesOf(error);
      setIssues(Object.fromEntries(found.map((i) => [i.path, i.code])));
      setMessage(found.length === 0 ? t('rolesPage.saveFailed') : null);
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setIssues({});
    setMessage(null);
    save.mutate();
  }
  const problem = (field: string) =>
    issues[field] ? (
      <p role="alert" className="text-sm text-destructive">
        {t(`rolesPage.issue.${issues[field]}`, { defaultValue: t('rolesPage.issue.invalid') })}
      </p>
    ) : null;
  const toggle = (permission: string, on: boolean) =>
    setHeld((now) => (on ? [...now, permission] : now.filter((p) => p !== permission)));

  const title =
    editing.mode === 'create'
      ? t('rolesPage.createTitle')
      : editing.mode === 'edit'
        ? t('rolesPage.editTitle', { name: labelOf(editing.role) })
        : t('rolesPage.viewTitle', { name: labelOf(editing.role) });

  return (
    <DialogContent closeLabel={t('common:close')} className="max-h-[90vh] overflow-y-auto">
      <form onSubmit={submit} className="flex flex-col gap-4" data-slot="role-form">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {readOnly ? t('rolesPage.ownerFixed') : t('rolesPage.formDescription')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="role-key">{t('rolesPage.key')}</Label>
          <Input
            id="role-key"
            required
            autoCapitalize="none"
            disabled={editing.mode !== 'create'}
            aria-describedby={editing.mode === 'create' ? 'role-key-hint' : undefined}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          {editing.mode === 'create' ? (
            <p id="role-key-hint" className="m-0 text-sm text-muted-foreground">
              {t('rolesPage.keyHint')}
            </p>
          ) : null}
          {problem('key')}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="role-name">{t('rolesPage.name')}</Label>
          <Input
            id="role-name"
            required
            disabled={readOnly}
            value={readOnly && role ? labelOf(role) : name}
            onChange={(e) => setName(e.target.value)}
          />
          {problem('name')}
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="role-description">{t('rolesPage.description')}</Label>
          <Textarea
            id="role-description"
            disabled={readOnly}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          {problem('description')}
        </div>
        <fieldset className="flex flex-col gap-3 border-0 p-0">
          <legend className="mb-1 text-sm font-medium">{t('rolesPage.permissions')}</legend>
          {permissions.map((permission) => (
            <div key={permission} className="flex items-start gap-3" data-permission={permission}>
              <Checkbox
                id={`role-permission-${permission}`}
                className="mt-1"
                aria-describedby={`role-permission-${permission}-text`}
                checked={readOnly || held.includes(permission)}
                disabled={readOnly}
                onCheckedChange={(on) => toggle(permission, on === true)}
              />
              <div className="flex flex-col" id={`role-permission-${permission}-text`}>
                <Label htmlFor={`role-permission-${permission}`}>
                  {t(`permissions.${permission}.label`)}
                </Label>
                <span className="text-sm text-muted-foreground">
                  {t(`permissions.${permission}.description`)}
                </span>
                {permission === 'tenants.read' ? (
                  <span className="text-sm text-muted-foreground" data-slot="tenants-read-hint">
                    {t('rolesPage.tenantsReadHint')}
                  </span>
                ) : null}
              </div>
            </div>
          ))}
          {problem('permissions')}
        </fieldset>
        {message ? (
          <p role="alert" className="text-sm text-destructive">
            {message}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {readOnly ? t('common:close') : t('rolesPage.cancel')}
          </Button>
          {readOnly ? null : (
            <Button type="submit" disabled={save.isPending}>
              {t('rolesPage.save')}
            </Button>
          )}
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/** The confirmation of a removal; the refusals of `staffRoles.remove` show inside it. */
function RemoveDialog({
  role,
  label,
  onClose,
}: {
  role: StaffRole;
  label: string;
  onClose: () => void;
}) {
  const { t } = useTranslation('admin');
  const queryClient = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const remove = useMutation({
    mutationFn: () => api.staffRoles.remove({ key: role.key }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['staff', 'roles'] });
      onClose();
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === 'FORBIDDEN') return setMessage(t('staffPage.forbidden'));
      const found = issuesOf(error)[0];
      setMessage(
        found
          ? t(`rolesPage.issue.${found.code}`, { defaultValue: t('rolesPage.issue.invalid') })
          : t('rolesPage.removeFailed'),
      );
    },
  });
  return (
    <DialogContent closeLabel={t('common:close')}>
      <DialogHeader>
        <DialogTitle>{t('rolesPage.removeTitle', { name: label })}</DialogTitle>
        <DialogDescription>{t('rolesPage.removeDescription')}</DialogDescription>
      </DialogHeader>
      {message ? (
        <p role="alert" className="text-sm text-destructive">
          {message}
        </p>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('rolesPage.cancel')}
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={remove.isPending}
          onClick={() => {
            setMessage(null);
            remove.mutate();
          }}
        >
          {t('rolesPage.removeConfirm')}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
