// The search box that chooses a record of one type: the control of a `reference` field, without the
// page around it. The record types are given to it, so it also stands where no page is open (a
// settings drawer). It reads records and names through the block runtime; which records are offered
// is the record store's decision.
import { useTranslation } from '@erp/i18n';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { type PageScope, useLabels, useRecords } from '../hooks.ts';
import { CONTROL } from './DraftControl.tsx';
import { referenceText } from './FieldValue.tsx';

export interface RecordPickerProps {
  /** The record type to choose from. */
  typeId: string;
  /** The record types the user may see; the one of `typeId` says which field names a record. */
  recordTypes: PageScope['recordTypes'];
  /** The chosen record; `null` when none. */
  value: string | null;
  /** Called with the chosen record, `null` when it is taken away; `false` keeps the list open. */
  onChange(value: string | null): unknown;
  /** Id of the search box, for a label's `htmlFor`. */
  id: string;
  /** Ids of messages about the value, for the box's `aria-describedby`. */
  describedBy?: string;
  disabled?: boolean;
}

const PICKER_LIMIT = 20;
/** The list is lower than its options: the one the arrow keys are at is scrolled to. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: 'nearest' });
const POPUP = 'bg-popover absolute inset-x-0 top-full z-10 rounded-md border';

export function RecordPicker(props: RecordPickerProps) {
  const { typeId, value: selected, id } = props;
  const { t } = useTranslation('records');
  const [search, setSearch] = useState('');
  const [opened, setOpen] = useState(false);
  // Switched off while its list is open (a form being sent): nothing more is chosen from it.
  const open = opened && !props.disabled;
  // The option the arrow keys are at; none until one was pressed or something was typed, so that Enter
  // in a field that was only reached never replaces what stands in it.
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLSpanElement>(null);
  const recordType = props.recordTypes.find((rt) => rt.id === typeId);
  const labelFieldId = recordType?.labelFieldId;
  const nameless = recordType !== undefined && !labelFieldId;
  const term = search.trim();
  const records = useRecords({
    typeId,
    limit: PICKER_LIMIT,
    ...(term && labelFieldId
      ? {
          filter: {
            v: 1 as const,
            root: {
              op: 'contains' as const,
              left: { field: labelFieldId },
              right: { value: term },
            },
          },
        }
      : {}),
  });
  const count = records.rows.length;
  const failed = records.status === 'error' && count === 0;
  const current = open ? Math.min(active, count - 1) : -1;
  const optionId = (i: number) => `${id}-option-${i}`;
  const ids = [...(selected ? [selected] : []), ...records.rows.map((r) => r.id)];
  const names = useLabels(typeId, ids);
  const nameOf = (recordId: string) => referenceText(names, recordId, t);

  // Escape closes the list alone. A drawer around the picker listens on the document in the
  // capture phase and keeps itself open only for an event that is already handled.
  useEffect(() => {
    if (!open) return;
    const close = (e: globalThis.KeyboardEvent) => {
      // An Escape that an input method still uses is its own.
      if (e.key !== 'Escape' || e.keyCode === 229) return;
      // The list is also this Escape's when a press in it moved the focus to an option or, from a line
      // that takes none, to what stands around the picker (the drawer itself, the page).
      const at = e.target instanceof Node ? e.target : null;
      if (!at || !(box.current?.contains(at) || at.contains(box.current))) return;
      e.preventDefault();
      setOpen(false);
      setActive(-1);
    };
    // A press elsewhere closes it too: it lies over what stands below. Only once the press is done,
    // because the line of the chosen record that comes back moves what is being pressed.
    const leave = (e: MouseEvent) => {
      if (e.target instanceof Node && box.current?.contains(e.target)) return;
      setOpen(false);
      setActive(-1);
    };
    window.addEventListener('keydown', close, true);
    window.addEventListener('click', leave, true);
    return () => {
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('click', leave, true);
    };
  }, [open]);

  const pick = (next: string | null) => {
    if (props.onChange(next) !== false) {
      setOpen(false);
      setSearch('');
      setActive(-1);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    // The keys of an input method (Japanese, Chinese) that is still making a word are its own.
    if (e.keyCode === 229) return;
    const row = records.rows[current];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOpen(true);
      const from = e.key === 'ArrowDown' ? current + 1 : (current < 0 ? count : current) - 1;
      if (count > 0) setActive((from + count) % count);
    } else if (e.key === 'Enter' && open && (row || term)) {
      // A search that has not answered yet, or found nothing, does not send the form either.
      e.preventDefault();
      if (row) pick(row.id);
    } else if (open && (e.key === 'Escape' || e.key === 'Tab')) {
      // Tab goes on to the next field, which the open list would lie over.
      if (e.key === 'Escape') e.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  };
  const describedBy = [props.describedBy, nameless ? `${id}-scroll` : undefined]
    .filter(Boolean)
    .join(' ');
  return (
    <span
      ref={box}
      className="relative flex flex-col gap-1"
      data-slot="field-input"
      data-type="reference"
    >
      {nameless && (
        <span id={`${id}-scroll`} className="text-muted-foreground text-sm">
          {t('field.scrollOnly')}
        </span>
      )}
      <span className="flex items-center gap-2">
        <input
          id={id}
          type="search"
          role="combobox"
          aria-expanded={open && !failed}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-describedby={describedBy || undefined}
          aria-activedescendant={current >= 0 ? optionId(current) : undefined}
          className={CONTROL}
          disabled={props.disabled}
          placeholder={selected ? nameOf(selected) : t('field.search')}
          value={search}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          onChange={(e) => {
            setSearch(e.target.value);
            // Without a name field nothing was searched: Enter would take a record nobody asked for.
            setActive(labelFieldId && e.target.value.trim() ? 0 : -1);
            setOpen(true);
          }}
        />
        {selected && (
          <button
            type="button"
            className="text-sm underline"
            disabled={props.disabled}
            onClick={() => pick(null)}
          >
            {t('field.clear')}
          </button>
        )}
      </span>
      {selected && !open && (
        <span className="text-sm" data-slot="reference-selected">
          {nameOf(selected)}
        </span>
      )}
      {open && failed && (
        <div role="alert" className={`${POPUP} text-destructive px-3 py-1.5 text-sm`}>
          {t('field.searchFailed')}
        </div>
      )}
      {open && !failed && (
        <div id={`${id}-list`} role="listbox" className={`${POPUP} max-h-60 overflow-auto`}>
          {records.status === 'pending' && (
            <div className="text-muted-foreground px-3 py-1.5 text-sm">{t('field.loading')}</div>
          )}
          {records.status === 'success' && records.rows.length === 0 && (
            <div className="text-muted-foreground px-3 py-1.5 text-sm">{t('field.noMatches')}</div>
          )}
          {records.rows.map((r, i) => (
            <div
              key={r.id}
              ref={i === current ? intoView : undefined}
              id={optionId(i)}
              role="option"
              aria-selected={r.id === selected}
              data-active={i === current ? '' : undefined}
              tabIndex={-1}
              className="hover:bg-accent data-active:bg-accent cursor-pointer px-3 py-1.5 text-sm"
              onClick={() => pick(r.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') pick(r.id);
              }}
            >
              {nameOf(r.id)}
            </div>
          ))}
        </div>
      )}
    </span>
  );
}
