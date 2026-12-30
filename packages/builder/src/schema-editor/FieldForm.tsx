// One field of a record type: the form for adding it and for changing it. A short key and a
// type are chosen once, so they are only offered while adding. Nothing is sent until it passes.

import { text, useTranslation } from '@erp/i18n';
import { FIELD_TYPE_KEYS, type FieldTypeKey } from '@erp/records/model';
import { Button, Input, Label } from '@erp/ui';
import { useCallback, useId, useMemo, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/index.ts';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { useFormulaTools } from '../formulas/tools.tsx';
import { PortalNote, portalRolesIn } from '../portal-notes.tsx';
import { PORTAL_FEATURE } from '../roles-editor/portal-model.ts';
import {
  ComputedReadOnly,
  ComputedSection,
  type FormulaKind,
  formulasReady,
  PatternSection,
  patternReady,
  ValueSection,
} from './FormulaSection.tsx';
import {
  COMPUTED_TYPES,
  DEFAULT_TYPES,
  emptyDraft,
  type FieldDraft,
  fieldIssues,
  forType,
  fullKey,
  OPTION_TYPES,
  rebased,
  slug,
  textValid,
  typesOf,
} from './model.ts';
import { useRebased } from './useRebased.ts';

/**
 * The types a person may choose; `multiReference` and `attachment` come with their feature
 * (T03S27), `orgUnit` with the unit picker (part 12) and `legalEntity` with the company picker
 * (part 14); the field editor's choice of both is deferred.
 */
const OFFERED_TYPES: readonly FieldTypeKey[] = FIELD_TYPE_KEYS.filter(
  (k) => k !== 'multiReference' && k !== 'attachment' && k !== 'orgUnit' && k !== 'legalEntity',
);

export interface FieldFormProps {
  mode: 'add' | 'edit';
  /** The record type the field belongs to. */
  typeId: string;
  /** The stored field being changed; a new one has no id yet. */
  fieldId?: string;
  initial?: FieldDraft;
  /** The keys the type's fields already have. */
  taken: ReadonlySet<string>;
  /** The record types a reference may point to. */
  targets: readonly { id: string; name: string }[];
  /** A change of the draft is being saved: nothing can be sent now. */
  busy?: boolean;
  onSubmit(draft: FieldDraft): void;
  onCancel(): void;
}

export function FieldForm({
  mode,
  typeId,
  fieldId,
  initial,
  taken,
  targets,
  busy = false,
  onSubmit,
  onCancel,
}: FieldFormProps) {
  const { t, i18n } = useTranslation('builder');
  const prefix = useKeyPrefix();
  const { store, features } = useBuilder();
  const base = useId();
  // `initial` is always the newest state of the field.
  const [typed, set] = useRebased<FieldDraft>(initial, emptyDraft, rebased);
  const draft = useMemo(() => (mode === 'add' ? forType(typed) : typed), [mode, typed]);
  // The key follows the label until the person types in the key itself.
  const [keyTouched, setKeyTouched] = useState(false);
  const tools = useFormulaTools();
  /** Which formulas have a correct check for their present text. */
  const [checked, setChecked] = useState<Partial<Record<FormulaKind, boolean>>>({});
  const onOk = useCallback(
    (kind: FormulaKind, ok: boolean) =>
      setChecked((c) => (c[kind] === ok ? c : { ...c, [kind]: ok })),
    [],
  );
  const issues = useMemo(
    () => fieldIssues(draft, mode, taken, prefix),
    [draft, mode, taken, prefix],
  );
  const known = new Set(issues);
  const hasOptions = OPTION_TYPES.includes(draft.type);
  const existing = new Set((initial?.options ?? []).map((o) => o.id));
  /** The rows of stored options; a second row with such an id is a new one, still being typed. */
  const storedRows = draft.options.map(
    (o, i) => existing.has(o.id) && draft.options.findIndex((x) => x.id === o.id) === i,
  );
  // An option that somebody else added above moves the new rows, and the focus with them.
  const rowKey = (i: number) =>
    storedRows[i]
      ? `stored:${draft.options[i]?.id}`
      : `new:${storedRows.slice(0, i).filter((stored) => !stored).length}`;
  const computed = draft.computed !== undefined;
  const fields = useMemo(
    () => typesOf(store.objects, new Set()).find((x) => x.id === typeId)?.fields ?? [],
    [store.objects, typeId],
  );
  const ready = !tools || (formulasReady(draft, checked) && patternReady(draft, initial, fields));
  const section = { draft, initial, set, typeId, tools, checked, onOk };
  // The portal roles that read the type and do not hide this field: their customers see it.
  const seenBy = useMemo(
    () =>
      features.includes(PORTAL_FEATURE)
        ? portalRolesIn(store.objects).filter((r) => {
            const rule = r.body.rules[typeId];
            if (rule?.read?.allow !== true) return false;
            return fieldId === undefined || rule.fields?.[fieldId] !== 'hidden';
          })
        : [],
    [features, store.objects, typeId, fieldId],
  );
  const seenNote =
    seenBy.length > 0
      ? t('portal.field', {
          roles: seenBy.map((r) => text(r.body.name, i18n.language) || r.key).join(', '),
        })
      : '';
  const errorsOf = (...names: (typeof issues)[number][]) =>
    names.filter((n) => known.has(n)).map((n) => t(`data.issue.${n}`));

  return (
    <section
      data-slot="field-form"
      data-mode={mode}
      className="sticky start-0 flex min-w-0 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-md border p-3"
    >
      <LocalizedTextEditor
        label={t('data.field.label')}
        value={draft.name}
        onChange={(name) =>
          set({
            name,
            ...(mode === 'add' && !keyTouched ? { shortKey: slug(name.en ?? '') } : {}),
          })
        }
        errors={known.has('name') && draft.name.en !== '' ? errorsOf('name') : []}
      />

      {mode === 'add' ? (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${base}-key`}>{t('data.field.key')}</Label>
            <div dir="ltr" className="flex items-center gap-1">
              <span className="text-sm text-muted-foreground" aria-hidden="true">
                {fullKey('', prefix)}
              </span>
              <Input
                id={`${base}-key`}
                value={draft.shortKey}
                aria-invalid={known.has('key') || known.has('keyTaken') || undefined}
                onChange={(e) => {
                  setKeyTouched(true);
                  set({ shortKey: e.target.value });
                }}
              />
            </div>
            <p className="m-0 text-xs text-muted-foreground">{t('data.keyHint')}</p>
            <ErrorList errors={draft.shortKey === '' ? [] : errorsOf('key', 'keyTaken')} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${base}-type`}>{t('data.field.type')}</Label>
            <select
              id={`${base}-type`}
              className={selectClass}
              value={draft.type}
              onChange={(e) => {
                const type = e.target.value as FieldTypeKey;
                // What was checked against the old type counts no longer.
                setChecked(({ showWhen }) => (showWhen === undefined ? {} : { showWhen }));
                set({
                  type,
                  options: OPTION_TYPES.includes(type) ? draft.options : [],
                  computedMode: undefined,
                });
              }}
            >
              {OFFERED_TYPES.map((k) => (
                <option key={k} value={k}>
                  {t(`data.type.${k}`)}
                </option>
              ))}
            </select>
          </div>
        </>
      ) : (
        <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-muted-foreground">{t('data.field.key')}</dt>
          <dd data-slot="field-key" className="m-0">
            {draft.shortKey}
          </dd>
          <dt className="text-muted-foreground">{t('data.field.type')}</dt>
          <dd className="m-0">{t(`data.type.${draft.type}`)}</dd>
        </dl>
      )}

      {draft.type === 'reference' ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${base}-target`}>{t('data.field.target')}</Label>
          <select
            id={`${base}-target`}
            className={selectClass}
            value={draft.targetTypeId}
            disabled={mode === 'edit' && initial?.targetTypeId !== ''}
            onChange={(e) => set({ targetTypeId: e.target.value })}
          >
            <option value="">{t('forms.choose')}</option>
            {targets.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {hasOptions ? (
        <fieldset
          data-slot="field-options"
          className="m-0 flex min-w-0 flex-col gap-2 rounded-md border p-3"
        >
          <legend className="px-1 text-sm font-medium">{t('data.field.options')}</legend>
          {draft.options.map((o, i) => (
            <div
              key={rowKey(i)}
              data-slot="field-option"
              className="flex flex-wrap items-center gap-2"
            >
              <Input
                aria-label={t('data.option.label', { n: i + 1 })}
                value={o.label.en ?? ''}
                aria-invalid={!textValid(o.label) || undefined}
                onChange={(e) => {
                  const label = { ...o.label, en: e.target.value };
                  // A new option's id follows its label until it is typed in.
                  const id =
                    storedRows[i] || o.id !== slug(o.label.en ?? '', 64).replaceAll('_', '-')
                      ? o.id
                      : slug(e.target.value, 64).replaceAll('_', '-');
                  set({ options: draft.options.map((x, j) => (j === i ? { id, label } : x)) });
                }}
              />
              <Input
                aria-label={t('data.option.id', { n: i + 1 })}
                value={o.id}
                readOnly={storedRows[i]}
                className="w-40"
                aria-invalid={!/^[A-Za-z0-9_-]{1,64}$/.test(o.id) || undefined}
                onChange={(e) =>
                  set({
                    options: draft.options.map((x, j) =>
                      j === i ? { ...x, id: e.target.value } : x,
                    ),
                  })
                }
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label={t('data.option.remove', { n: i + 1 })}
                onClick={() => set({ options: draft.options.filter((_, j) => j !== i) })}
              >
                {t('forms.removeShort')}
              </Button>
            </div>
          ))}
          <div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => set({ options: [...draft.options, { id: '', label: { en: '' } }] })}
            >
              {t('data.option.add')}
            </Button>
          </div>
          <ErrorList
            errors={
              draft.options.length === 0 ? [] : errorsOf('optionId', 'optionIdTaken', 'optionLabel')
            }
          />
        </fieldset>
      ) : null}

      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={!computed && draft.required}
          disabled={computed}
          aria-describedby={computed ? `${base}-computed` : undefined}
          onChange={(e) => set({ required: e.target.checked })}
        />
        {t('data.field.required')}
      </label>
      {computed ? (
        tools && COMPUTED_TYPES.includes(draft.type) ? (
          <p id={`${base}-computed`} className="m-0 text-xs text-muted-foreground">
            {t('data.formula.computed.excludes')}
          </p>
        ) : (
          <ComputedReadOnly id={`${base}-computed`} formula={draft.computed?.formula ?? ''} />
        )
      ) : null}

      {tools ? (
        <>
          {draft.type === 'reference' ? (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={draft.indexed === true}
                onChange={(e) => set({ indexed: e.target.checked || undefined })}
              />
              {t('data.formula.indexed')}
            </label>
          ) : null}
          {COMPUTED_TYPES.includes(draft.type) ? <ComputedSection {...section} /> : null}
          {DEFAULT_TYPES.includes(draft.type) ? (
            <ValueSection key="default" kind="defaultValue" {...section} />
          ) : null}
          <ValueSection key="showWhen" kind="showWhen" {...section} />
          {draft.type === 'text' ? <PatternSection {...section} /> : null}
        </>
      ) : null}

      {features.includes(PORTAL_FEATURE) ? (
        <PortalNote id={`${base}-portal`}>{seenNote}</PortalNote>
      ) : null}

      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={issues.length > 0 || !ready || busy}
          aria-describedby={seenNote ? `${base}-portal` : undefined}
          onClick={() => onSubmit(draft)}
        >
          {mode === 'add' ? t('data.field.addSubmit') : t('data.field.save')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          {t('data.cancel')}
        </Button>
      </div>
    </section>
  );
}
