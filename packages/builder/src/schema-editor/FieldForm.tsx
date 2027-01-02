// One field of a record type: the form for adding it and for changing it. A short key and a
// type are chosen once, so they are only offered while adding. Nothing is sent until it passes.

import type { FieldBody } from '@erp/config';
import { newId } from '@erp/db/id';
import { type LocalizedText, text, useTranslation } from '@erp/i18n';
import { FIELD_TYPE_KEYS, type FieldTypeKey } from '@erp/records/model';
import { Button, Input, Label } from '@erp/ui';
import { focusLost } from '@erp/ui/page-parts';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/index.ts';
import { ErrorList, selectClass } from '../forms/parts.tsx';
import { useFormulaTools } from '../formulas/tools.tsx';
import { PortalNote, portalRolesIn } from '../portal-notes.tsx';
import { alsoSeen, rolesSeeing } from '../roles-editor/effective.ts';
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
  fieldBody,
  fieldIssues,
  forType,
  fullKey,
  OPTION_TYPES,
  rebased,
  slug,
  tagsInUse,
  tagTouches,
  textValid,
  typesOf,
} from './model.ts';
import { TagsEditor } from './TagsEditor.tsx';
import { useRebased } from './useRebased.ts';

/**
 * The types a person may choose; `multiReference` and `attachment` come with their feature
 * (T03S27) and `legalEntity` with the company picker (part 14), whose choice here is deferred.
 * `orgUnit` (part 12) is offered only where the workspace has units and access rules.
 */
const OFFERED_TYPES: readonly FieldTypeKey[] = FIELD_TYPE_KEYS.filter(
  (k) => k !== 'multiReference' && k !== 'attachment' && k !== 'legalEntity',
);

export interface FieldFormProps {
  mode: 'add' | 'edit';
  /** The record type the field belongs to. */
  typeId: string;
  /** The stored field being changed; a new one has no id yet. */
  fieldId?: string | undefined;
  initial?: FieldDraft;
  /** The keys the type's fields already have. */
  taken: ReadonlySet<string>;
  /** The record types a reference may point to. */
  targets: readonly { id: string; name: string }[];
  /** Resolves to false when the draft refused the field; the form then stays as it was filled. */
  onSubmit(draft: FieldDraft): Promise<boolean>;
  /** A change of the draft is being saved: nothing can be sent now. */
  busy?: boolean;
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
  // What the server refuses without its key (`feature_off`) is not offered to be changed.
  const units = features.includes('access.rules') && features.includes('org.units');
  const tagsOn = features.includes('access.tags');
  const suggestions = useMemo(() => tagsInUse(store.objects), [store.objects]);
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
  const [refused, setRefused] = useState(false);
  /** The focus a refusal took is still to be given back. */
  const owesFocus = useRef(false);
  const form = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const submit = useRef<HTMLButtonElement>(null);
  const tagsGroup = useRef<HTMLFieldSetElement>(null);
  const tooManyTags = known.has('tags');
  // The form of a field stands in a row of its own below the button that opened it: the focus, and
  // with it the view, goes to its heading.
  useEffect(() => heading.current?.focus(), []);
  // The button is off while the draft is written, which takes the focus from it: after a refusal
  // it is given back, unless the person has moved on. Where the button stays off, because of what
  // somebody else changed, the focus goes to the tags that are too many, else to the heading; the
  // form that adds a field has none: there to what is wrong (the key is taken by now), else to the
  // form itself. Once: what is saved later takes no focus.
  useEffect(() => {
    if (!refused || store.saving || !owesFocus.current) return;
    owesFocus.current = false;
    if (!focusLost()) return;
    const wrong = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    const target = !submit.current?.disabled
      ? submit.current
      : tooManyTags
        ? tagsGroup.current
        : (heading.current ?? wrong ?? form.current);
    target?.focus();
  }, [refused, store.saving, tooManyTags]);
  const hasOptions = OPTION_TYPES.includes(draft.type);
  const existing = new Set((initial?.options ?? []).map((o) => o.id));
  const nameOfField = (at: { typeId: string; fieldId: string }) => {
    const named = (id: string) => {
      const o = store.objects.find((x) => x.id === id);
      return o && 'name' in o.body
        ? text(o.body.name as LocalizedText, i18n.language) || o.key
        : '';
    };
    const field = named(at.fieldId);
    return at.typeId === typeId
      ? field
      : t('roles.tags.fieldOf', { field, type: named(at.typeId) });
  };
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
  // Calculated before or after: the tags of what the formula reads count too and are not known here.
  const everComputed = computed || initial?.computed !== undefined;
  const fields = useMemo(
    () => typesOf(store.objects, new Set()).find((x) => x.id === typeId)?.fields ?? [],
    [store.objects, typeId],
  );
  const ready = !tools || (formulasReady(draft, checked) && patternReady(draft, initial, fields));
  const section = { draft, initial, set, typeId, tools, checked, onOk };
  const portalRoles = useMemo(
    () => (features.includes(PORTAL_FEATURE) ? portalRolesIn(store.objects) : []),
    [features, store.objects],
  );
  // The portal roles that see the field as the form has it now, its tags included: their customers
  // see it. The name does not count, so typing one works nothing out again.
  const [newFieldId] = useState(newId);
  const judged = JSON.stringify(
    fieldBody(typeId, { ...draft, name: {} }, 0, fields.find((f) => f.id === fieldId)?.body),
  );
  /** After a tag is taken off: what is calculated from this field, as the form has it, opens with it. */
  const takenOff = tagsOn && (initial?.tags ?? []).some((tag) => !draft.tags.includes(tag));
  const also = useMemo(
    () =>
      takenOff && fieldId
        ? alsoSeen(store.objects, { id: fieldId, body: JSON.parse(judged) as FieldBody })
        : [],
    [takenOff, fieldId, store.objects, judged],
  );
  const seenBy = useMemo(
    () =>
      rolesSeeing(store.objects, portalRoles, {
        id: fieldId ?? newFieldId,
        body: JSON.parse(judged) as FieldBody,
      }),
    [store.objects, portalRoles, fieldId, newFieldId, judged],
  );
  const seenNote =
    seenBy.length > 0
      ? t('portal.field', {
          roles: seenBy.map((r) => text(r.body.name, i18n.language) || r.key).join(', '),
        })
      : '';
  /** `tags` says itself in the tags editor. */
  const errorsOf = (...names: Exclude<(typeof issues)[number], 'tags'>[]) =>
    names.filter((n) => known.has(n)).map((n) => t(`data.issue.${n}`));

  return (
    <section
      ref={form}
      tabIndex={-1}
      data-slot="field-form"
      data-mode={mode}
      aria-labelledby={initial ? `${base}-title` : undefined}
      className="sticky start-0 flex min-w-0 max-w-[calc(100vw-2rem)] flex-col gap-3 rounded-md border p-3"
    >
      {initial ? (
        <h3 id={`${base}-title`} ref={heading} tabIndex={-1} className="m-0 text-base font-medium">
          {t('data.field.edit', { name: text(initial.name, i18n.language) || initial.shortKey })}
        </h3>
      ) : null}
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
                  orgUnitDefault: false,
                  computedMode: undefined,
                });
              }}
            >
              {OFFERED_TYPES.filter((k) => k !== 'orgUnit' || units).map((k) => (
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

      {draft.type !== 'orgUnit' ? null : units ? (
        <div className="flex flex-col gap-1.5">
          <label className="flex min-h-9 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={draft.orgUnitDefault}
              aria-describedby={`${base}-unit-hint`}
              onChange={(e) => set({ orgUnitDefault: e.target.checked })}
            />
            {t('data.field.unitDefault')}
          </label>
          <p id={`${base}-unit-hint`} className="m-0 text-xs text-muted-foreground">
            {t('data.field.unitDefaultHint')}
          </p>
        </div>
      ) : draft.orgUnitDefault ? (
        <p data-slot="unit-default" className="m-0 text-sm text-muted-foreground">
          {t('data.field.unitDefault')}
        </p>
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

      <TagsEditor
        tags={draft.tags}
        editable={tagsOn}
        computed={computed}
        uncomputed={everComputed && !computed}
        suggestions={suggestions}
        groupRef={tagsGroup}
        touches={
          tagsOn
            ? [
                ...tagTouches(
                  store.objects,
                  typeId,
                  fieldId,
                  initial?.tags ?? [],
                  draft.tags,
                  everComputed,
                ),
                // Of a calculated field the tags alone do not say that it opens: the engine does.
                ...also.flatMap(({ roleId, name, itself }) =>
                  everComputed && itself ? [{ roleId, name, effect: 'visible' as const }] : [],
                ),
              ]
            : []
        }
        also={also
          .filter((x) => x.fields.length > 0)
          .map((x) => ({
            roleId: x.roleId,
            name: x.name,
            fields: new Intl.ListFormat(i18n.language).format(x.fields.map(nameOfField)),
          }))}
        onChange={(tags) => set({ tags })}
      />

      {portalRoles.length > 0 ? <PortalNote id={`${base}-portal`}>{seenNote}</PortalNote> : null}

      <ErrorList errors={refused && !store.saving ? [t('data.field.refused')] : []} />
      <div className="flex gap-2">
        <Button
          ref={submit}
          type="button"
          size="sm"
          disabled={issues.length > 0 || !ready || busy}
          aria-describedby={seenNote ? `${base}-portal` : undefined}
          onClick={async () => {
            setRefused(false);
            const saved = await onSubmit(draft);
            owesFocus.current = !saved;
            setRefused(!saved);
          }}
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
