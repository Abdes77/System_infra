// The input of a `user` field: a combobox of the tenant's people. Typing asks the people lookup
// (`usePeople`), choosing a person stores the user id through `normalizeValue`, and the chosen
// person's name comes from `usePeopleNames`. It is built like the reference picker of
// `FieldInput.tsx`, with the arrow keys added.
import { useTranslation } from '@erp/i18n';
import { normalizeValue } from '@erp/records/model';
import { useId, useState } from 'react';
import { usePeople, usePeopleNames } from '../hooks.ts';
import type { FieldInputProps } from './FieldInput.tsx';

const CONTROL =
  'border-input bg-background w-full rounded-md border px-3 py-1.5 text-sm aria-invalid:border-destructive';

export function UserPicker(props: FieldInputProps) {
  const { field, value, onChange, onIssue } = props;
  const { t } = useTranslation('records');
  const auto = useId();
  const id = props.id ?? auto;
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const term = search.trim();
  const found = usePeople(term);
  const selected = typeof value === 'string' && value !== '' ? value : null;
  const names = usePeopleNames(selected ? [selected] : []);
  // A member without a name shows the id; an id the lookup leaves out is someone who left.
  const selectedName = selected
    ? selected in names
      ? names[selected] || selected
      : t('user.unknown')
    : '';
  const people = found.people;
  const current = open && people.length > 0 ? Math.min(active, people.length - 1) : -1;

  const pick = (next: string | null) => {
    const r = normalizeValue(field, next);
    if (r.ok) {
      onIssue?.(null);
      onChange(r.value);
      setOpen(false);
      setSearch('');
      setActive(0);
    } else onIssue?.(r.code);
  };
  const optionId = (i: number) => `${id}-option-${i}`;

  return (
    <span className="relative flex flex-col gap-1" data-slot="field-input" data-type="user">
      <span className="flex items-center gap-2">
        <input
          id={id}
          type="search"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-describedby={props.describedBy}
          aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          className={CONTROL}
          disabled={props.disabled}
          placeholder={selected ? selectedName : t('user.search')}
          value={search}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setSearch(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!open) setOpen(true);
              else if (people.length > 0) setActive((current + 1) % people.length);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (!open) setOpen(true);
              else if (people.length > 0) setActive((current <= 0 ? people.length : current) - 1);
            } else if (e.key === 'Enter') {
              const person = people[current];
              if (open && person) {
                e.preventDefault();
                pick(person.id);
              }
            } else if (e.key === 'Escape' && open) {
              e.preventDefault();
              setOpen(false);
            }
          }}
        />
        {selected && (
          <button
            type="button"
            className="text-sm underline"
            disabled={props.disabled}
            onClick={() => pick(null)}
          >
            {t('user.clear')}
          </button>
        )}
      </span>
      {selected && !open && (
        <span className="text-sm" data-slot="user-selected">
          {selectedName}
        </span>
      )}
      {open && (
        <div
          id={`${id}-list`}
          role="listbox"
          className="bg-popover absolute inset-x-0 top-full z-10 max-h-60 overflow-auto rounded-md border"
        >
          {term !== '' && found.status === 'pending' && (
            <div className="text-muted-foreground px-3 py-1.5 text-sm">{t('user.loading')}</div>
          )}
          {term !== '' && found.status === 'success' && people.length === 0 && (
            <div className="text-muted-foreground px-3 py-1.5 text-sm">{t('user.noMatches')}</div>
          )}
          {people.map((p, i) => (
            <div
              key={p.id}
              id={optionId(i)}
              role="option"
              aria-selected={p.id === selected}
              data-active={i === current ? '' : undefined}
              tabIndex={-1}
              className="hover:bg-accent data-active:bg-accent cursor-pointer px-3 py-1.5 text-sm"
              onClick={() => pick(p.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') pick(p.id);
              }}
            >
              {p.name || p.id}
            </div>
          ))}
        </div>
      )}
    </span>
  );
}
