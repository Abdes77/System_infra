// "Visible to roles" in the block panel (T04S19): the role picker on the selected node's `roles`.
// None chosen means everyone, and the member is then absent. Without the feature
// `builder.role_apps` the roles a template set are shown and cannot be changed.
import { isPortalRole } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { Badge } from '@erp/ui';
import { useId } from 'react';
import { useBuilder } from '../context.tsx';
import { RolePicker, type RolePickerRole } from '../forms/index.ts';
import { RoleName } from '../forms/RolePicker.tsx';
import { PortalNote } from '../portal-notes.tsx';
import { ROLE_APPS_FEATURE } from '../roles-editor/model.ts';

export interface BlockRolesProps {
  /** The `roles` of the selected node; absent: everyone. */
  value: readonly string[] | undefined;
  roles: readonly RolePickerRole[];
  max: number;
  /** The new list; an empty one means the member goes. */
  onChange(roles: string[]): void;
  /** What the portal does with this block ('' for nothing); undefined without portal roles. */
  portalNote?: string | undefined;
}

export function BlockRoles({ value, roles, max, onChange, portalNote }: BlockRolesProps) {
  const { t, i18n } = useTranslation('builder');
  const { features } = useBuilder();
  const base = useId();
  const label = t('pages.blockRoles.title');
  const hint = (
    <p id={`${base}-hint`} className="m-0 text-xs text-muted-foreground">
      {t('pages.blockRoles.hint')}
    </p>
  );
  const note =
    portalNote === undefined ? null : <PortalNote id={`${base}-portal`}>{portalNote}</PortalNote>;
  if (features.includes(ROLE_APPS_FEATURE)) {
    return (
      <section data-slot="block-roles" className="flex flex-col gap-1">
        <RolePicker
          label={label}
          roles={roles}
          value={value ?? []}
          max={max}
          describedBy={note ? `${base}-portal ${base}-hint` : `${base}-hint`}
          onChange={onChange}
        />
        {note}
        {hint}
      </section>
    );
  }
  const names = (value ?? []).map((id) => {
    const role = roles.find((r) => r.id === id);
    return {
      id,
      name: role ? text(role.name, i18n.language) || role.key : id,
      portal: role !== undefined && isPortalRole(role),
    };
  });
  return (
    <section
      data-slot="block-roles"
      data-read-only="true"
      aria-labelledby={`${base}-title`}
      aria-describedby={note ? `${base}-portal` : undefined}
      className="flex flex-col gap-1"
    >
      <h3 id={`${base}-title`} className="m-0 text-sm font-medium">
        {label}
      </h3>
      {names.length === 0 ? (
        <p className="m-0 text-sm">{t('pages.blockRoles.everyone')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-1 p-0">
          {names.map((n) => (
            <li key={n.id}>
              <Badge variant="secondary" className="gap-1">
                <RoleName name={n.name} portal={n.portal} />
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {note}
      <p data-slot="role-apps-off" className="m-0 text-xs text-muted-foreground">
        {t('pages.blockRoles.notIncluded')}
      </p>
    </section>
  );
}
