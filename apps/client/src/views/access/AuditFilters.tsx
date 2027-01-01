// The filters of the audit log page and its export (QU02.10). The filters live in the address, so
// back, reload and a sent link work. Days are the reader's own: `from` goes to the server as the
// start of the day and `to` as its last millisecond, both as UTC instants. The export asks the
// server with `HEAD` first and says its refusal in words; only then it follows the link.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  cn,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@erp/ui';
import { SELECT_CLASS, useReturnFocus } from '@erp/ui/page-parts';
import { useQuery } from '@tanstack/react-query';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { api, queryClient } from '../../api';
import { AUDIT_ACTIONS, AUDIT_KINDS, actionKey, kindKey } from './audit-words';

/** The longest window of one export, as the server counts it (`routes/audit-export.ts`). */
const EXPORT_MAX_MS = 366 * 86_400_000;

export interface Filters {
  from: string;
  to: string;
  who: string;
  action: string;
  object: string;
  staff: boolean;
}

export const NO_FILTERS: Filters = {
  from: '',
  to: '',
  who: '',
  action: '',
  object: '',
  staff: false,
};

export function filtersOf(search: string): Filters {
  const read = new URLSearchParams(search);
  return {
    from: read.get('from') ?? '',
    to: read.get('to') ?? '',
    who: read.get('who') ?? '',
    action: read.get('action') ?? '',
    object: read.get('object') ?? '',
    staff: read.get('staff') === 'true',
  };
}

export function searchOf(filters: Filters): string {
  const written = new URLSearchParams();
  for (const key of ['from', 'to', 'who', 'action', 'object'] as const) {
    if (filters[key]) written.set(key, filters[key]);
  }
  if (filters.staff) written.set('staff', 'true');
  return written.size > 0 ? `?${written}` : '';
}

export const isFiltered = (filters: Filters) => searchOf(filters) !== '';

/** Whether the days are the only filter: then an empty list says something of the period. */
export const isPeriodOnly = (filters: Filters) =>
  isFiltered(filters) && !isFiltered({ ...filters, from: '', to: '' });

/** Midnight of the reader's day `text`, `later` days on; null when `text` is not a day. */
function midnight(text: string, later: number): Date | null {
  const found = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!found) return null;
  const [, year, month, day] = found.map(Number) as [number, number, number, number];
  const at = new Date(2000, 0, 1);
  at.setFullYear(year, month - 1, day);
  at.setHours(0, 0, 0, 0);
  if (at.getMonth() !== month - 1 || at.getDate() !== day) return null;
  if (later) {
    at.setDate(at.getDate() + later);
    at.setHours(0, 0, 0, 0);
  }
  return at;
}

// A text that is no day is sent as it is: the server says which filter it refuses.
export const dayStart = (text: string) => midnight(text, 0)?.toISOString() ?? text;
export const dayEnd = (text: string) => {
  const next = midnight(text, 1);
  return next ? new Date(next.getTime() - 1).toISOString() : text;
};

/** What `audit.list` and the export are asked for. */
export function queryOf(filters: Filters) {
  return {
    ...(filters.from ? { from: dayStart(filters.from) } : {}),
    ...(filters.to ? { to: dayEnd(filters.to) } : {}),
    ...(filters.who ? { actorUserId: filters.who } : {}),
    ...(filters.action ? { action: filters.action } : {}),
    ...(filters.object ? { objectKind: filters.object } : {}),
    ...(filters.staff ? { staffOnly: true } : {}),
  };
}

/** Why a period cannot be exported, or null. */
export function periodProblem(from: string, to: string) {
  if (!from || !to) return 'needPeriod' as const;
  const start = midnight(from, 0);
  const next = midnight(to, 1);
  if (!start || !next) return 'needDay' as const;
  const length = next.getTime() - 1 - start.getTime();
  if (length < 0) return 'endFirst' as const;
  return length > EXPORT_MAX_MS ? ('tooLong' as const) : null;
}

/** How the chosen person is called; null while that is read. */
function useName(id: string): string | null {
  const { t } = useTranslation('access');
  const found = useQuery(
    {
      queryKey: ['audit', 'people', [id]],
      queryFn: () => api.people.list({ ids: [id] }),
      enabled: id !== '',
      retry: false,
    },
    queryClient,
  );
  if (found.isError) return t('audit.by.member');
  if (!found.data) return null;
  const person = found.data.people[0];
  // A member who signed up by email may have no name.
  return person ? person.name || t('audit.by.member') : t('audit.by.left');
}

function PersonPicker({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (id: string) => void;
  error?: string | undefined;
}) {
  const { t } = useTranslation('access');
  const id = useId();
  const [text, setText] = useState('');
  // A person's button and "Clear person" go away with their press: the focus goes on in the field.
  const input = useRef<HTMLInputElement>(null);
  const choose = (person: string) => {
    setText('');
    onChange(person);
    input.current?.focus();
  };
  const name = useName(value);
  const query = text.trim();
  const found = useQuery(
    {
      queryKey: ['audit', 'search', query],
      queryFn: () => api.people.list({ query, limit: 8 }),
      enabled: query !== '',
    },
    queryClient,
  );
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{t('audit.who')}</Label>
      <Input
        id={id}
        ref={input}
        className="h-9"
        autoComplete="off"
        placeholder={t('audit.whoHint')}
        value={text}
        aria-invalid={error !== undefined || undefined}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={(event) => setText(event.target.value)}
      />
      {query !== '' && found.data ? (
        found.data.people.length > 0 ? (
          <ul className="flex flex-col gap-1" aria-label={t('audit.who')}>
            {found.data.people.map((person) => (
              <li key={person.id}>
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 w-full justify-start"
                  onClick={() => choose(person.id)}
                >
                  <bdi>{person.name || t('audit.by.member')}</bdi>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-sm text-muted-foreground">
            {t('audit.whoNone')}
          </p>
        )
      ) : null}
      {value !== '' && name !== null ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span data-slot="audit-who">{t('audit.whoChosen', { name })}</span>
          <Button type="button" variant="outline" className="h-9" onClick={() => choose('')}>
            {t('audit.whoClear')}
          </Button>
        </div>
      ) : null}
      {error === undefined ? null : (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** A day of the address; what is being typed stays until it is a whole day. */
function DayField({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: string;
  onChange: (day: string) => void;
  error?: string | undefined;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = (next: string) => {
    if (next !== value) onChange(next);
  };
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="date"
        className="h-9"
        value={text}
        aria-invalid={error !== undefined || undefined}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          // A year typed digit by digit is a day of the year 2, 20, 202 before it is meant.
          if (next === '' || next >= '1900') commit(next);
        }}
        onBlur={() => commit(text)}
      />
      {error === undefined ? null : (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** The settings pages' select; white like the inputs beside it, for no card is behind them here. */
const SELECT = cn(SELECT_CLASS, 'bg-card');

function Choice({
  label,
  all,
  value,
  codes,
  textOf,
  onChange,
  error,
}: {
  label: string;
  all: string;
  value: string;
  codes: readonly string[];
  textOf: (code: string) => string;
  onChange: (code: string) => void;
  error?: string | undefined;
}) {
  const id = useId();
  // A code of the address without a text is offered as it is.
  const known = value === '' || codes.includes(value) ? codes : [...codes, value];
  const options = known
    .map((code) => ({ code, text: textOf(code) }))
    .sort((a, b) => a.text.localeCompare(b.text));
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        className={SELECT}
        value={value}
        aria-invalid={error !== undefined || undefined}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">{all}</option>
        {options.map((o) => (
          <option key={o.code} value={o.code}>
            {o.text}
          </option>
        ))}
      </select>
      {error === undefined ? null : (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

/** The texts of the codes: a code without one is shown as it is. */
export function useCodeText() {
  const { t } = useTranslation('access');
  const say = (key: string | null, code: string) => (key === null ? code : t(key as never));
  return {
    action: (code: string) => say(actionKey(code), code) as string,
    kind: (code: string) => say(kindKey(code), code) as string,
  };
}

export type FilterErrors = Partial<Record<'from' | 'to' | 'who' | 'action' | 'object', string>>;

export function AuditFilters({
  filters,
  errors,
  onChange,
}: {
  filters: Filters;
  errors: FilterErrors;
  onChange: (next: Filters) => void;
}) {
  const { t } = useTranslation('access');
  const words = useCodeText();
  const staffId = useId();
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const box = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={box}
      data-slot="audit-filters"
      className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-start"
    >
      <DayField
        label={t('audit.from')}
        value={filters.from}
        error={errors.from}
        onChange={(from) => set({ from })}
      />
      <DayField
        label={t('audit.to')}
        value={filters.to}
        error={errors.to}
        onChange={(to) => set({ to })}
      />
      <PersonPicker value={filters.who} error={errors.who} onChange={(who) => set({ who })} />
      <Choice
        label={t('audit.actionFilter')}
        all={t('audit.anyAction')}
        value={filters.action}
        codes={AUDIT_ACTIONS}
        textOf={words.action}
        error={errors.action}
        onChange={(action) => set({ action })}
      />
      <Choice
        label={t('audit.object')}
        all={t('audit.anyObject')}
        value={filters.object}
        codes={AUDIT_KINDS}
        textOf={words.kind}
        error={errors.object}
        onChange={(object) => set({ object })}
      />
      <div className="flex min-h-9 items-center gap-2 md:mt-5">
        <Checkbox
          id={staffId}
          checked={filters.staff}
          onCheckedChange={(on) => set({ staff: on === true })}
        />
        <Label htmlFor={staffId}>{t('audit.staff')}</Label>
      </div>
      {isFiltered(filters) ? (
        <Button
          type="button"
          variant="outline"
          className="h-9 md:mt-5"
          onClick={() => {
            onChange(NO_FILTERS);
            // The button goes away with the filters: the focus goes on at the first of them.
            box.current?.querySelector<HTMLElement>('input, select')?.focus();
          }}
        >
          {t('audit.clear')}
        </Button>
      ) : null}
    </div>
  );
}

const refusalKey = (status: number) =>
  status === 429 || status === 402 || status === 403 || status === 400 ? status : 'other';

function ExportForm({
  filters,
  onStarted,
  onClose,
}: {
  filters: Filters;
  onStarted: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['access', 'common']);
  const words = useCodeText();
  const id = useId();
  const name = useName(filters.who);
  const [from, setFrom] = useState(filters.from);
  const [to, setTo] = useState(filters.to);
  const [format, setFormat] = useState<'csv' | 'jsonl'>('csv');
  const [problem, setProblem] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const others = [
    ...(filters.who ? [`${t('audit.who')}: ${name ?? ''}`] : []),
    ...(filters.action ? [`${t('audit.actionFilter')}: ${words.action(filters.action)}`] : []),
    ...(filters.object ? [`${t('audit.object')}: ${words.kind(filters.object)}`] : []),
    ...(filters.staff ? [t('audit.staff')] : []),
  ];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (checking) return;
    const wrong = periodProblem(from, to);
    if (wrong) return setProblem(t(`audit.export.${wrong}`));
    setProblem(null);
    setChecking(true);
    const asked = queryOf({ ...filters, from, to });
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(asked)) query.set(key, String(value));
    query.set('format', format);
    const url = `/api/audit/export?${query}`;
    let status = 0;
    try {
      status = (await fetch(url, { method: 'HEAD', credentials: 'same-origin' })).status;
    } catch {
      // No answer at all: the general sentence.
    }
    setChecking(false);
    if (status !== 200) return setProblem(t(`audit.export.refused.${refusalKey(status)}`));
    const link = document.createElement('a');
    link.href = url;
    link.download = '';
    document.body.append(link);
    link.click();
    link.remove();
    onStarted();
  };

  const day = (field: 'from' | 'to', value: string, set: (v: string) => void) => (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={`${id}-${field}`}>{t(`audit.${field}`)}</Label>
      <Input
        id={`${id}-${field}`}
        type="date"
        aria-required
        className="h-9"
        value={value}
        aria-describedby={problem ? `${id}-problem` : undefined}
        onChange={(event) => {
          set(event.target.value);
          setProblem(null);
        }}
      />
    </div>
  );

  return (
    <form onSubmit={submit} noValidate className="flex min-w-0 flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {day('from', from, setFrom)}
        {day('to', to, setTo)}
      </div>
      <fieldset className="flex flex-col gap-1">
        <legend className="text-sm font-medium">{t('audit.export.format')}</legend>
        {(['csv', 'jsonl'] as const).map((value) => (
          <label key={value} className="flex min-h-9 items-center gap-2 text-sm">
            <input
              type="radio"
              name={`${id}-format`}
              checked={format === value}
              onChange={() => setFormat(value)}
            />
            {t(`audit.export.${value}`)}
          </label>
        ))}
      </fieldset>
      <div className="text-sm">
        {others.length > 0 ? (
          <>
            <p>{t('audit.export.filtersTitle')}</p>
            <ul data-slot="audit-export-filters" className="list-disc ps-5">
              {others.map((line) => (
                <li key={line} className="wrap-anywhere">
                  {line}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>{t('audit.export.noFilters')}</p>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{t('audit.export.logged')}</p>
      {problem ? (
        <Alert variant="destructive">
          <AlertDescription id={`${id}-problem`}>{problem}</AlertDescription>
        </Alert>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('common:cancel')}
        </Button>
        <Button type="submit" aria-disabled={checking || undefined}>
          {checking ? t('audit.export.checking') : t('audit.export.download')}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AuditExport({
  filters,
  open,
  onOpenChange,
  onStarted,
}: {
  filters: Filters;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStarted: () => void;
}) {
  const { t } = useTranslation(['access', 'common']);
  const returnFocus = useReturnFocus();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common:close')}
        className="max-h-[calc(100dvh-2rem)] grid-cols-1 overflow-y-auto bg-card"
        onOpenAutoFocus={returnFocus.onOpenAutoFocus}
        onCloseAutoFocus={returnFocus.onCloseAutoFocus}
      >
        <DialogHeader>
          <DialogTitle>{t('audit.export.title')}</DialogTitle>
          <DialogDescription>{t('audit.export.help')}</DialogDescription>
        </DialogHeader>
        <ExportForm
          filters={filters}
          onClose={() => onOpenChange(false)}
          onStarted={() => {
            onOpenChange(false);
            onStarted();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
