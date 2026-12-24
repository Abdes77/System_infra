// "Try it" (QU06.13): saves the draft and asks the preview client for the rows of the open source,
// once for one click and never by itself. Each try counts as one call of the month.
import { printValue } from '@erp/blocks';
import { DATA_SOURCE_COLUMNS_MAX, type DataSourceBody, type DataSourceParam } from '@erp/config';
import { text, useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { canonicalJson } from '@erp/workflow';
import { useEffect, useId, useRef, useState } from 'react';
import { canPublish as mayPublish } from '../access.ts';
import { useBuilder } from '../context.tsx';
import { selectClass } from '../forms/parts.tsx';
import type { PreviewApi } from '../preview/Preview.tsx';
import { Place } from './fields.tsx';
import { GENERAL, type Reason, reasonOf } from './reasons.ts';

/** The most rows the panel draws. */
export const TRY_ROWS = 50;
/** The most characters `dataSources.rows` takes for a text parameter. */
const PARAM_TEXT_MAX = 500;

type RowsApi = NonNullable<PreviewApi['dataSources']>;
type Answer = Awaited<ReturnType<RowsApi['rows']>>;

export interface TrySource {
  key: string;
  body: DataSourceBody;
}

export interface TryPanelProps {
  id: string;
  /** What the form stands for now. */
  now: TrySource;
  /** What the draft holds; null: not saved yet. */
  stored: TrySource | null;
  /** The form differs from the draft. */
  dirty: boolean;
  /** The form has a mistake: nothing is saved or called. */
  faulty: boolean;
  /** A save of the form is under way. */
  busy: boolean;
  /** Stores the form in the draft; false when it was refused. */
  save(): Promise<boolean>;
}

type Outcome = { tried: string } & ({ answer: Answer } | { reason: Reason });

/** What was typed belongs to a parameter of one name and one type. */
const fieldOf = (p: DataSourceParam): string => `${p.type}:${p.name}`;
/** The own member of what is keyed by the names of parameters: `constructor` is such a name. */
const ownOf = (of: Record<string, string> | undefined, name: string): string | undefined =>
  of && Object.hasOwn(of, name) ? of[name] : undefined;

const versionOf = (s: TrySource): string => canonicalJson([s.key, s.body]);

export function TryPanel(props: TryPanelProps) {
  const { previewApi, store } = useBuilder();
  const { t } = useTranslation('datasources');
  const api = previewApi?.dataSources;
  if (!api?.rows || !store.state) return null;
  if (!mayPublish(store.state.grants)) {
    return (
      <p data-slot="data-source-try" className="m-0 text-sm text-muted-foreground">
        {t('try.onlyPublisher')}
      </p>
    );
  }
  return <Trier {...props} api={api} />;
}

function Trier({
  api,
  id,
  now,
  stored,
  dirty,
  faulty,
  busy,
  save,
}: TryPanelProps & { api: RowsApi }) {
  const { store } = useBuilder();
  const { t, i18n } = useTranslation('datasources');
  const headingId = useId();
  const whyId = useId();
  /** By `fieldOf`. */
  const [values, setValues] = useState<Record<string, string>>({});
  const [working, setWorking] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  /** The reason no call was made. */
  const [stopped, setStopped] = useState<string | null>(null);
  const [badFields, setBadFields] = useState<Record<string, string>>({});
  const running = useRef(false);
  /** The values as they were at the click: a save lies between it and the call. */
  const asked = useRef<ReturnType<typeof read>['given']>({});

  // What follows a save is done after the render that shows what the save did: the store and the
  // form in the closure of the click are those of before it.
  const [turn, setTurn] = useState(0);
  const due = useRef<{ turn: number; step: 'save' | 'call' } | null>(null);
  const turns = useRef(0);
  const then = (step: 'save' | 'call') => {
    turns.current += 1;
    due.current = { turn: turns.current, step };
    setTurn(turns.current);
  };

  const params: DataSourceParam[] = now.body.params.filter(
    (p, i, all) => p.name.trim() !== '' && all.findIndex((q) => q.name === p.name) === i,
  );

  /** The values as the procedure takes them; or what cannot be read, by name. */
  function read() {
    const given: Record<string, string | number | boolean> = {};
    const bad: Record<string, string> = {};
    for (const p of params) {
      const { name, type } = p;
      const value = values[fieldOf(p)] ?? '';
      if (value === '') continue;
      if (type === 'number') {
        const n = value.trim() === '' ? Number.NaN : Number(value);
        if (Number.isFinite(n)) given[name] = n;
        else bad[name] = 'datasources:reason.invalid_param';
      } else if (type === 'boolean') given[name] = value === 'true';
      else given[name] = value;
    }
    return { given, bad };
  }

  function stop(why: string | null) {
    running.current = false;
    setWorking(false);
    setStopped(why);
  }

  const unsaved = () => store.error !== null || store.dirty || store.invalid.size > 0;

  async function click() {
    if (running.current || busy || faulty) return;
    const { given, bad } = read();
    setBadFields(bad);
    setStopped(null);
    if (Object.keys(bad).length > 0) return;
    asked.current = given;
    running.current = true;
    setWorking(true);
    try {
      await store.flush();
    } catch {
      stop('try.notSaved');
      return;
    }
    then('save');
  }

  async function saveForm() {
    if (unsaved() || faulty) return stop(faulty ? 'try.faulty' : 'try.notSaved');
    if (dirty && !(await save())) return stop('try.notSaved');
    then('call');
  }

  async function call() {
    if (unsaved() || !stored) return stop('try.notSaved');
    const tried = versionOf(stored);
    let next: Outcome;
    try {
      next = { tried, answer: await api.rows({ dataSourceId: id, params: asked.current }) };
    } catch (error) {
      next = { tried, reason: reasonOf(error) };
    }
    stop(null);
    setOutcome(next);
  }

  useEffect(() => {
    const at = due.current;
    if (!at || at.turn !== turn) return;
    due.current = null;
    void (at.step === 'save' ? saveForm() : call());
  });

  const why = faulty ? 'try.faulty' : store.invalid.size > 0 ? 'try.notSaved' : stopped;
  const changed = outcome !== null && (dirty || outcome.tried !== versionOf(now));
  const reason = outcome && 'reason' in outcome ? outcome.reason : null;
  const answer = outcome && 'answer' in outcome ? outcome.answer : null;
  // A parameter the form does not have (any more) has no field to stand at.
  const reasonText =
    reason && (reason.text ?? (params.some((p) => ownOf(reason.params, p.name)) ? null : GENERAL));
  const off = working || busy || faulty;

  return (
    <section
      data-slot="data-source-try"
      aria-labelledby={headingId}
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <h4 id={headingId} className="m-0 text-base font-bold">
        {t('try.title')}
      </h4>
      <form
        noValidate
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void click();
        }}
      >
        {params.map((p) => {
          const key = ownOf(badFields, p.name) ?? ownOf(reason?.params, p.name);
          return (
            <Place
              key={p.name}
              place={`try.${p.name}`}
              label={p.required ? t('try.required', { name: p.name }) : p.name}
              errors={key ? [t(key)] : []}
            >
              {(control) => {
                const common = {
                  ...control,
                  'aria-required': p.required || undefined,
                  value: values[fieldOf(p)] ?? '',
                };
                const set = (value: string) => setValues((v) => ({ ...v, [fieldOf(p)]: value }));
                return p.type === 'boolean' ? (
                  <select {...common} className={selectClass} onChange={(e) => set(e.target.value)}>
                    <option value="">{t('try.unset')}</option>
                    <option value="true">{t('try.yes')}</option>
                    <option value="false">{t('try.no')}</option>
                  </select>
                ) : (
                  <Input
                    {...common}
                    dir="auto"
                    type={p.type === 'date' ? 'date' : 'text'}
                    inputMode={p.type === 'number' ? 'decimal' : undefined}
                    maxLength={PARAM_TEXT_MAX}
                    autoComplete="off"
                    onChange={(e) => set(e.target.value)}
                  />
                );
              }}
            </Place>
          );
        })}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            variant="outline"
            aria-disabled={off || undefined}
            aria-describedby={whyId}
          >
            {reason ? t('table.tryAgain') : t('try.button')}
          </Button>
          <p role="status" className="m-0 text-sm text-muted-foreground empty:hidden">
            {working ? t('try.trying') : null}
          </p>
        </div>
        <div id={whyId} className="flex flex-col gap-1">
          {why ? (
            <p
              // Said aloud only for what a click ran into, not for a form still being filled in.
              role={why === stopped ? 'alert' : undefined}
              data-slot="data-source-try-why"
              className="m-0 text-sm"
            >
              {t(why)}
            </p>
          ) : null}
          <p className="m-0 text-xs text-muted-foreground">{t('try.counts')}</p>
        </div>
      </form>

      {changed ? (
        <p role="status" data-slot="data-source-try-old" className="m-0 text-sm font-bold">
          {t('try.old')}
        </p>
      ) : null}
      {reasonText ? (
        <Alert variant="destructive" data-slot="data-source-try-reason">
          <AlertDescription>{t(reasonText)}</AlertDescription>
        </Alert>
      ) : null}
      {answer ? <Rows answer={answer} lang={i18n.language} labelledBy={headingId} /> : null}
    </section>
  );
}

/** A head cell as the board draws it, as the published block does. */
const HEAD_CLASS =
  'bg-background text-xs font-bold tracking-[0.06em] text-muted-foreground uppercase rtl:tracking-normal';

function Rows({ answer, lang, labelledBy }: { answer: Answer; lang: string; labelledBy: string }) {
  const { t } = useTranslation('datasources');
  const { t: records } = useTranslation('records');
  const cameId = useId();
  const context = {
    lang,
    t: records,
  } as unknown as Parameters<typeof printValue>[2];
  const columns = answer.columns.slice(0, DATA_SOURCE_COLUMNS_MAX);
  const shown = answer.rows.slice(0, TRY_ROWS);
  return (
    <div data-slot="data-source-try-rows" className="flex min-w-0 flex-col gap-2">
      <p id={cameId} role="status" className="m-0 text-sm">
        {answer.rows.length === 0 ? t('table.empty') : t('try.came', { count: answer.rows.length })}
      </p>
      {shown.length > 0 ? (
        // A region of its own that takes the focus, so that a wide table scrolls by keyboard.
        <section
          aria-labelledby={cameId}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region needs the focus.
          tabIndex={0}
          className="overflow-x-auto outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&>[data-slot=table-container]]:overflow-visible"
        >
          <Table aria-labelledby={labelledBy}>
            <TableHeader>
              <TableRow>
                {columns.map((c) => (
                  <TableHead key={c.key} className={HEAD_CLASS}>
                    {text(c.name, lang) || c.key}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((row, n) => (
                // The rows of one answer have no ids and are never reordered.
                <TableRow key={n}>
                  {columns.map((c, i) => (
                    <TableCell key={c.key}>
                      {printValue(
                        {
                          id: c.key,
                          key: c.key,
                          type: c.type === 'datetime' ? 'dateTime' : c.type,
                        },
                        row[i],
                        context,
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      ) : null}
      {answer.rows.length > shown.length ? (
        <p className="m-0 text-sm text-muted-foreground">
          {t('try.first', { count: shown.length })}
        </p>
      ) : null}
      {answer.truncated ? (
        <p data-slot="data-source-try-truncated" className="m-0 text-sm text-muted-foreground">
          {t('try.truncated')}
        </p>
      ) : null}
    </div>
  );
}
