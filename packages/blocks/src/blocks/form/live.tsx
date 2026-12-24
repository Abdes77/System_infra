// What a form does with the formulas of its record type (docs/design/part-07.md 4.7): live values
// of computed fields, formula defaults, show-when fields and rules. The form block calls
// `useFormLogic` and draws `LiveField`, `FieldMessages` and `FormMessages`. The evaluation
// (`formula.ts`) is loaded only when the type has plans; without them the form is as before.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow, FieldValue as StoredValue, Values, ValuesPatch } from '@erp/records/model';
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ComputedValue } from '../../fields/ComputedValue.tsx';
import type { WidgetField } from '../../fields/format.ts';
import {
  type BlockDataError,
  type ComputedEntry,
  type TypePlans,
  useComputed,
  useFormulaPlans,
  usePageScope,
} from '../../hooks.ts';
import type { LiveValue } from './formula.ts';
import { createValues, isEmpty, missingRequired, type SectionView } from './model.ts';

type Code = typeof import('./formula.ts');
type Draft = Readonly<Record<string, StoredValue | null>>;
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
   * for a cleared field that has a formula default.
   */
  valuesToCreate(): ValuesPatch;
  /** Checks the rules the browser can decide; false: messages show, nothing may be sent. */
  check(): boolean;
  /** Takes a refusal of the server (`rule_failed`, `rule_error`, `currency_mix`). */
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

/** The one place that joins the starting values of a new record: the first that applies. */
function startingValue(
  field: string,
  draft: Draft,
  starting: Starting,
  formula: Values,
): StoredValue | null | undefined {
  if (Object.hasOwn(draft, field)) return draft[field];
  return starting.copied?.[field] ?? starting.defaults[field] ?? formula[field];
}

/** `startingValue` of every field that has one; a cleared or emptied one is `null`. */
function joined(
  draft: Draft,
  starting: Starting,
  formula: Values,
): Record<string, StoredValue | null> {
  const ids = new Set(
    [formula, starting.defaults, starting.copied ?? {}, draft].flatMap((v) => Object.keys(v)),
  );
  return Object.fromEntries(
    [...ids].map((id) => {
      const value = startingValue(id, draft, starting, formula);
      return [id, isEmpty(value) ? null : (value as StoredValue)];
    }),
  );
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
}

const NO_IDS: readonly string[] = [];

export function useFormLogic(input: FormLogicInput): FormLogic {
  const { type, sections, editing, submitted, draft, starting, base } = input;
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

  // The saved values of `read` and `job` fields: shown, and read by show-when conditions.
  const asks =
    editing &&
    base !== null &&
    plans !== null &&
    [...fields.map((f) => f.ref), ...Object.values(plans.showWhen).flatMap((p) => p.deps)].some(
      later,
    );
  const computed = useComputed(type.id, asks ? [base.id] : NO_IDS);
  const entries = base === null ? undefined : computed.values[base.id];

  // The clock of one state of the form: a value over `NOW()` moves with the edits, not by itself.
  const clock = useMemo(() => ({ draft, base, now: new Date() }), [draft, base]);
  const at = { now: clock.now, userId };

  const formula: Values =
    code && plans && !editing
      ? code.defaultsFor(plans, type, createValues(joined(draft, starting, {})), at)
      : {};
  const valueFor = (field: string): StoredValue | null | undefined => {
    if (!editing) return startingValue(field, draft, starting, formula);
    return Object.hasOwn(draft, field) ? draft[field] : base?.values[field];
  };

  /** The row the formulas are worked out on; `drawn` are the fields whose defaults are sent. */
  const rowFor = (
    drawn: ReadonlySet<string>,
  ): { row: RecordRow; open?: ReadonlySet<string> } | null => {
    if (!code || !plans) return null;
    if (!editing) return code.createRow(plans, type, joined(draft, starting, {}), drawn, at);
    if (!base) return null;
    // An empty answer of the server stays as `null`: a condition may read it, unlike a missing one.
    const values: ValuesPatch = { ...base.values };
    for (const [id, value] of Object.entries(draft)) {
      if (value === null) delete values[id];
      else values[id] = value;
    }
    for (const [id, entry] of Object.entries(entries ?? {})) {
      if (entry.error !== undefined) delete values[id];
      else values[id] = entry.value;
    }
    return { row: { ...base, values: values as Values } };
  };

  // ---------- which fields are drawn ----------

  const [before, setBefore] = useState<Shown>(NOTHING_SHOWN);
  const changed = changedKeys(before.draft, draft);
  // A field hides only when another one is edited, so the person never loses the field in use.
  const stays = (id: string) =>
    changed.length === 0
      ? before.kept.has(id)
      : before.visible.has(id) && changed.every((k) => k === id);
  const required = new Set(missingRequired(fields, valueFor));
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
  const live: Record<string, LiveValue> =
    code && plans && made && (!editing || dirty)
      ? code.liveValues(plans, type, made.row, at, made.open)
      : {};
  const rules =
    code && plans && made
      ? code.ruleIssues(plans, type, made.row, at, made.open)
      : { failed: [], undecided: [] };
  const mixed = Object.keys(live).filter((id) => live[id]?.error === 'currency_mix');

  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const unchanged = refusal !== null && changedKeys(refusal.draft, draft).length === 0;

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
      return { value: stored, entry: entries?.[field], loading: computed.loading, pending: false };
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
      const out: ValuesPatch = createValues(joined(draft, starting, {}));
      for (const id of computedIds) delete out[id];
      for (const id of Object.keys(formula)) {
        if (visible.has(id) && !Object.hasOwn(draft, id)) {
          out[id] = startingValue(id, draft, starting, formula) as StoredValue;
        }
      }
      for (const [id, value] of Object.entries(draft)) {
        if (isEmpty(value) && plans?.defaults[id] && !computedIds.has(id)) out[id] = null;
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
      const next: Refusal = { draft, rules: [], mix: [] };
      for (const issue of error.issues ?? []) {
        if (issue.code === 'currency_mix') next.mix.push(issue.path);
        else if (issue.code === 'rule_failed' || issue.code === 'rule_error') {
          next.rules.push({ id: issue.ruleId ?? '', code: issue.code, path: issue.path });
        }
      }
      if (next.rules.length === 0 && next.mix.length === 0) return false;
      setRefusal(next);
      setFocusRequest((n) => n + 1);
      return true;
    },
    reset() {
      setRefusal(null);
      setBefore(NOTHING_SHOWN);
      setFocusRequest(0);
    },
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
