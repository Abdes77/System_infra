// The role picker (T04S19): the chosen roles as chips, each with a button that removes it, and a
// search box that filters the tenant's roles by name (in the current language) and by key. The
// list under the box is used from the keyboard (the combobox pattern: focus stays in the box,
// the arrow keys move the highlighted option, Enter toggles it, Escape closes the list). It draws
// at most `PAGE` options, the window around the highlighted one, so 500 roles cost no more than
// 8; "Showing x of y" says there are more. Choosing more than `max` is refused with a message.
import type { LocalizedText, RoleAudience } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import { Badge, Button, cn, Input } from '@erp/ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

/** A role the picker offers. */
export interface RolePickerRole {
  id: string;
  key: string;
  name: LocalizedText;
  /** A role for the customers of the portal is marked, for eyes and screen readers. */
  audience?: RoleAudience | undefined;
}

export interface RolePickerProps {
  roles: readonly RolePickerRole[];
  /** The ids of the chosen roles. */
  value: readonly string[];
  onChange(next: string[]): void;
  /** At most this many roles can be chosen. */
  max: number;
  /** What the roles are for ("Only for these roles"); names the group, the box and the list. */
  label: string;
  /** The id of an element that describes the picker (a hint). */
  describedBy?: string | undefined;
  className?: string | undefined;
}

/** The options drawn at most: what fits the list without scrolling. */
export const ROLE_PICKER_PAGE = 8;

/** The roles whose name in `lang` or whose key holds `query` (case does not matter). */
export function matchRoles(
  roles: readonly RolePickerRole[],
  query: string,
  lang: string,
): RolePickerRole[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...roles];
  return roles.filter(
    (r) => text(r.name, lang).toLowerCase().includes(q) || r.key.toLowerCase().includes(q),
  );
}

/** The word "Portal" for eyes; a screen reader hears it in the name of what carries it. */
function PortalMark() {
  const { t } = useTranslation('builder');
  return (
    <Badge variant="outline" aria-hidden="true" data-slot="role-picker-portal">
      {t('roles.portal.mark')}
    </Badge>
  );
}

/** A chosen role's name; a role for the customers of the portal carries the mark. */
export function RoleName({ name, portal }: { name: string; portal: boolean }) {
  const { t } = useTranslation('builder');
  if (!portal) return <span>{name}</span>;
  return (
    <>
      <span aria-hidden="true">{name}</span>
      <PortalMark />
      <span className="sr-only">{t('portal.markedName', { name })}</span>
    </>
  );
}

export function RolePicker({
  roles,
  value,
  onChange,
  max,
  label,
  describedBy,
  className,
}: RolePickerProps) {
  const { t, i18n } = useTranslation('builder');
  const base = useId();
  const listId = `${base}-list`;
  const statusId = `${base}-status`;
  const root = useRef<HTMLFieldSetElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const focusAfter = useRef<number | null>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [refused, setRefused] = useState(false);
  const lang = i18n.language;
  const nameOf = (r: RolePickerRole) => text(r.name, lang) || r.key;
  const byId = useMemo(() => new Map(roles.map((r) => [r.id, r])), [roles]);
  const matches = useMemo(() => matchRoles(roles, query, lang), [roles, query, lang]);
  const chosen = useMemo(() => new Set(value), [value]);
  const shown = open && matches.length > 0;
  const at = Math.min(active, Math.max(matches.length - 1, 0));
  const start = Math.max(
    0,
    Math.min(at - Math.floor(ROLE_PICKER_PAGE / 2), matches.length - ROLE_PICKER_PAGE),
  );
  const visible = matches.slice(start, start + ROLE_PICKER_PAGE);
  const optionId = (id: string) => `${base}-o-${id}`;

  // After a chip is removed, focus goes to the chip that took its place, else the one before it,
  // else the box: it is never lost with the removed button.
  useEffect(() => {
    const index = focusAfter.current;
    if (index === null) return;
    focusAfter.current = null;
    const buttons = root.current?.querySelectorAll<HTMLElement>('[data-chip-remove]') ?? [];
    (buttons[Math.min(index, buttons.length - 1)] ?? input.current)?.focus();
  }, [value]);

  const toggle = (id: string) => {
    if (chosen.has(id)) {
      setRefused(false);
      onChange(value.filter((v) => v !== id));
      return;
    }
    if (value.length >= max) {
      setRefused(true);
      return;
    }
    setRefused(false);
    onChange([...value, id]);
  };

  const close = () => {
    setOpen(false);
    setRefused(false);
  };

  const move = (to: number) => {
    setOpen(true);
    setActive(Math.max(0, Math.min(to, matches.length - 1)));
  };

  return (
    <fieldset
      ref={root}
      aria-describedby={describedBy}
      data-slot="role-picker"
      className={cn('m-0 flex min-w-0 flex-col gap-2 border-0 p-0', className)}
      onBlur={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <legend className="mb-1 p-0 text-sm font-medium">{label}</legend>
      {value.length > 0 ? (
        <ul
          aria-label={t('rolePicker.chosenList', { label })}
          data-slot="role-picker-chips"
          className="m-0 flex list-none flex-wrap gap-1 p-0"
        >
          {value.map((id, index) => {
            const role = byId.get(id);
            const name = role ? nameOf(role) : id;
            const marked = role?.audience === 'portal';
            const spoken = marked ? t('portal.markedName', { name }) : name;
            return (
              <li key={id} data-role-id={id}>
                <Badge variant="secondary" className="gap-1 ps-2 pe-0.5">
                  <RoleName name={name} portal={marked} />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    className="size-5 rounded-full"
                    data-chip-remove=""
                    aria-label={t('rolePicker.remove', { name: spoken })}
                    onClick={() => {
                      focusAfter.current = index;
                      setRefused(false);
                      onChange(value.filter((v) => v !== id));
                    }}
                  >
                    <span aria-hidden="true">×</span>
                  </Button>
                </Badge>
              </li>
            );
          })}
        </ul>
      ) : null}
      <div className="relative">
        <Input
          ref={input}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-label={t('rolePicker.search', { label })}
          aria-expanded={shown}
          aria-controls={shown ? listId : undefined}
          aria-autocomplete="list"
          aria-activedescendant={shown && matches[at] ? optionId(matches[at].id) : undefined}
          aria-describedby={statusId}
          placeholder={t('rolePicker.placeholder')}
          value={query}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            const active = matches[at];
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              move(open ? at + 1 : at);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              move(open ? at - 1 : at);
            } else if (e.key === 'PageDown' && shown) {
              e.preventDefault();
              move(at + ROLE_PICKER_PAGE);
            } else if (e.key === 'PageUp' && shown) {
              e.preventDefault();
              move(at - ROLE_PICKER_PAGE);
            } else if (e.key === 'Enter' && shown) {
              e.preventDefault();
              if (active) toggle(active.id);
            } else if (e.key === ' ' && shown && query === '') {
              // A space in a name is typed; with nothing typed it toggles, as Enter does.
              e.preventDefault();
              if (active) toggle(active.id);
            } else if (e.key === 'Escape' && open) {
              e.preventDefault();
              e.stopPropagation();
              close();
              input.current?.focus();
            }
          }}
        />
        {shown ? (
          <div
            data-slot="role-picker-popup"
            className="absolute inset-x-0 top-full z-20 mt-1 rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
          >
            <div
              id={listId}
              role="listbox"
              aria-label={label}
              aria-multiselectable="true"
              className="flex flex-col"
            >
              {visible.map((r, i) => {
                const on = chosen.has(r.id);
                const name = nameOf(r);
                return (
                  // biome-ignore lint/a11y/useFocusableInteractive: focus stays in the box (aria-activedescendant)
                  // biome-ignore lint/a11y/useKeyWithClickEvents: the box handles the keys
                  <div
                    key={r.id}
                    id={optionId(r.id)}
                    role="option"
                    aria-selected={on}
                    aria-label={
                      r.audience === 'portal' ? t('portal.markedName', { name }) : undefined
                    }
                    aria-disabled={!on && value.length >= max ? true : undefined}
                    aria-posinset={start + i + 1}
                    aria-setsize={matches.length}
                    data-role-key={r.key}
                    data-active={start + i === at ? 'true' : undefined}
                    className={cn(
                      'flex cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
                      start + i === at && 'bg-accent text-accent-foreground',
                      !on && value.length >= max && 'opacity-50',
                    )}
                    // The box keeps the focus while the mouse chooses.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setActive(start + i);
                      toggle(r.id);
                    }}
                  >
                    <span aria-hidden="true" className="w-4 text-center">
                      {on ? '✓' : ''}
                    </span>
                    <span className="min-w-0 truncate">{name}</span>
                    {r.audience === 'portal' ? <PortalMark /> : null}
                    {name !== r.key ? (
                      <span className="ms-auto text-xs text-muted-foreground">{r.key}</span>
                    ) : null}
                  </div>
                );
              })}
            </div>
            {matches.length > ROLE_PICKER_PAGE ? (
              <p className="m-0 px-2 pt-1 text-xs text-muted-foreground">
                {t('rolePicker.more', { shown: visible.length, total: matches.length })}
              </p>
            ) : null}
          </div>
        ) : null}
        {open && matches.length === 0 ? (
          <p
            aria-hidden="true"
            data-slot="role-picker-empty"
            className="absolute inset-x-0 top-full z-20 m-0 mt-1 rounded-md border bg-popover p-2 text-sm text-muted-foreground shadow-md"
          >
            {t('rolePicker.noMatch')}
          </p>
        ) : null}
      </div>
      <p
        id={statusId}
        aria-live="polite"
        aria-atomic="true"
        data-slot="role-picker-count"
        className="m-0 text-xs text-muted-foreground"
      >
        {t('rolePicker.count', { count: value.length, max })}
        {open && matches.length === 0 ? (
          <span className="sr-only"> {t('rolePicker.noMatch')}</span>
        ) : null}
      </p>
      {refused ? (
        <p role="alert" data-slot="role-picker-limit" className="m-0 text-sm text-destructive">
          {t('rolePicker.limit', { max })}
        </p>
      ) : null}
    </fieldset>
  );
}
