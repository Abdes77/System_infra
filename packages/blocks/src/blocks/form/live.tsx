// What a form does with the formulas of its record type (docs/design/part-07.md 4.7): live values
// of computed fields, formula defaults, show-when fields and rules. The form block calls
// `useFormLogic` and draws `LiveField`, `FieldMessages` and `FormMessages`. The evaluation
// (`formula.ts`) is loaded only when the type has plans; without them the form is as before.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow, FieldValue as StoredValue, Values, ValuesPatch } from '@erp/records/model';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ComputedValue } from '../../fields/ComputedValue.tsx';
import { useReadWhenReady, useRowComputed } from '../../fields/computed.ts';
import type { WidgetField } from '../../fields/format.ts';
import {
  type BlockDataError,
  type ComputedEntry,
  type TypePlans,
  useFormulaPlans,
  usePageScope,
} from '../../hooks.ts';
import { startingValues } from './copy.ts';
import type { LiveValue } from './formula.ts';
import { createValues, type Draft, isEmpty, missingRequired, type SectionView } from './model.ts';

type Code = typeof import('./formula.ts');
interface Starting {
  defaults: Values;
  copied?: Values;
}

export interface FormLogicInput {
  type: ResolvedRecordType;
  sections: readonly SectionView[];
  editing: boolean;
  submitted: boolean;
  draft: Draft;
  /** What the page gives a new record. */
  starting: Starting;
  /** The record the edits stand on; null when creating. */
  base: RecordRow | null;
  /** The saved record as it is now, edits or not, and how to read it again. */
  saved?: { row: RecordRow | null; refetch(): void };
  /** A typed amount is in a currency nobody chose yet: what reads it is not worked out. */
  guessing?: boolean;
  /** Fields with a question to the person that stops the save: drawn whatever their condition. */
  asked?: ReadonlyMap<string, unknown>;
}

/** A section that is shown; `key` is its place among all sections, stable when others go. */
export type LiveSection = SectionView & { key: number };

export interface FormLogic {
  /** The plans exist and their code is still loading: the form body is not drawn. */
  loading: boolean;
  /** The sections without hidden fields; a section left empty is not in it. */
  sections: readonly LiveSection[];
  /** New record: typed, copied, `defaults`, formula default. Existing one: draft, `base`. */
  valueFor(field: string): StoredValue | null | undefined;
  /**
   * For `createRecord`: the starting values with the formula defaults of the fields shown, `null`
   * for a cleared field that has a default formula, so that the store does not fill it again.
   */
  valuesToCreate(): ValuesPatch;
  /**
   * The formula defaults of the money fields as they stand beneath what is typed in them: their
   * currency is known. One over an amount whose currency is not known yet is left out.
   */
  beneath: Values;
  /** Checks the rules the browser can decide; false: messages show, nothing may be sent. */
  check(): boolean;
  /** Takes a refusal of the server (`rule_failed`, `rule_error`, `currency_mix`, `required`). */
  refused(error: Partial<BlockDataError>): boolean;
  /** Forget refusals: after a save, a cancel, a reload. */
  reset(): void;
  /** For `LiveField`, `FieldMessages` and `FormMessages` only. */
  parts: LogicParts;
}

interface Message {
  id: string;
  slot: 'field-rule' | 'field-computed-error';
  text: string;
  alert: boolean;
}

interface ComputedState {
  value: StoredValue | null | undefined;
  entry?: ComputedEntry | undefined;
  loading?: boolean;
  error?: string | undefined;
  /** Nothing to show before the save. */
  pending: boolean;
}

interface LogicParts {
  computed(field: string): ComputedState | null;
  messages: ReadonlyMap<string, readonly Message[]>;
  top: readonly Message[];
  topRef: { current: HTMLUListElement | null };
  /** Field id to the id of its control, filled by `LiveField`. */
  controls: Map<string, string>;
  announce: string;
}

/**
 * Whether a plan over `deps` reads one of `wanted`, directly or through a formula of `plans` of
 * another field.
 */
function reads(
  plans: Pick<TypePlans, 'computed' | 'defaults'>,
  deps: readonly string[],
  wanted: ReadonlySet<string>,
  seen = new Set<string>(),
): boolean {
  return deps.some((id) => {
    if (wanted.has(id)) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    const next = [...(plans.computed[id]?.plan.deps ?? []), ...(plans.defaults[id]?.deps ?? [])];
    return reads(plans, next, wanted, seen);
  });
}

/** `held` with the `job` values of `newest`: they are the store's own, never part of an edit. */
function withJobValues(held: RecordRow, newest: RecordRow, plans: TypePlans): RecordRow {
  const values: Values = { ...held.values };
  for (const [id, { mode }] of Object.entries(plans.computed)) {
    if (mode !== 'job') continue;
    const value = newest.values[id];
    if (value === undefined) delete values[id];
    else values[id] = value;
  }
  return { ...held, values };
}

let loaded: Code | undefined;

/** `formula.ts`, asked for only when `wanted`; `'failed'` when it could not be loaded. */
function useCode(wanted: boolean): Code | 'failed' | undefined {
  const [code, setCode] = useState<Code | 'failed' | undefined>(loaded);
  useEffect(() => {
    if (!wanted || code !== undefined) return;
    let live = true;
    import('./formula.ts').then(
      (module) => {
        loaded = module;
        if (live) setCode(() => module);
      },
      () => {
        if (live) setCode('failed');
      },
    );
    return () => {
      live = false;
    };
  }, [wanted, code]);
  return code;
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size === b.size && [...a].every((x) => b.has(x));

/** The keys whose value differs between two drafts. */
function changedKeys(a: Draft, b: Draft): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => Object.hasOwn(a, k) !== Object.hasOwn(b, k) || a[k] !== b[k]);
}

interface Shown {
  draft: Draft;
  /** Fields kept drawn although their condition is not true: only they themselves were edited. */
  kept: ReadonlySet<string>;
  visible: ReadonlySet<string>;
}
const NOTHING_SHOWN: Shown = { draft: {}, kept: new Set(), visible: new Set() };

interface Refusal {
  draft: Draft;
  rules: { id: string; code: 'rule_failed' | 'rule_error'; path: string }[];
  mix: string[];
  /** Fields of the form the store found without a value. */
  required: string[];
}

const NO_IDS: readonly string[] = [];
const nothing = () => {};

export function useFormLogic(input: FormLogicInput): FormLogic {
  const { type, sections, editing, submitted, draft, starting, saved } = input;
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { scope } = usePageScope();
  const userId = scope.user.id;
  const uid = useId();

  const plans: TypePlans | null = useFormulaPlans(type.id);
  const loadedCode = useCode(plans !== null);
  const code = plans !== null && loadedCode !== 'failed' ? loadedCode : undefined;
  const loading = plans !== null && loadedCode === undefined;

  const fields = useMemo(() => sections.flatMap((s) => s.fields), [sections]);
  const computedIds = useMemo(
    () =>
      new Set(
        type.fields
          .filter((f) => f.computed !== undefined || plans?.computed[f.id] !== undefined)
          .map((f) => f.id),
      ),
    [type, plans],
  );
  const later = (id: string) => {
    const mode = plans?.computed[id]?.mode;
    return mode === 'read' || mode === 'job';
  };

  const newest = saved?.row ?? null;
  const base = useMemo(() => {
    const held = input.base;
    if (!held || !plans || !newest || newest === held || newest.id !== held.id) return held;
    return withJobValues(held, newest, plans);
  }, [input.base, newest, plans]);

  // The saved values of `read` and `job` fields: shown, and read by show-when conditions.
  const conditions = Object.values(plans?.showWhen ?? {}).flatMap((p) => p.deps);
  const laterIds = [...new Set([...fields.map((f) => f.ref), ...conditions])].filter(later);
  const rowIds = editing && base !== null ? [base.id] : NO_IDS;
  const computed = useRowComputed(type.id, rowIds, laterIds, plans);
  useReadWhenReady(computed, rowIds, laterIds, saved?.refetch ?? nothing);
  const entryOf = (field: string) => (base === null ? undefined : computed.entry(base.id, field));

  // The clock of one state of the form: a value over `NOW()` moves with the edits, not by itself.
  const clock = useMemo(() => ({ draft, base, now: new Date() }), [draft, base]);
  const at = { now: clock.now, userId };

  const hasDefault = (id: string) =>
    plans?.defaults[id] !== undefined ||
    type.fields.find((f) => f.id === id)?.defaultValue !== undefined;
  const copied = starting.copied ?? {};
  /** What a new record is made of before the formula defaults; an emptied field is `null`. */
  const sent: Record<string, StoredValue | null> = {};
  if (!editing) {
    for (const [id, value] of Object.entries(startingValues(draft, copied, starting.defaults))) {
      sent[id] = isEmpty(value) ? null : value;
    }
  }
  // Amounts in a currency nobody chose yet: nothing over them is shown, checked or built on.
  const money = fields.filter(({ field }) => field.type === 'money').map((f) => f.ref);
  const unsure = new Set(input.guessing ? money.filter((id) => !isEmpty(draft[id])) : []);
  const isSure = (deps: readonly string[] = []) =>
    unsure.size === 0 || plans === null || !reads(plans, deps, unsure);
  const defaultsOn = (values: Draft): Values =>
    code && plans && !editing ? code.defaultsFor(plans, type, createValues(values), at) : {};
  const formula: Values = Object.fromEntries(
    Object.entries(defaultsOn(sent)).filter(([id]) => isSure(plans?.defaults[id]?.deps)),
  );
  const entered = startingValues(draft, copied, starting.defaults, formula);
  const valueFor = (field: string): StoredValue | null | undefined => {
    if (!editing) return entered[field];
    return Object.hasOwn(draft, field) ? draft[field] : base?.values[field];
  };

  /** The row the formulas are worked out on; `drawn` are the fields whose defaults are sent. */
  const rowFor = (
    drawn: ReadonlySet<string>,
  ): { row: RecordRow; open?: ReadonlySet<string> } | null => {
    if (!code || !plans) return null;
    if (!editing) return code.createRow(plans, type, sent, drawn, at);
    if (!base) return null;
    // An empty answer of the server stays as `null`: a condition may read it, unlike a missing one.
    const values: ValuesPatch = { ...base.values };
    for (const [id, value] of Object.entries(draft)) {
      if (value === null) delete values[id];
      else values[id] = value;
    }
    for (const id of laterIds) {
      const entry = entryOf(id);
      if (!entry) continue;
      if (entry.error !== undefined) delete values[id];
      else values[id] = entry.value;
    }
    return { row: { ...base, values: values as Values } };
  };

  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const unchanged = refusal !== null && changedKeys(refusal.draft, draft).length === 0;
  /** Fields the store asks an answer for, until the person gives it. */
  const unanswered = (refusal?.required ?? []).filter(
    (id) => unchanged || !Object.hasOwn(draft, id),
  );

  // ---------- which fields are drawn ----------

  const [before, setBefore] = useState<Shown>(NOTHING_SHOWN);
  const changed = changedKeys(before.draft, draft);
  // A field hides only when another one is edited, so the person never loses the field in use.
  const stays = (id: string) =>
    changed.length === 0
      ? before.kept.has(id)
      : before.visible.has(id) && changed.every((k) => k === id);
  const required = new Set([
    ...missingRequired(fields, valueFor, !editing),
    ...(input.asked?.keys() ?? []),
    ...unanswered,
  ]);
  const all = new Set(fields.map((f) => f.ref));
  let visible: ReadonlySet<string> = all;
  let kept: ReadonlySet<string> = new Set();
  // Hiding a field leaves its default unsent, which can change a condition: a few rounds settle it.
  for (let round = 0; code && plans && round < 3; round += 1) {
    const made = rowFor(visible);
    if (!made) break;
    const hidden = code.hiddenFields(plans, type, made.row, at);
    kept = new Set([...hidden].filter((id) => !required.has(id) && stays(id)));
    const next = new Set(
      [...all].filter((id) => !hidden.has(id) || required.has(id) || kept.has(id)),
    );
    const settled = sameSet(next, visible);
    visible = next;
    if (settled) break;
  }
  if (
    code &&
    (changed.length > 0 || !sameSet(kept, before.kept) || !sameSet(visible, before.visible))
  ) {
    setBefore({ draft, kept, visible });
  }
  const shownSections: LiveSection[] = sections.flatMap((section, key) => {
    const own = section.fields.filter((f) => visible.has(f.ref));
    return own.length > 0 ? [{ ...section, fields: own, key }] : [];
  });

  // ---------- live values and rules ----------

  const made = rowFor(visible);
  const dirty = Object.keys(draft).length > 0;
  const live: Record<string, LiveValue> = {};
  const rules: { failed: ReturnType<Code['ruleIssues']>['failed']; undecided: string[] } = {
    failed: [],
    undecided: [],
  };
  if (code && plans && made) {
    if (!editing || dirty) {
      const values = code.liveValues(plans, type, made.row, at, made.open);
      for (const [id, value] of Object.entries(values)) {
        if (isSure(plans.computed[id]?.plan.deps)) live[id] = value;
      }
    }
    const { failed, undecided } = code.ruleIssues(plans, type, made.row, at, made.open);
    // An empty field may have a default the browser is not told of, because it reads something
    // hidden from the person (`bodyOf` in `@erp/config`): nothing here tells it from one without a
    // default. So a rule that fails over an empty field of a record the store has yet to make is
    // the store's to decide. Known to stay empty: a known default gave nothing or was emptied.
    const { row } = made;
    const maybeFilled = new Set(
      editing && row.version > 0
        ? []
        : type.fields
            .map((f) => f.id)
            .filter((id) => isEmpty(row.values[id]) && !computedIds.has(id) && !hasDefault(id)),
    );
    const formulas = { computed: plans.computed, defaults: {} };
    const depsOf = new Map(plans.rules.map((r) => [r.id, r.plan?.deps ?? []]));
    const waits = plans.rules.filter((r) => !isSure(r.plan?.deps)).map((r) => r.id);
    for (const { id } of failed) {
      if (reads(formulas, depsOf.get(id) ?? [], maybeFilled)) waits.push(id);
    }
    rules.failed = failed.filter((f) => !waits.includes(f.id));
    rules.undecided = [...undecided, ...waits];
  }
  const beneath: Values = {};
  for (const id of money) {
    const plan = plans?.defaults[id];
    if (editing || !plan || !isSure(plan.deps)) continue;
    const value = defaultsOn({ ...sent, [id]: null })[id];
    if (value !== undefined) beneath[id] = value;
  }
  const mixed = Object.keys(live).filter((id) => live[id]?.error === 'currency_mix');

  const messages = new Map<string, Message[]>();
  const top: Message[] = [];
  const add = (field: string | undefined, message: Omit<Message, 'id'>) => {
    const drawn = field !== undefined && visible.has(field);
    const list = drawn ? (messages.get(field) ?? []) : top;
    const id = `${uid}-${drawn ? field : 'top'}-${list.length}`;
    list.push({ ...message, id });
    if (drawn) messages.set(field, list);
  };
  const mixText = t('formula:error.currency_mix');
  const serverMix = unchanged ? refusal.mix.filter((id) => !mixed.includes(id)) : [];
  for (const [id, value] of Object.entries(live)) {
    if (value.error === undefined) continue;
    const blocks = value.error === 'currency_mix';
    // A field that is not drawn says nothing, unless it keeps the record from being saved.
    if (!visible.has(id) && !(blocks && submitted)) continue;
    add(id, {
      slot: 'field-computed-error',
      text: t(`formula:error.${value.error}`),
      alert: blocks && submitted,
    });
  }
  for (const id of serverMix) {
    add(id, { slot: 'field-computed-error', text: mixText, alert: true });
  }
  for (const id of unanswered) {
    add(id, { slot: 'field-rule', text: t('form.required'), alert: true });
  }
  const failing = new Map<string, { code: 'rule_failed' | 'rule_error'; path: string }>();
  if (submitted) for (const f of rules.failed) failing.set(f.id, { code: f.code, path: '' });
  for (const rule of refusal?.rules ?? []) {
    // After an edit the browser's own verdict stands for every rule it can decide.
    if (unchanged || !code || rules.undecided.includes(rule.id)) failing.set(rule.id, rule);
  }
  for (const [ruleId, failure] of failing) {
    const rule = plans?.rules.find((r) => r.id === ruleId);
    let message = t('form.ruleFailed');
    if (rule) {
      const own = pickText(rule.message, lang);
      message = failure.code === 'rule_error' ? t('form.ruleError', { message: own }) : own;
    }
    add((rule?.fieldId ?? failure.path) || undefined, {
      slot: 'field-rule',
      text: message,
      alert: true,
    });
  }

  // ---------- focus and announcements ----------

  const controls = useRef(new Map<string, string>()).current;
  const topRef = useRef<HTMLUListElement | null>(null);
  const [focusRequest, setFocusRequest] = useState(0);
  const target = useRef<{ order: string[]; messages: Map<string, Message[]> }>({
    order: [],
    messages,
  });
  target.current = { order: shownSections.flatMap((s) => s.fields.map((f) => f.ref)), messages };
  useEffect(() => {
    if (focusRequest === 0) return;
    const { order, messages: now } = target.current;
    // Only what stops the save asks for the focus; a value that cannot be calculated does not.
    const stops = (id: string) => now.get(id)?.find((m) => m.alert);
    const field = order.find(stops);
    if (field === undefined) {
      topRef.current?.focus();
      return;
    }
    const controlId = controls.get(field);
    const element = controlId === undefined ? null : document.getElementById(controlId);
    const focusable = 'input,select,textarea,button,output';
    const control = element?.matches(focusable)
      ? element
      : element?.querySelector<HTMLElement>(focusable);
    // A field without a control (read-only) takes the focus at its message.
    (control ?? document.getElementById(stops(field)?.id ?? ''))?.focus();
  }, [focusRequest, controls]);

  const [announce, setAnnounce] = useState('');
  const seen = useRef<ReadonlySet<string> | null>(null);
  const visibleKey = [...visible].sort().join();
  useEffect(() => {
    if (!code) return;
    const now = new Set(visibleKey.split(','));
    const past = seen.current;
    seen.current = now;
    if (!past) return;
    const names = (ids: ReadonlySet<string>, without: ReadonlySet<string>) =>
      fields
        .filter((f) => ids.has(f.ref) && !without.has(f.ref))
        .map((f) => pickText(f.name ?? {}, lang) || f.ref)
        .join(', ');
    const appeared = names(now, past);
    const gone = names(past, now);
    if (!appeared && !gone) return;
    setAnnounce(
      [
        appeared ? t('form.fieldsShown', { names: appeared }) : '',
        gone ? t('form.fieldsHidden', { names: gone }) : '',
      ]
        .filter(Boolean)
        .join(' '),
    );
  }, [code, visibleKey, fields, lang, t]);

  // ---------- what the form calls ----------

  const computedState = (field: string): ComputedState | null => {
    if (!computedIds.has(field)) return null;
    const stored = base?.values[field];
    if (!editing || !base) {
      const value = later(field) ? undefined : live[field];
      return { value: value?.value, error: value?.error, pending: value === undefined };
    }
    if (later(field)) {
      return {
        value: stored,
        entry: entryOf(field),
        loading: computed.loading,
        pending: false,
      };
    }
    // Nothing edited: the saved value is what the record holds.
    if (!dirty || !plans) return { value: stored, pending: false };
    const value = live[field];
    return { value: value?.value, error: value?.error, pending: value === undefined };
  };

  return {
    loading,
    sections: shownSections,
    valueFor,
    valuesToCreate() {
      const out: ValuesPatch = createValues(sent);
      for (const id of computedIds) delete out[id];
      for (const [id, value] of Object.entries(formula)) {
        if (visible.has(id) && !Object.hasOwn(sent, id)) out[id] = value;
      }
      for (const id of Object.keys(draft)) {
        if (sent[id] === null && hasDefault(id) && !computedIds.has(id)) out[id] = null;
      }
      return out;
    },
    check() {
      // A refused mix of currencies stands until an edit: sending it again would be refused again.
      if (unchanged && refusal.mix.length > 0) {
        setFocusRequest((n) => n + 1);
        return false;
      }
      setRefusal(null);
      if (rules.failed.length === 0 && mixed.length === 0) return true;
      setFocusRequest((n) => n + 1);
      return false;
    },
    refused(error) {
      const next: Refusal = { draft, rules: [], mix: [], required: [] };
      for (const issue of error.issues ?? []) {
        if (issue.code === 'currency_mix') next.mix.push(issue.path);
        else if (issue.code === 'rule_failed' || issue.code === 'rule_error') {
          next.rules.push({ id: issue.ruleId ?? '', code: issue.code, path: issue.path });
        } else if (issue.code === 'required' && all.has(issue.path)) {
          next.required.push(issue.path);
        }
      }
      if (next.rules.length + next.mix.length + next.required.length === 0) return false;
      setRefusal(next);
      setFocusRequest((n) => n + 1);
      return true;
    },
    reset() {
      setRefusal(null);
      setBefore(NOTHING_SHOWN);
      setFocusRequest(0);
    },
    beneath,
    parts: { computed: computedState, messages, top, topRef, controls, announce },
  };
}

/** The computed value in place of the control, or the control given as `children`. */
export function LiveField({
  logic,
  field,
  id,
  children,
}: {
  logic: FormLogic;
  field: WidgetField;
  id: string;
  children(describedBy?: string): ReactNode;
}): ReactNode {
  const { t } = useTranslation('records');
  const { computed, controls, messages } = logic.parts;
  controls.set(field.id, id);
  const describedBy = messages
    .get(field.id)
    ?.map((m) => m.id)
    .join(' ');
  const state = computed(field.id);
  if (!state) return children(describedBy);
  const { pending, ...value } = state;
  return (
    // An `output` so that the field's label names it; its changes are not announced.
    <output
      id={id}
      tabIndex={-1}
      aria-live="off"
      aria-describedby={describedBy}
      data-computed=""
      className="text-sm"
    >
      {pending ? (
        <span data-slot="computed-pending" className="text-muted-foreground">
          {t('computed.afterSave')}
        </span>
      ) : (
        <ComputedValue field={field} {...value} />
      )}
    </output>
  );
}

/** The messages under one field: a rule that does not hold, a value that cannot be calculated. */
export function FieldMessages({ logic, field }: { logic: FormLogic; field: string }): ReactNode {
  return logic.parts.messages.get(field)?.map((message) => (
    <span
      key={message.id}
      id={message.id}
      tabIndex={-1}
      role={message.alert ? 'alert' : undefined}
      data-slot={message.slot}
      className="text-destructive text-[13px]"
    >
      {message.text}
    </span>
  ));
}

/** The messages without a field on the form, and what tells a screen reader of shown fields. */
export function FormMessages({ logic }: { logic: FormLogic }): ReactNode {
  const { top, topRef, announce } = logic.parts;
  return (
    <>
      <span role="status" data-slot="form-changes" className="sr-only">
        {announce}
      </span>
      {top.length > 0 ? (
        <ul
          ref={topRef}
          role="alert"
          tabIndex={-1}
          data-slot="form-rules"
          className="text-destructive text-[13px]"
        >
          {top.map((message) => (
            <li key={message.id} id={message.id}>
              {message.text}
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
