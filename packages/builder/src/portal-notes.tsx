// What naming a role for customers of the portal means, said where a role can be named (TUI23S16,
// QU23.35 to QU23.37): the picker's list of the draft's roles, which hands their audience on, and
// the one paragraph that says what follows from the choice. Without a portal role in the draft, or
// without the feature `portal`, nothing is said and nothing more is worked out.
import type { LiveObject } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import { useBuilder } from './context.tsx';
import type { RolePickerRole } from './forms/RolePicker.tsx';
import { type RoleObject, rolesOf } from './roles-editor/model.ts';
import { PORTAL_FEATURE } from './roles-editor/portal-model.ts';

/** The roles the picker offers, in the order of the draft, each with its audience. */
export function rolePickerRoles(objects: readonly LiveObject[]): RolePickerRole[] {
  return rolesOf(objects).map((r) => ({
    id: r.id,
    key: r.key,
    name: r.body.name,
    ...(r.body.audience === 'portal' ? { audience: r.body.audience } : {}),
  }));
}

/** The roles of the draft for the customers of the portal. */
export function portalRolesIn(objects: readonly LiveObject[]): RoleObject[] {
  return rolesOf(objects).filter((r) => r.body.audience === 'portal');
}

/**
 * What naming these roles means for a page, a menu item or a view: `undefined` when the draft has
 * no portal role or the company has no portal, so no paragraph is drawn.
 */
export function useNamedNote(
  roles: readonly RolePickerRole[],
  chosen: readonly string[],
): string | undefined {
  const { t } = useTranslation('builder');
  const on = useBuilder().features.includes(PORTAL_FEATURE);
  if (!on) return undefined;
  const portal = roles.filter((r) => r.audience === 'portal');
  if (portal.length === 0) return undefined;
  return portal.some((r) => chosen.includes(r.id)) ? t('portal.named') : t('portal.none');
}

/**
 * One paragraph. It is a status, so a new sentence is read out; while there is nothing to say it
 * stays in the page, empty and out of sight, so that the sentence that comes is heard.
 */
export function PortalNote({ id, children }: { id?: string; children: string }) {
  return (
    <p
      id={id}
      role="status"
      data-slot="portal-note"
      className={children === '' ? 'sr-only' : 'm-0 text-xs text-muted-foreground'}
    >
      {children}
    </p>
  );
}
