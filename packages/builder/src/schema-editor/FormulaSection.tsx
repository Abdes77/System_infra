// The formula settings of a field: computed value, default, show when and number pattern. They are
// drawn only for who has the formula tools; the form keeps them from being saved while a formula
// is unchecked or refused.

import { useTranslation } from '@erp/i18n';
import { formatPattern, parsePattern } from '@erp/records/model';
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
  Switch,
} from '@erp/ui';
import { type ReactNode, useId, useMemo, useRef, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { selectClass } from '../forms/parts.tsx';
import {
  type FormulaCheckResult,
  type FormulaEditorProps,
  LazyFormulaEditor,
} from '../formulas/LazyFormulaEditor.tsx';
import { formulaNames } from '../formulas/names.ts';
import { useShownTypes } from '../formulas/shown.ts';
import type { FormulaCheckInput, FormulaTools } from '../formulas/tools.tsx';
import {
  COMPUTED_TYPES,
  DEFAULT_TYPES,
  type FieldDraft,
  same,
  type TypeView,
  typesOf,
} from './model.ts';

/** The members of a draft that hold one formula. */
export type FormulaKind = 'computed' | 'defaultValue' | 'showWhen';
type Checked = Partial<Record<FormulaKind, boolean>>;

export interface SectionProps {
  draft: FieldDraft;
  /** The field as it is stored now; undefined for a new one. */
  initial: FieldDraft | undefined;
  set(patch: Partial<FieldDraft>): void;
  typeId: string;
  tools: FormulaTools | null;
  /** Which formulas have a correct check for their present text. */
  checked: Checked;
  /** Says whether the present text of a formula was checked and found correct. */
  onOk(kind: FormulaKind, ok: boolean): void;
}

/**
 * Whether every formula of the form is checked and correct. A formula the form has no section for
 * (a default of a reference) is sent back as it was, so nothing waits for it.
 */
export function formulasReady(draft: FieldDraft, checked: Checked): boolean {
  const { type, computed, defaultValue, showWhen } = draft;
  if (computed && COMPUTED_TYPES.includes(type) && !checked.computed) return false;
  if (defaultValue && !computed && DEFAULT_TYPES.includes(type) && !checked.defaultValue) {
    return false;
  }
  return !showWhen || checked.showWhen === true;
}

/** The tokens that print the code or the fiscal year of a company. */
const ENTITY_TOKEN = /\{(ENTITY|FYY?)\}/;

/** Whether a pattern prints something of a company and is not counted per a required company field. */
function lacksEntity(draft: FieldDraft, fields: TypeView['fields']): boolean {
  const { pattern, perFieldId } = draft.autoNumber ?? {};
  if (!ENTITY_TOKEN.test(pattern ?? '')) return false;
  const per = fields.find((f) => f.id === perFieldId)?.body;
  return per?.type !== 'legalEntity' || per.required !== true;
}

/**
 * Whether the numbering can be saved: a pattern must be one, and a numbering added here, or
 * one that had a pattern, needs one (a field numbered by prefix and digits keeps them).
 */
export function patternReady(
  draft: FieldDraft,
  initial: FieldDraft | undefined,
  fields: TypeView['fields'],
): boolean {
  const { autoNumber, computed } = draft;
  if (!autoNumber || computed) return true;
  if (autoNumber.pattern !== undefined) {
    return parsePattern(autoNumber.pattern) !== null && !lacksEntity(draft, fields);
  }
  return initial?.autoNumber !== undefined && initial.autoNumber.pattern === undefined;
}

/** A computed field as it is shown to who cannot change its formula. */
export function ComputedReadOnly({ id, formula }: { id: string; formula: string }) {
  const { t } = useTranslation('builder');
  const [before, after] = t('data.formula.computed.readOnly', { formula: '\u0000' }).split(
    '\u0000',
  );
  return (
    <p id={id} data-slot="computed-read-only" className="m-0 text-sm text-muted-foreground">
      {before}
      <code dir="ltr" className="break-all">
        {formula}
      </code>
      {after}
    </p>
  );
}

/**
 * What a switch gives back when it is turned on again: what was typed here, or the newest stored
 * setting. What was only stored is not held: somebody else may have changed it meanwhile.
 */
function useLast<T>(stored: T | undefined) {
  const typed = useRef<T | undefined>(undefined);
  return {
    keep: (value: T | undefined) => {
      typed.current = same(value, stored) ? undefined : value;
    },
    get: () => typed.current ?? stored,
  };
}

/** One section, closed unless its setting is there. A closed one says when it holds back the save. */
function Section({
  name,
  title,
  isSet,
  stored,
  ready,
  children,
}: {
  name: string;
  title: string;
  isSet: boolean;
  /** The setting as it is stored now. */
  stored: unknown;
  ready: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation('builder');
  const id = useId();
  const [open, setOpen] = useState(isSet);
  // A setting somebody else made or changed meanwhile is shown, and so its formula is checked.
  const [was, setWas] = useState(stored);
  if (!same(stored, was)) {
    setWas(stored);
    if (isSet) setOpen(true);
  }
  return (
    <section
      data-slot="formula-section"
      data-section={name}
      aria-labelledby={id}
      className="min-w-0 rounded-md border"
    >
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="ghost"
            className="w-full justify-between text-start whitespace-normal"
          >
            <span>{title}</span>
            <span aria-hidden="true">{open ? '−' : '+'}</span>
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="flex min-w-0 flex-col gap-2 p-3 pt-1">
          {children}
        </CollapsibleContent>
      </Collapsible>
      {open || ready ? null : (
        <p role="status" className="m-0 px-3 pb-3 text-sm text-destructive">
          {t('invalidSettings')}
        </p>
      )}
    </section>
  );
}

function OnSwitch({
  label,
  checked,
  disabled,
  describedBy,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  describedBy?: string | undefined;
  onChange(on: boolean): void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-2">
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        aria-describedby={describedBy}
        onCheckedChange={onChange}
      />
      <Label htmlFor={id} className="leading-snug">
        {label}
      </Label>
    </div>
  );
}

const hint = (text: string, id?: string) => (
  <p id={id} className="m-0 text-xs text-muted-foreground">
    {text}
  </p>
);

/** The editor of one formula, with the names its purpose may use. */
function Editor({
  typeId,
  tools,
  purpose,
  ask,
  ...props
}: {
  typeId: string;
  tools: FormulaTools;
  purpose: 'computed' | 'default' | 'showWhen';
  ask?: Pick<FormulaCheckInput, 'fieldType' | 'stored'>;
} & Pick<FormulaEditorProps, 'label' | 'value' | 'onChange' | 'onResult'>) {
  const { t, i18n } = useTranslation(['builder', 'records']);
  const types = useShownTypes(typeId, purpose === 'computed');
  const names = useMemo(
    () =>
      formulaNames(types ?? [], typeId, {
        cross: purpose === 'computed',
        lang: i18n.language,
        systemLabel: (field) => t(`records:list.system.${field}`),
      }),
    [types, typeId, purpose, i18n.language, t],
  );
  return (
    <LazyFormulaEditor
      {...props}
      names={names}
      functions={tools.functions}
      checkKey={JSON.stringify(ask ?? null)}
      check={(formula) => tools.check({ typeId, formula, purpose, ...ask })}
    />
  );
}

export function ComputedSection({
  draft,
  initial,
  set,
  typeId,
  tools,
  checked,
  onOk,
}: SectionProps) {
  const { t } = useTranslation('builder');
  const [result, setResult] = useState<FormulaCheckResult | null>(null);
  const [asking, setAsking] = useState(false);
  const storedRef = useRef<HTMLButtonElement>(null);
  const storedId = useId();
  const { computed, computedMode: mode } = draft;
  const last = useLast(initial?.computed);
  if (!tools) return null;
  const stored = computed?.stored === true;
  const refused = stored && result?.issues.some((i) => i.code === 'invalid_setting');

  const store = (on: boolean) => {
    if (!computed) return;
    const { stored: _was, ...rest } = computed;
    onOk('computed', false);
    set({ computed: on ? { ...rest, stored: true } : rest });
  };

  return (
    <Section
      name="computed"
      title={t('data.formula.computed.title')}
      isSet={computed !== undefined}
      stored={initial?.computed}
      ready={computed === undefined || checked.computed === true}
    >
      <OnSwitch
        label={t('data.formula.computed.on')}
        checked={computed !== undefined}
        onChange={(on) => {
          onOk('computed', false);
          setResult(null);
          if (!on) last.keep(computed);
          set({
            computed: on ? (last.get() ?? { formula: '' }) : undefined,
            computedMode: undefined,
          });
        }}
      />
      {computed ? (
        <>
          <Editor
            typeId={typeId}
            tools={tools}
            purpose="computed"
            ask={{ fieldType: draft.type, ...(stored ? { stored: true } : {}) }}
            label={t('data.formula.computed.label')}
            value={computed.formula}
            onChange={(formula) => set({ computed: { ...computed, formula } })}
            onResult={(next) => {
              setResult(next);
              onOk('computed', next?.ok === true);
              if (next?.mode) set({ computedMode: next.mode });
            }}
          />
          {mode && result?.ok !== false ? (
            <p data-slot="formula-mode" className="m-0 text-sm">
              {t(`data.formula.mode.${mode}`)}
            </p>
          ) : null}
          {stored || mode === 'read' || mode === 'job' ? (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Switch
                  ref={storedRef}
                  id={storedId}
                  checked={stored}
                  aria-describedby={`${storedId}-hint`}
                  onCheckedChange={(on) => (on ? setAsking(true) : store(false))}
                />
                <Label htmlFor={storedId} className="leading-snug">
                  {t('data.formula.stored.label')}
                </Label>
              </div>
              {hint(t('data.formula.stored.hint'), `${storedId}-hint`)}
            </div>
          ) : null}
          {refused ? (
            <p role="alert" className="m-0 text-sm text-destructive">
              {t('data.formula.stored.refused')} {t('data.formula.stored.ownRecord')}
            </p>
          ) : null}
        </>
      ) : null}
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent
          showCloseButton={false}
          data-slot="formula-store"
          onCloseAutoFocus={(e) => {
            // No trigger element: the focus goes back to the switch that asked.
            e.preventDefault();
            storedRef.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{t('data.formula.stored.confirmTitle')}</DialogTitle>
            <DialogDescription>{t('data.formula.stored.confirm')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              {t('data.formula.stored.cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => {
                setAsking(false);
                store(true);
              }}
            >
              {t('data.formula.stored.accept')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

/** The default value and the show-when condition: a switch and a formula. */
export function ValueSection({
  kind,
  draft,
  initial,
  set,
  typeId,
  tools,
  checked,
  onOk,
}: SectionProps & { kind: 'defaultValue' | 'showWhen' }) {
  const { t } = useTranslation('builder');
  const excluded = useId();
  const value = draft[kind];
  const last = useLast(initial?.[kind]);
  if (!tools) return null;
  const isDefault = kind === 'defaultValue';
  const text = isDefault ? 'default' : 'showWhen';
  // A computed field has no default; the one it had stays in the draft until it is saved.
  const off = isDefault && draft.computed !== undefined;
  return (
    <Section
      name={text}
      title={t(`data.formula.${text}.title`)}
      isSet={value !== undefined && !off}
      stored={initial?.[kind]}
      ready={value === undefined || off || checked[kind] === true}
    >
      <OnSwitch
        label={t(`data.formula.${text}.on`)}
        checked={value !== undefined && !off}
        disabled={off}
        describedBy={off ? excluded : undefined}
        onChange={(on) => {
          onOk(kind, false);
          if (!on) last.keep(value);
          set({ [kind]: on ? (last.get() ?? { formula: '' }) : undefined });
        }}
      />
      {off ? hint(t('data.formula.computed.excludes'), excluded) : null}
      {value && !off ? (
        <>
          {isDefault && draft.type === 'choice' ? hint(t('data.formula.default.optionHint')) : null}
          {!isDefault && draft.required && !draft.computed
            ? hint(t('data.formula.showWhen.requiredShown'))
            : null}
          <Editor
            typeId={typeId}
            tools={tools}
            purpose={isDefault ? 'default' : 'showWhen'}
            // A company is an id to the language, as a person is; under its own name the server
            // would take a result of any type, and the draft would refuse it.
            {...(isDefault
              ? { ask: { fieldType: draft.type === 'legalEntity' ? 'user' : draft.type } }
              : {})}
            label={t(`data.formula.${text}.label`)}
            value={value.formula}
            onChange={(formula) => set({ [kind]: { formula } })}
            onResult={(next) => onOk(kind, next?.ok === true)}
          />
        </>
      ) : null}
    </Section>
  );
}

/** The fields a numbering reads: only those the person may be offered, and the one it has. */
function PatternFields({
  typeId,
  fields,
  numbering,
  dated,
  change,
}: {
  typeId: string;
  /** Every field of the type. */
  fields: TypeView['fields'];
  numbering: NonNullable<FieldDraft['autoNumber']>;
  /** Whether the pattern counts per day, month or year. */
  dated: boolean;
  change(patch: { dateFieldId?: string; perFieldId?: string }): void;
}) {
  const { t, i18n } = useTranslation('builder');
  const id = useId();
  const shown = useShownTypes(typeId, false)?.find((x) => x.id === typeId)?.fields;
  const select = (
    member: 'dateFieldId' | 'perFieldId',
    label: string,
    none: string,
    types: readonly string[],
  ) => {
    const value = numbering[member] ?? '';
    const offered = fields.filter(
      (f) => types.includes(f.body.type) && (f.id === value || shown?.some((x) => x.id === f.id)),
    );
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label htmlFor={`${id}-${member}`}>{label}</Label>
        <select
          id={`${id}-${member}`}
          className={selectClass}
          value={value}
          onChange={(e) => change({ [member]: e.target.value })}
        >
          <option value="">{none}</option>
          {offered.map((f) => (
            <option key={f.id} value={f.id}>
              {f.body.name[i18n.language] || f.body.name.en || f.key}
            </option>
          ))}
          {/* A field that was removed is still named by the numbering until another is chosen. */}
          {value !== '' && !offered.some((f) => f.id === value) ? (
            <option value={value}>{t('forms.unknownOption', { id: value })}</option>
          ) : null}
        </select>
      </div>
    );
  };
  return (
    <>
      {dated
        ? select(
            'dateFieldId',
            t('data.formula.pattern.dateField'),
            t('data.formula.pattern.created'),
            ['date'],
          )
        : null}
      {select(
        'perFieldId',
        t('data.formula.pattern.perField'),
        t('data.formula.pattern.oneCounter'),
        ['choice', 'reference', 'legalEntity'],
      )}
    </>
  );
}

export function PatternSection({ draft, initial, set, typeId }: SectionProps) {
  const { t } = useTranslation('builder');
  const { store } = useBuilder();
  const id = useId();
  const last = useLast(initial?.autoNumber);
  const numbering = draft.computed ? undefined : draft.autoNumber;
  // Settings that exclude a numbering; one that is there all the same can be turned off.
  const reason = draft.computed
    ? t('data.formula.computed.excludes')
    : draft.unique && !numbering
      ? t('data.formula.pattern.unique')
      : null;
  const off = reason !== null;
  const fields = typesOf(store.objects, new Set()).find((x) => x.id === typeId)?.fields ?? [];
  const pattern = numbering?.pattern ?? '';
  const parsed = parsePattern(pattern);
  const invalid = pattern !== '' && !parsed;
  const entityMissing = numbering !== undefined && lacksEntity(draft, fields);
  const entityHint =
    ENTITY_TOKEN.test(pattern) || fields.some((f) => f.body.type === 'legalEntity');
  // The server's days are UTC days.
  const today = new Date().toISOString().slice(0, 10);

  const change = (patch: { pattern?: string; dateFieldId?: string; perFieldId?: string }) => {
    const next = { ...numbering, ...patch };
    if (next.pattern === '') delete next.pattern;
    if (next.dateFieldId === '') delete next.dateFieldId;
    if (next.perFieldId === '') delete next.perFieldId;
    set({ autoNumber: next });
  };

  return (
    <Section
      name="pattern"
      title={t('data.formula.pattern.title')}
      isSet={numbering !== undefined}
      stored={initial?.autoNumber}
      ready={patternReady(draft, initial, fields)}
    >
      <OnSwitch
        label={t('data.formula.pattern.on')}
        checked={numbering !== undefined}
        disabled={off}
        describedBy={off ? `${id}-off` : undefined}
        onChange={(on) => {
          if (!on) last.keep(draft.autoNumber);
          set({ autoNumber: on ? (last.get() ?? {}) : undefined });
        }}
      />
      {reason ? hint(reason, `${id}-off`) : null}
      {numbering ? (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-pattern`}>{t('data.formula.pattern.label')}</Label>
            <Input
              id={`${id}-pattern`}
              dir="ltr"
              className="text-start font-mono"
              value={pattern}
              aria-invalid={invalid || entityMissing || undefined}
              aria-describedby={`${id}-hint${entityHint ? ` ${id}-entity` : ''}${invalid ? ` ${id}-invalid` : ''}`}
              onChange={(e) => change({ pattern: e.target.value })}
            />
            {hint(t('data.formula.pattern.hint'), `${id}-hint`)}
            {entityHint ? (
              <p
                id={`${id}-entity`}
                data-slot="pattern-entity"
                role={entityMissing ? 'alert' : undefined}
                className={`m-0 ${entityMissing ? 'text-sm text-destructive' : 'text-xs text-muted-foreground'}`}
              >
                {t('data.formula.pattern.entity')}
              </p>
            ) : null}
            {invalid ? (
              <p id={`${id}-invalid`} role="alert" className="m-0 text-sm text-destructive">
                {t('data.formula.pattern.invalid')}
              </p>
            ) : null}
            {parsed ? (
              <p data-slot="pattern-example" className="m-0 text-sm break-all">
                {t('data.formula.pattern.example', {
                  number: formatPattern(parsed, today, 1, {
                    code: 'ABC',
                    fiscalLabel: Number(today.slice(0, 4)),
                  }),
                })}
              </p>
            ) : null}
          </div>
          <PatternFields
            typeId={typeId}
            fields={fields}
            numbering={numbering}
            dated={parsed !== null && parsed.period !== 'none'}
            change={change}
          />
        </>
      ) : null}
    </Section>
  );
}
