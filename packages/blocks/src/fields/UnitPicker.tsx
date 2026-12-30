// The `orgUnit` field: a combobox of the tree of units (`useUnits`), and the name of a stored
// unit. No widget here ever shows a unit's id. A component calls `useUnits` only when its parent
// found a lookup (`hasUnits()`), so switching `org.units` draws the other component.
import { useTranslation } from '@erp/i18n';
import { normalizeValue } from '@erp/records/model';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { type UnitOption, type UnitsState, useUnits } from '../hooks.ts';
import type { FieldInputProps } from './FieldInput.tsx';
import { searchUnits } from './unit-search.ts';

/** The most options the open list draws; the search finds the others. */
const UNIT_OPTIONS_SHOWN = 50;
/** Deeper units are indented as far as this depth, so that their names stay readable. */
const DEPTH_SHOWN = 8;

const CONTROL =
  'border-input bg-background w-full rounded-md border px-3 py-1.5 text-sm aria-invalid:border-destructive';
const NOTE = 'text-muted-foreground px-3 py-1.5 text-sm';

const nameOf = (unit: UnitOption) => unit.path[unit.path.length - 1] ?? '';

/** The words for a stored unit id: its name, or what stands for it while there is none. */
function useUnitText(state: UnitsState, id: string): string {
  const { t } = useTranslation('records');
  if (state.status === 'pending') return t('unit.loading');
  if (state.status === 'error') return t('unit.failed');
  const unit = state.units.find((u) => u.id === id);
  if (!unit) return t('unit.unknown');
  return unit.archived ? t('unit.archived', { name: nameOf(unit) }) : nameOf(unit);
}

function Retry({ state }: { state: UnitsState }) {
  const { t } = useTranslation('records');
  return (
    <button
      type="button"
      className="min-h-9 text-sm underline"
      // In a list the value stands in a row that opens the record.
      onClick={(e) => {
        e.stopPropagation();
        state.refetch();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {t('unit.retry')}
    </button>
  );
}

/** The name of a stored unit (a detail, a list cell, a read-only field). */
export function UnitValue({ id }: { id: string }) {
  const state = useUnits();
  const words = useUnitText(state, id);
  if (state.status !== 'error') return <>{words}</>;
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span role="alert">{words}</span>
      <Retry state={state} />
    </span>
  );
}

/** The input while the runtime has no unit lookup: read-only, the stored unit unnamed. */
export function UnitOff(props: FieldInputProps) {
  const { t } = useTranslation('records');
  return (
    <span className="flex flex-col gap-1" data-slot="field-input" data-type="orgUnit">
      <input
        id={props.id}
        readOnly
        aria-label={props.label}
        aria-describedby={props.describedBy}
        className={CONTROL}
        disabled={props.disabled}
        value={props.value ? t('unit.off') : ''}
        placeholder={t('unit.switchedOff')}
      />
    </span>
  );
}

export function UnitPicker(props: FieldInputProps) {
  const { field, value, onChange, onIssue } = props;
  const { t } = useTranslation('records');
  const auto = useId();
  const id = props.id ?? auto;
  const state = useUnits();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  /** The option the person moved to; null until then. */
  const [active, setActive] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const selected = typeof value === 'string' && value !== '' ? value : null;
  const selectedText = useUnitText(state, selected ?? '');

  // Archived units are not offered.
  const offered = useMemo(() => state.units.filter((u) => !u.archived), [state.units]);
  const repeated = useMemo(() => {
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const u of offered) (seen.has(nameOf(u)) ? twice : seen).add(nameOf(u));
    return twice;
  }, [offered]);
  const matches = useMemo(
    () => (open ? searchUnits(offered, search) : []),
    [open, offered, search],
  );
  const shown = matches.slice(0, UNIT_OPTIONS_SHOWN);
  // The list opens on the stored unit, so that Enter alone never replaces it. One that is not in
  // the list (archived, unknown, further down) leaves no option active.
  const start = active ?? (selected ? shown.findIndex((u) => u.id === selected) : 0);
  const current = Math.min(start, shown.length - 1);
  const expanded = open && shown.length > 0;
  const optionId = (i: number) => `${id}-option-${i}`;

  useEffect(() => {
    if (expanded && current >= 0) {
      document.getElementById(`${id}-option-${current}`)?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [expanded, current, id]);

  // Escape closes the list alone. A drawer around the form listens on the document in the
  // capture phase and keeps itself open only for an event that is already handled.
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.target !== input.current) return;
      e.preventDefault();
      setOpen(false);
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [open]);

  const close = () => {
    setOpen(false);
    setSearch('');
    setActive(null);
  };
  const pick = (next: string | null) => {
    const r = normalizeValue(field, next);
    if (r.ok) {
      onIssue?.(null);
      onChange(r.value);
      close();
    } else onIssue?.(r.code);
  };
  const move = (step: 1 | -1) => {
    if (!open) setOpen(true);
    // Without an option on screen (loading, no match) there is nothing to move to.
    else if (shown.length === 0) return;
    else if (current < 0) setActive(step === 1 ? 0 : shown.length - 1);
    else setActive((current + step + shown.length) % shown.length);
  };

  let note: string | null = null;
  if (state.status === 'success') {
    if (offered.length === 0) note = t('unit.none');
    else if (matches.length === 0) note = t('unit.noMatches');
    else if (matches.length > shown.length) note = t('unit.more');
  }

  return (
    <span className="flex min-w-48 flex-col gap-1" data-slot="field-input" data-type="orgUnit">
      <span className="relative flex items-center gap-2">
        <input
          ref={input}
          id={id}
          type="search"
          role="combobox"
          aria-expanded={expanded}
          aria-controls={expanded ? `${id}-list` : undefined}
          aria-autocomplete="list"
          aria-activedescendant={expanded && current >= 0 ? optionId(current) : undefined}
          aria-label={props.label}
          aria-describedby={props.describedBy}
          autoComplete="off"
          className={CONTROL}
          disabled={props.disabled}
          placeholder={selected ? selectedText : t('unit.search')}
          value={search}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={close}
          onChange={(e) => {
            setSearch(e.target.value);
            setActive(e.target.value.trim() === '' ? null : 0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              move(e.key === 'ArrowDown' ? 1 : -1);
            } else if (e.key === 'Enter' && open) {
              // Enter in an open list never sends the form around it.
              e.preventDefault();
              const unit = shown[current];
              if (unit) pick(unit.id);
            }
          }}
        />
        {selected && (
          <button
            type="button"
            className="min-h-9 shrink-0 text-sm underline"
            disabled={props.disabled}
            onClick={() => {
              // This button goes with the value; the focus must not go with it. The focus opens the
              // list and `pick` closes it again: Enter after a clear must not choose the first unit.
              input.current?.focus();
              pick(null);
            }}
          >
            {t('unit.clear')}
          </button>
        )}
        {open && state.status === 'success' && (
          // A press inside the list keeps the focus, and with it the list, on the input.
          // biome-ignore lint/a11y/noStaticElementInteractions: it takes no action of its own
          <span
            data-slot="unit-popup"
            className="bg-popover absolute inset-x-0 top-full z-10 flex flex-col rounded-md border"
            onMouseDown={(e) => e.preventDefault()}
          >
            {shown.length > 0 && (
              <div
                id={`${id}-list`}
                role="listbox"
                aria-label={t('unit.list')}
                className="max-h-60 overflow-auto"
              >
                {shown.map((u, i) => (
                  <div
                    key={u.id}
                    id={optionId(i)}
                    role="option"
                    aria-selected={u.id === selected}
                    data-active={i === current ? '' : undefined}
                    data-depth={u.depth}
                    tabIndex={-1}
                    className="hover:bg-accent data-active:bg-accent flex min-h-9 cursor-pointer flex-col justify-center py-1.5 pe-3 text-sm"
                    style={{ paddingInlineStart: `${0.75 + Math.min(u.depth, DEPTH_SHOWN)}rem` }}
                    onClick={() => pick(u.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') pick(u.id);
                    }}
                  >
                    <span>{nameOf(u)}</span>
                    {repeated.has(nameOf(u)) && (
                      <span data-slot="unit-path" className="text-muted-foreground text-xs">
                        {u.path.join(' / ')}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
            {note && (
              <span role="status" className={NOTE}>
                {note}
              </span>
            )}
          </span>
        )}
      </span>
      {state.status === 'pending' && (
        <span role="status" className="text-muted-foreground text-sm">
          {t('unit.loading')}
        </span>
      )}
      {state.status === 'error' && (
        <span className="flex flex-wrap items-center gap-2">
          <span role="alert" className="text-destructive text-sm">
            {t('unit.failed')}
          </span>
          <Retry state={state} />
        </span>
      )}
      {/* Also under the open list: a line that came back when the focus leaves would move the
          button below away from the press that took the focus. */}
      {state.status === 'success' && selected && (
        <span className="text-sm" data-slot="unit-selected">
          {selectedText}
        </span>
      )}
    </span>
  );
}
