// The form of a new upgrade in waves (QU19.4): template, version, for whom, the waves and their
// limits. It draws what it is handed and asks nothing itself: `countRegion` and `searchCustomers`
// come by props (QU19.20). `checkWaves` finds what is wrong before anything is sent, `serverErrors`
// puts the server's refusal at its field, `waveInput` is what `rollouts.create` gets.
import { useTranslation } from '@erp/i18n';
import { Button, Checkbox, Input, Textarea } from '@erp/ui';
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { ChoiceRow, Field, FormDrawer, issueKeys } from '../../views/page-parts';

export const WAVE_SIZES_MAX = 10;
export const NOTE_MAX = 500;
const SIZE_MAX = 100_000;
const OBSERVE_MAX = 1_440;
const INT_MAX = 2_147_483_647;
const SELECTOR_MAX = 1_000;

export interface Customer {
  id: string;
  name: string;
  subdomain: string;
}
export interface Found {
  customers: readonly Customer[];
  total: number;
}
export type Who = 'everybody' | 'plans' | 'regions' | 'chosen';

export interface WaveValues {
  templateId: string;
  /** Null: the newest published version. */
  version: number | null;
  who: Who;
  plans: string[];
  regions: { name: string; count: number }[];
  /** A region that is typed and not yet added. */
  regionText: string;
  chosen: Customer[];
  excluded: Customer[];
  sizes: string[];
  observe: string;
  maxFailures: string;
  errorThreshold: string;
  note: string;
}

export const waveDefaults = (templateId = '', version: number | null = null): WaveValues => ({
  templateId,
  version,
  who: 'everybody',
  plans: [],
  regions: [],
  regionText: '',
  chosen: [],
  excluded: [],
  sizes: ['10', '50', '250'],
  observe: '30',
  maxFailures: '0',
  errorThreshold: '5',
  note: '',
});

/** The refusals of the form by field: the keys `t()` tries in turn. */
export type WaveErrors = Record<string, string[]>;

const refusalOf = (code: string, field: string) => issueKeys('waves', code, field);

function numberIssue(text: string, min: number, max: number): string | null {
  const typed = text.trim();
  if (typed === '') return 'required';
  if (!/^-?\d+$/.test(typed)) return 'not_whole';
  const value = Number(typed);
  return value < min || value > max ? 'out_of_range' : null;
}

/** `version` is the one the form shows: the chosen or newest one, null when there is none. */
export function checkWaves(values: WaveValues, version: number | null): WaveErrors {
  const errors: WaveErrors = {};
  const bad = (id: string, code: string | null, field = id) => {
    if (code) errors[id] = refusalOf(code, field);
  };
  if (values.templateId === '') bad('template', 'required');
  else if (version === null) bad('version', 'required');
  if (values.who === 'plans') {
    bad('plans', values.plans.length === 0 ? 'required' : null);
  }
  if (values.who === 'regions') {
    if (values.regionText.trim() !== '') bad('regions', 'not_added');
    else if (values.regions.length === 0) bad('regions', 'required');
    else if (values.regions.length > SELECTOR_MAX) bad('regions', 'out_of_range');
  }
  if (values.who === 'chosen') {
    if (values.chosen.length === 0) bad('chosen', 'required');
    else if (values.chosen.length > SELECTOR_MAX) bad('chosen', 'out_of_range');
  } else if (values.excluded.length > SELECTOR_MAX) bad('excluded', 'out_of_range');
  values.sizes.forEach((size, i) => {
    bad(`size-${i}`, numberIssue(size, 1, SIZE_MAX), 'size');
  });
  bad('observe', numberIssue(values.observe, 0, OBSERVE_MAX));
  bad('maxFailures', numberIssue(values.maxFailures, 0, INT_MAX));
  bad('errorThreshold', numberIssue(values.errorThreshold, 1, INT_MAX));
  if (values.note.length > NOTE_MAX) bad('note', 'too_long');
  return errors;
}

const SERVER_FIELDS: Record<string, string> = {
  templateId: 'template',
  version: 'version',
  waveSizes: 'sizes',
  observeMinutes: 'observe',
  maxFailures: 'maxFailures',
  errorThreshold: 'errorThreshold',
  note: 'note',
  'selector.planKeys': 'plans',
  'selector.regions': 'regions',
  'selector.tenantIds': 'chosen',
  'selector.excludeTenantIds': 'excluded',
};

/** The issues of a `VALIDATION` answer at their fields; those of no field are left out. */
export function serverErrors(issues: readonly { path: string; code: string }[]): WaveErrors {
  const errors: WaveErrors = {};
  for (const { path, code } of issues) {
    const size = /^waveSizes\.(\d+)$/.exec(path);
    const field = size
      ? 'size'
      : SERVER_FIELDS[
          path
            .split('.')
            .slice(0, path.startsWith('selector.') ? 2 : 1)
            .join('.')
        ];
    if (field) errors[size ? `size-${size[1]}` : field] ??= refusalOf(code, field);
  }
  return errors;
}

/** What is sent. `version` as in `checkWaves`; only the list of the chosen kind goes along. */
export function waveInput(values: WaveValues, version: number) {
  const selector = {
    ...(values.who === 'plans' ? { planKeys: values.plans } : {}),
    ...(values.who === 'regions' ? { regions: values.regions.map((r) => r.name) } : {}),
    ...(values.who === 'chosen' ? { tenantIds: values.chosen.map((c) => c.id) } : {}),
    ...(values.who !== 'chosen' && values.excluded.length > 0
      ? { excludeTenantIds: values.excluded.map((c) => c.id) }
      : {}),
  };
  const note = values.note.trim();
  return {
    templateId: values.templateId,
    version,
    ...(Object.keys(selector).length > 0 ? { selector } : {}),
    waveSizes: values.sizes.map(Number),
    observeMinutes: Number(values.observe),
    maxFailures: Number(values.maxFailures),
    errorThreshold: Number(values.errorThreshold),
    ...(note === '' ? {} : { note }),
  };
}

/** A part of the form that is read from the server. */
export interface Asked<T> {
  data: T | undefined;
  failed: boolean;
  retry: () => void;
}

export interface WaveFormProps {
  open: boolean;
  values: WaveValues;
  /** `fields` are the errors that a change makes outdated. */
  onChange: (patch: (values: WaveValues) => Partial<WaveValues>, ...fields: string[]) => void;
  errors: WaveErrors;
  /** Why the whole form was refused. */
  problem: ReactNode;
  busy: boolean;
  dirty: boolean;
  onSubmit: () => void;
  onClose: () => void;
  templates: Asked<readonly { id: string; name: string; key: string }[]>;
  /** The published versions of the chosen template, newest first; null without one. */
  versions: Asked<readonly number[]> | null;
  /** The version the select shows; null when there is none. */
  version: number | null;
  /** The permission's name when the role may not list customers, else null. */
  noCustomers: string | null;
  plans: Asked<readonly { key: string; name: string }[]> | null;
  countRegion: (region: string) => Promise<number>;
  searchCustomers: (search: string) => Promise<Found>;
}

const SELECT =
  'h-9 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive';

const focusSize = (i: number) => document.getElementById(`waves-size-${i}`)?.focus();

export function WaveForm(props: WaveFormProps) {
  const { t } = useTranslation('admin');
  const { values, onChange, errors, templates, versions, noCustomers } = props;
  const say = (id: string): string | undefined => {
    const keys = errors[id];
    return keys ? t(keys, { max: NOTE_MAX }) : undefined;
  };
  const number = (
    id: 'observe' | 'maxFailures' | 'errorThreshold',
    label: string,
    help: string,
  ) => (
    <Field id={`waves-${id}`} label={label} required help={help} error={say(id)}>
      {(control) => (
        <Input
          {...control}
          inputMode="numeric"
          value={values[id]}
          onChange={(e) => onChange(() => ({ [id]: e.target.value }), id)}
        />
      )}
    </Field>
  );
  // A button that goes away with its row, or "Add a size" at the tenth, would lose the focus.
  const added = useRef(false);
  const count = values.sizes.length;
  useEffect(() => {
    if (!added.current) return;
    added.current = false;
    focusSize(count - 1);
  }, [count]);
  return (
    <FormDrawer
      open={props.open}
      title={t('waves.new')}
      onSubmit={props.onSubmit}
      onClose={props.onClose}
      dirty={props.dirty}
      busy={props.busy}
      problem={props.problem}
    >
      <p className="m-0 text-sm font-semibold">{t('waves.form.nothingChanges')}</p>
      <Loading asked={templates} loading={t('waves.form.templatesLoading')}>
        {(list) =>
          list.length === 0 ? <p className="m-0 text-sm">{t('waves.form.noTemplates')}</p> : null
        }
      </Loading>
      <Field id="waves-template" label={t('waves.form.template')} required error={say('template')}>
        {(control) => (
          <select
            {...control}
            className={SELECT}
            value={values.templateId}
            onChange={(e) =>
              onChange(() => ({ templateId: e.target.value, version: null }), 'template', 'version')
            }
          >
            <option value="">{t('waves.form.pickTemplate')}</option>
            {templates.data?.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.key})
              </option>
            ))}
          </select>
        )}
      </Field>
      {versions ? (
        <Loading asked={versions} loading={t('waves.form.versionsLoading')}>
          {() => null}
        </Loading>
      ) : null}
      <Field
        id="waves-version"
        label={t('waves.form.version')}
        required
        error={
          say('version') ??
          // A version of the address that is not published: said before anything is sent.
          (versions?.data && values.version !== null && props.version === null
            ? t('waves.issue.unknown_template_version')
            : undefined)
        }
      >
        {(control) => (
          <select
            {...control}
            className={SELECT}
            value={props.version ?? ''}
            onChange={(e) =>
              onChange(
                () => ({ version: e.target.value === '' ? null : Number(e.target.value) }),
                'version',
              )
            }
          >
            {props.version === null ? (
              <option value="">{t('waves.form.pickVersion')}</option>
            ) : null}
            {versions?.data?.map((v) => (
              <option key={v} value={v}>
                {t('waves.versionN', { version: v })}
              </option>
            ))}
          </select>
        )}
      </Field>

      {noCustomers === null ? (
        <ForWhom {...props} say={say} />
      ) : (
        <p data-slot="everybody-only" className="m-0 text-sm">
          {t('waves.form.everybodyOnly', { permission: noCustomers })}
        </p>
      )}

      <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
        <legend className="mb-1.5 p-0 text-sm font-semibold">{t('waves.form.sizes')}</legend>
        <p className="m-0 text-[13px] text-muted-foreground">{t('waves.form.sizesHelp')}</p>
        {values.sizes.map((size, i) => (
          // The sizes have no identity of their own: their place is what they are.
          <div key={i} className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <Field
                id={`waves-size-${i}`}
                label={t('waves.form.sizeN', { number: i + 1 })}
                required
                error={say(`size-${i}`)}
              >
                {(control) => (
                  <Input
                    {...control}
                    inputMode="numeric"
                    value={size}
                    onChange={(e) =>
                      onChange(
                        (now) => ({
                          sizes: now.sizes.map((s, j) => (j === i ? e.target.value : s)),
                        }),
                        `size-${i}`,
                      )
                    }
                  />
                )}
              </Field>
            </div>
            {values.sizes.length > 1 ? (
              <Button
                type="button"
                variant="outline"
                className="mt-5"
                aria-label={t('waves.form.removeSizeN', { number: i + 1 })}
                onClick={() => {
                  focusSize(Math.min(i, count - 2));
                  onChange(
                    (now) => ({ sizes: now.sizes.filter((_, j) => j !== i) }),
                    'sizes',
                    ...values.sizes.map((_, j) => `size-${j}`),
                  );
                }}
              >
                {t('waves.form.remove')}
              </Button>
            ) : null}
          </div>
        ))}
        {say('sizes') ? (
          <p role="alert" className="m-0 text-[13px] text-destructive">
            {say('sizes')}
          </p>
        ) : null}
        {values.sizes.length < WAVE_SIZES_MAX ? (
          <Button
            type="button"
            variant="outline"
            className="self-start"
            onClick={() => {
              added.current = true;
              onChange((now) => ({ sizes: [...now.sizes, ''] }), 'sizes');
            }}
          >
            {t('waves.form.addSize')}
          </Button>
        ) : null}
      </fieldset>
      {number('observe', t('waves.form.observe'), t('waves.form.observeHelp'))}
      {number('maxFailures', t('waves.form.maxFailures'), t('waves.form.maxFailuresHelp'))}
      {number('errorThreshold', t('waves.form.errorThreshold'), t('waves.form.errorThresholdHelp'))}
      <Field
        id="waves-note"
        label={t('waves.form.note')}
        help={t('waves.form.noteHelp', { max: NOTE_MAX })}
        error={values.note.length > NOTE_MAX ? t('pageParts.issue.too_long') : say('note')}
      >
        {(control) => (
          <Textarea
            {...control}
            rows={3}
            value={values.note}
            onChange={(e) => onChange(() => ({ note: e.target.value }), 'note')}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

/** The states of a read inside the form; `children` with the data. */
function Loading<T>({
  asked,
  loading,
  children,
}: {
  asked: Asked<T>;
  loading: string;
  children: (data: T) => ReactNode;
}) {
  const { t } = useTranslation('admin');
  if (asked.data !== undefined) return <>{children(asked.data)}</>;
  if (asked.failed) {
    return (
      <div role="alert" className="flex flex-wrap items-center gap-3">
        <p className="m-0 text-sm text-destructive">{t('waves.form.readFailed')}</p>
        <Button type="button" variant="outline" onClick={asked.retry}>
          {t('pageParts.retry')}
        </Button>
      </div>
    );
  }
  return (
    <span role="status" className="text-sm text-muted-foreground">
      {loading}
    </span>
  );
}

const WHO: readonly Who[] = ['everybody', 'plans', 'regions', 'chosen'];

function ForWhom(props: WaveFormProps & { say: (id: string) => string | undefined }) {
  const { t } = useTranslation('admin');
  const { values, onChange, plans, say } = props;
  const plansError = say('plans');
  return (
    <>
      <fieldset className="m-0 flex min-w-0 flex-col border-0 p-0">
        <legend className="mb-1.5 p-0 text-sm font-semibold">{t('waves.form.who')}</legend>
        {WHO.map((who) => (
          <ChoiceRow
            key={who}
            control={
              <input
                type="radio"
                name="waves-who"
                value={who}
                checked={values.who === who}
                onChange={() => onChange(() => ({ who }), 'plans', 'regions', 'chosen')}
              />
            }
          >
            {t(`waves.form.whoIs.${who}`)}
          </ChoiceRow>
        ))}
      </fieldset>
      {values.who === 'plans' && plans ? (
        <fieldset
          className="m-0 flex min-w-0 flex-col border-0 p-0"
          aria-describedby={plansError ? 'waves-plans-error' : undefined}
        >
          <legend className="mb-1.5 p-0 text-sm font-semibold">{t('waves.form.plans')}</legend>
          <Loading asked={plans} loading={t('waves.form.plansLoading')}>
            {(list) =>
              list.length === 0 ? (
                <p className="m-0 text-sm">{t('waves.form.noPlans')}</p>
              ) : (
                list.map((plan, i) => (
                  <ChoiceRow
                    key={plan.key}
                    control={
                      <Checkbox
                        aria-invalid={plansError && i === 0 ? true : undefined}
                        checked={values.plans.includes(plan.key)}
                        onCheckedChange={(on) =>
                          onChange(
                            (now) => ({
                              plans:
                                on === true
                                  ? [...now.plans, plan.key]
                                  : now.plans.filter((key) => key !== plan.key),
                            }),
                            'plans',
                          )
                        }
                      />
                    }
                  >
                    {plan.name}
                  </ChoiceRow>
                ))
              )
            }
          </Loading>
          {plansError ? (
            <p id="waves-plans-error" role="alert" className="m-0 text-[13px] text-destructive">
              {plansError}
            </p>
          ) : null}
        </fieldset>
      ) : null}
      {values.who === 'regions' ? <Regions {...props} /> : null}
      {values.who === 'chosen' ? (
        <Customers
          id="chosen"
          label={t('waves.form.chosenSearch')}
          listLabel={t('waves.form.chosen')}
          none={t('waves.form.noneChosen')}
          required
          picked={values.chosen}
          error={say('chosen')}
          search={props.searchCustomers}
          onPick={(customer) =>
            onChange((now) => ({ chosen: [...now.chosen, customer] }), 'chosen')
          }
          onDrop={(id) =>
            onChange((now) => ({ chosen: now.chosen.filter((c) => c.id !== id) }), 'chosen')
          }
        />
      ) : (
        <Customers
          id="excluded"
          label={t('waves.form.excludedSearch')}
          listLabel={t('waves.form.excluded')}
          none={t('waves.form.noneExcluded')}
          picked={values.excluded}
          error={say('excluded')}
          search={props.searchCustomers}
          onPick={(customer) =>
            onChange((now) => ({ excluded: [...now.excluded, customer] }), 'excluded')
          }
          onDrop={(id) =>
            onChange((now) => ({ excluded: now.excluded.filter((c) => c.id !== id) }), 'excluded')
          }
        />
      )}
    </>
  );
}

/** False once the part is gone: an answer that comes late then changes nothing. */
export function useAlive() {
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return alive;
}

/** Enter in a field of the part does the part's own thing, not send the whole form. */
const onEnter = (act: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  act();
};

/** Typed regions, each counted before it is taken: one without customers is refused. */
function Regions({
  values,
  onChange,
  countRegion,
  say,
}: WaveFormProps & { say: (id: string) => string | undefined }) {
  const { t } = useTranslation('admin');
  const [asked, setAsked] = useState<{
    name: string;
    state: 'counting' | 'none' | 'failed';
  } | null>(null);
  const alive = useAlive();
  const counting = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const add = async () => {
    const name = values.regionText.trim();
    if (name === '' || counting.current) return;
    if (values.regions.some((r) => r.name === name)) {
      onChange(() => ({ regionText: '' }), 'regions');
      return;
    }
    counting.current = true;
    setAsked({ name, state: 'counting' });
    try {
      const count = await countRegion(name);
      if (!alive.current) return;
      if (count === 0) setAsked({ name, state: 'none' });
      else {
        setAsked(null);
        onChange(
          (now) => ({
            regions: [...now.regions, { name, count }],
            // What was typed since stays.
            regionText: now.regionText.trim() === name ? '' : now.regionText,
          }),
          'regions',
        );
      }
    } catch {
      if (alive.current) setAsked({ name, state: 'failed' });
    } finally {
      counting.current = false;
    }
  };
  const refused =
    asked?.state === 'none'
      ? t('waves.form.regionNone', { region: asked.name })
      : asked?.state === 'failed'
        ? t('waves.form.regionFailed', { region: asked.name })
        : say('regions');
  return (
    <div className="flex min-w-0 flex-col gap-2" data-part="regions">
      <Field
        id="waves-region"
        label={t('waves.form.region')}
        required
        help={t('waves.form.regionHelp')}
        error={refused}
      >
        {(control) => (
          <Input
            {...control}
            ref={input}
            value={values.regionText}
            onChange={(e) => {
              setAsked((now) => (now?.state === 'counting' ? now : null));
              onChange(() => ({ regionText: e.target.value }), 'regions');
            }}
            onKeyDown={onEnter(() => void add())}
          />
        )}
      </Field>
      <Button type="button" variant="outline" className="self-start" onClick={() => void add()}>
        {t('waves.form.addRegion')}
      </Button>
      <p role="status" className="m-0 text-sm">
        {asked?.state === 'counting' ? t('waves.form.counting', { region: asked.name }) : ''}
      </p>
      <ul aria-label={t('waves.form.regions')} className="m-0 flex list-none flex-col gap-2 p-0">
        {values.regions.map((region) => (
          <li key={region.name} className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 break-words">
              {t('waves.form.regionCount', { region: region.name, count: region.count })}
            </span>
            <Button
              type="button"
              variant="outline"
              aria-label={t('waves.form.removeNamed', { name: region.name })}
              onClick={() => {
                input.current?.focus();
                onChange(
                  (now) => ({ regions: now.regions.filter((r) => r.name !== region.name) }),
                  'regions',
                );
              }}
            >
              {t('waves.form.remove')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Customers found by name or subdomain and taken into a list. */
function Customers({
  id,
  label,
  listLabel,
  none,
  required = false,
  picked,
  error,
  search,
  onPick,
  onDrop,
}: {
  id: 'chosen' | 'excluded';
  label: string;
  listLabel: string;
  none: string;
  required?: boolean;
  picked: readonly Customer[];
  error: string | undefined;
  search: WaveFormProps['searchCustomers'];
  onPick: (customer: Customer) => void;
  onDrop: (id: string) => void;
}) {
  const { t } = useTranslation('admin');
  const [text, setText] = useState('');
  const [found, setFound] = useState<Found | 'searching' | 'failed' | null>(null);
  const alive = useAlive();
  const newest = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const look = async () => {
    const wanted = text.trim();
    if (wanted === '') return;
    newest.current += 1;
    const turn = newest.current;
    setFound('searching');
    let answer: Found | 'failed';
    try {
      answer = await search(wanted);
    } catch {
      answer = 'failed';
    }
    if (alive.current && turn === newest.current) setFound(answer);
  };
  const results = typeof found === 'object' && found !== null ? found : null;
  const offered = results?.customers.filter((c) => !picked.some((p) => p.id === c.id)) ?? [];
  return (
    <div className="flex min-w-0 flex-col gap-2" data-part={id}>
      <Field id={`waves-${id}`} label={label} required={required} error={error}>
        {(control) => (
          <Input
            {...control}
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onEnter(() => void look())}
          />
        )}
      </Field>
      <Button type="button" variant="outline" className="self-start" onClick={() => void look()}>
        {t('waves.form.search')}
      </Button>
      <p role="status" className="m-0 text-sm">
        {found === 'searching'
          ? t('waves.form.searching')
          : results
            ? results.total === 0
              ? t('waves.form.nothingFound')
              : results.total > results.customers.length
                ? t('waves.form.moreFound', {
                    shown: results.customers.length,
                    total: results.total,
                  })
                : t('waves.form.found', { count: results.total })
            : ''}
      </p>
      {found === 'failed' ? (
        <p role="alert" className="m-0 text-sm text-destructive">
          {t('waves.form.searchFailed')}
        </p>
      ) : null}
      {offered.length > 0 ? (
        <ul aria-label={t('waves.form.results')} className="m-0 flex list-none flex-col gap-2 p-0">
          {offered.map((customer) => (
            <li key={customer.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0 break-words">
                {customer.name} ({customer.subdomain})
              </span>
              <Button
                type="button"
                variant="outline"
                aria-label={t('waves.form.addNamed', { name: customer.name })}
                onClick={() => {
                  // The button goes away with its row.
                  input.current?.focus();
                  onPick(customer);
                }}
              >
                {t('waves.form.add')}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="m-0 text-[13px] text-muted-foreground">
        {picked.length === 0 ? none : listLabel}
      </p>
      <ul aria-label={listLabel} className="m-0 flex list-none flex-col gap-2 p-0">
        {picked.map((customer) => (
          <li key={customer.id} className="flex items-center justify-between gap-3 text-sm">
            <span className="min-w-0 break-words">
              {customer.name} ({customer.subdomain})
            </span>
            <Button
              type="button"
              variant="outline"
              aria-label={t('waves.form.removeNamed', { name: customer.name })}
              onClick={() => {
                input.current?.focus();
                onDrop(customer.id);
              }}
            >
              {t('waves.form.remove')}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
