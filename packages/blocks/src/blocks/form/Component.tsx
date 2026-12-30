// The form block in the page: fields in sections, create or edit. A save sends only the changed
// fields with the version the user started from. On `CONFLICT` the user's input stays, the
// message offers "reload", and the fields whose saved value differs are marked.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow, FieldValue as StoredValue, Values } from '@erp/records/model';
import { Button } from '@erp/ui';
import { type FormEvent, useEffect, useId, useMemo, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { FieldInput } from '../../fields/index.ts';
import {
  type BlockDataError,
  hasPeople,
  hasUnits,
  useAction,
  usePageScope,
  useRecord,
} from '../../hooks.ts';
import { startingValues, useCopied } from './copy.ts';
import { FieldMessages, FormMessages, LiveField, useFormLogic } from './live.tsx';
import {
  changedPatch,
  differing,
  missingRequired,
  payloadOf,
  resolveDefaults,
  resolveRecordId,
  resolveSections,
  type SectionView,
} from './model.ts';
import { type SaveHold, useFormMoney } from './money.tsx';
import type { FormSettings } from './settings.ts';

type Draft = Record<string, StoredValue | null>;
type Status =
  | { kind: 'idle' }
  | { kind: 'saving' }
  /** Save was pressed and goes on by itself once nothing it needs is still to come. */
  | { kind: 'waiting' }
  /** Save was refused: the currency of a typed amount could not be learned. */
  | { kind: 'noCurrency' }
  | { kind: 'saved' }
  | { kind: 'error'; message: string }
  | { kind: 'conflict'; current: RecordRow | null };

const IDLE: Status = { kind: 'idle' };

function without<T>(values: Readonly<Record<string, T>>, keys: readonly string[]) {
  return Object.fromEntries(Object.entries(values).filter(([key]) => !keys.includes(key)));
}

/**
 * The sections with every field a form has no input for as read-only: nothing is asked for it, it is
 * not missed when it is empty, and it is not sent. A file is not uploaded in a form. A person, a
 * unit or a company is chosen by members only: who gets no list of the members, as a customer in
 * the portal, could but type an id.
 */
function withoutInput(
  sections: readonly SectionView[],
  offered: { people: boolean; units: boolean },
): SectionView[] {
  const closed = new Set<string>([
    'attachment',
    ...(offered.people ? [] : ['user', 'legalEntity', ...(offered.units ? [] : ['orgUnit'])]),
  ]);
  return sections.map((section) => ({
    ...section,
    fields: section.fields.map((shown) =>
      closed.has(shown.field.type)
        ? { ...shown, field: { ...shown.field, readonly: true } }
        : shown,
    ),
  }));
}

/** Refusals of a save that say which field they are about, shown at that field. */
const FIELD_REFUSALS = new Set(['unknown_org_unit', 'archived_org_unit']);

export default function FormBlock(props: BlockProps<FormSettings>) {
  const { t } = useTranslation('records');
  const { recordTypes } = usePageScope();
  const type = recordTypes.find((x) => x.id === props.settings.typeId);
  if (!type) {
    return <Notice id={props.id}>{t('form.unavailable')}</Notice>;
  }
  return <FormView {...props} type={type} />;
}

function Notice({ id, children, alert }: { id: string; children: string; alert?: boolean }) {
  return (
    <section
      data-slot="form-block"
      data-block-id={id}
      role={alert ? 'alert' : undefined}
      className={alert ? 'text-destructive' : 'text-muted-foreground'}
    >
      {children}
    </section>
  );
}

function FormView(props: BlockProps<FormSettings> & { type: ResolvedRecordType }) {
  const { id, settings, type } = props;
  const { t } = useTranslation('records');
  const { scope } = usePageScope();
  const editing = settings.mode === 'edit';
  const recordId = editing ? resolveRecordId(settings.recordId, scope) : null;
  const copied = useCopied(editing ? undefined : settings.copyFrom, type, scope);
  const record = useRecord(type.id, recordId);

  if (editing) {
    if (!recordId) return <Notice id={id}>{t('form.noRecord')}</Notice>;
    if (record.status === 'pending') return <Notice id={id}>{t('form.loading')}</Notice>;
    if (record.status === 'error')
      return (
        <Notice id={id} alert>
          {t('form.loadFailed')}
        </Notice>
      );
    if (!record.row) return <Notice id={id}>{t('form.notFound')}</Notice>;
  } else if (!type.access.create.allow) {
    return <Notice id={id}>{t('form.notAllowed')}</Notice>;
  }
  return <FormBody {...props} live={record.row} reload={record.refetch} copied={copied} />;
}

function FormBody({
  id,
  settings,
  emit,
  type,
  live,
  reload,
  copied,
}: BlockProps<FormSettings> & {
  type: ResolvedRecordType;
  /** The record as the runtime has it now; null when creating. */
  live: RecordRow | null;
  reload(): void;
  copied: ReturnType<typeof useCopied>;
}) {
  const { t, i18n } = useTranslation('records');
  const lang = i18n.language;
  const { scope } = usePageScope();
  const actions = useAction();
  const prefix = useId();
  const editing = settings.mode === 'edit';
  const canWrite = editing ? type.access.update.allow : type.access.create.allow;

  const people = hasPeople();
  const units = hasUnits();
  const sections: SectionView[] = useMemo(
    () => withoutInput(resolveSections(type, settings.sections, true), { people, units }),
    [type, settings.sections, people, units],
  );
  const fields = useMemo(() => sections.flatMap((s) => s.fields), [sections]);

  // The page's starting values of a create form (never in edit mode). No event payload opened
  // the page, so a `{ field }` default has no value. They are not kept in the draft: a field the
  // person has not edited follows the newly resolved default, an edited one keeps the edit.
  const startKey = editing ? '' : JSON.stringify(resolveDefaults(settings.defaults, type, scope));
  const starting: Values = useMemo(() => (startKey ? JSON.parse(startKey) : {}), [startKey]);

  const [typed, setDraft] = useState<Draft>({});
  // The record the user started from: kept while there are edits, so a newer version arriving
  // from the server does not change what a save is based on.
  const [frozen, setFrozen] = useState<RecordRow | null>(null);
  const [invalid, setInvalid] = useState<Readonly<Record<string, true>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [refused, setRefused] = useState<Readonly<Record<string, string>>>({});
  const [status, setStatus] = useState<Status>(IDLE);
  const [round, setRound] = useState(0);

  const dirty = Object.keys(typed).length > 0;
  const base = dirty ? (frozen ?? live) : live;
  const beneath = editing ? (base?.values ?? {}) : startingValues({}, copied.values, starting);
  const money = useFormMoney(fields, canWrite, typed, beneath);
  // What is checked, compared and sent; the inputs keep what was typed.
  const draft = money.draft;
  // Every reason a save may have to wait for stands in this list.
  const holds: readonly SaveHold[] = [money.hold];
  const logic = useFormLogic({
    type,
    sections,
    editing,
    submitted,
    draft,
    starting: { defaults: starting, copied: copied.values },
    base,
    saved: { row: live, refetch: reload },
    guessing: money.hold.needed,
    asked: money.again,
  });
  const { valueFor } = logic;
  // `money` looks beneath an amount only later: a default formula counts there like a copied value.
  if (!editing) Object.assign(beneath, startingValues({}, copied.values, starting, logic.beneath));
  const loading = copied.loading || logic.loading;
  // A refused text goes with its control, and with it the mark that keeps the form from being
  // saved; under it an amount may still be in a guessed currency, so that goes too.
  const drawn = logic.loading ? [] : logic.sections.flatMap((s) => s.fields.map((f) => f.ref));
  useEffect(() => {
    const gone = Object.keys(invalid).filter((ref) => !drawn.includes(ref));
    if (gone.length === 0) return;
    setInvalid((cur) => without(cur, gone));
    const amounts = gone.filter((ref) =>
      fields.some((f) => f.ref === ref && f.field.type === 'money'),
    );
    if (amounts.length > 0) setDraft((d) => without(d, amounts));
    for (const ref of amounts) money.typed(ref, null);
  });
  const patch = editing && base ? changedPatch(base.values, draft) : {};
  const changed = Object.keys(patch).length > 0;
  const missing = submitted
    ? new Set(missingRequired(fields, valueFor, !editing))
    : new Set<string>();
  const differs = useMemo(
    () =>
      status.kind === 'conflict'
        ? new Set(differing(draft, (status.current ?? live)?.values ?? {}))
        : new Set<string>(),
    [status, draft, live],
  );

  const edit = (field: string, value: StoredValue | null) => {
    if (!dirty) setFrozen(live);
    setDraft((d) => ({ ...d, [field]: value }));
    money.typed(field, value);
    setRefused(({ [field]: _gone, ...rest }) => rest);
    if (status.kind === 'saved' || status.kind === 'error' || status.kind === 'noCurrency')
      setStatus(IDLE);
  };
  const flag = (field: string, issue: string | null) => {
    // A refused edit is typed too: the value under it stays as it is, so that a copy or a default
    // that arrives now does not replace the text while the save still counts it as refused.
    if (issue !== null && !editing && !(field in draft)) {
      const under = valueFor(field) ?? null;
      setDraft((d) => (field in d ? d : { ...d, [field]: under }));
    }
    if (issue !== null) money.refused(field);
    setInvalid((cur) => {
      if (issue === null) {
        if (!(field in cur)) return cur;
        const { [field]: _gone, ...rest } = cur;
        return rest;
      }
      return { ...cur, [field]: true };
    });
  };

  const clear = () => {
    setDraft({});
    setFrozen(null);
    setInvalid({});
    money.clear();
    logic.reset();
    setSubmitted(false);
    setRefused({});
    setRound((r) => r + 1);
  };
  const doReload = () => {
    clear();
    setStatus(IDLE);
    reload();
  };

  const save = async () => {
    if (!canWrite || loading || status.kind === 'saving' || status.kind === 'conflict') return;
    setSubmitted(true);
    if (Object.keys(invalid).length > 0 || money.again.size > 0) return;
    if (missingRequired(fields, valueFor, !editing).length > 0) return;
    if (editing && (!base || !changed)) return;
    if (!logic.check()) return;
    if (holds.some((hold) => hold.needed)) {
      const open = holds.some((hold) => hold.needed && hold.open);
      setStatus({ kind: open ? 'waiting' : 'noCurrency' });
      return;
    }
    setStatus({ kind: 'saving' });
    setRefused({});
    try {
      const row =
        editing && base
          ? await actions.updateRecord(type.id, base.id, base.version, patch)
          : await actions.createRecord(type.id, logic.valuesToCreate());
      clear();
      setStatus({ kind: 'saved' });
      emit('saved', payloadOf(row));
    } catch (error) {
      const err = error as Partial<BlockDataError>;
      if (err.code === 'CONFLICT') setStatus({ kind: 'conflict', current: err.current ?? null });
      else {
        const atFields = (err.issues ?? []).filter((i) => FIELD_REFUSALS.has(i.code));
        setRefused(Object.fromEntries(atFields.map((i) => [i.path, i.code])));
        if (logic.refused(err)) setStatus(IDLE);
        else setStatus({ kind: 'error', message: err.message ?? '' });
      }
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (status.kind === 'waiting') return;
    // A press that is refused for a context that failed asks for it again, for the next press.
    if (money.hold.needed && !money.hold.open) money.askAgain();
    void save();
  };
  // Goes on when the answers are there, not when they are no longer needed: a person who empties
  // the amount to type another one is not done yet. `save` checks everything again.
  useEffect(() => {
    if (status.kind !== 'waiting' || loading || holds.some((hold) => hold.open)) return;
    setStatus(IDLE);
    void save();
  });
  const cancel = () => {
    clear();
    setStatus(IDLE);
    emit('cancelled');
  };

  return (
    <form
      data-slot="form-block"
      data-block-id={id}
      data-mode={settings.mode}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      {status.kind === 'conflict' ? (
        <div
          role="alert"
          data-slot="form-conflict"
          className="border-destructive text-destructive flex items-center gap-3 rounded-md border p-3 text-sm"
        >
          <span>{t('form.conflict')}</span>
          <Button type="button" variant="outline" className="ms-auto" onClick={doReload}>
            {t('form.reload')}
          </Button>
        </div>
      ) : null}
      <FormMessages logic={logic} />
      {status.kind === 'error' ? (
        <p role="alert" data-slot="form-error" className="text-destructive text-sm">
          {t('form.saveFailed')}
        </p>
      ) : null}
      {status.kind === 'noCurrency' && money.hold.needed ? (
        <p role="alert" data-slot="form-no-currency" className="text-destructive text-sm">
          {t('form.noCurrency')}
        </p>
      ) : null}
      {money.watch}
      {canWrite && fields.some(({ field }) => field.required && !field.readonly) ? (
        <p className="text-muted-foreground text-sm">{t('form.requiredNote')}</p>
      ) : null}
      <div key={round} className="@container flex flex-col gap-6">
        {logic.loading ? t('form.loading') : null}
        {(logic.loading ? [] : logic.sections).map((section) => (
          <fieldset
            key={section.key}
            data-slot="form-section"
            className="grid min-w-0 grid-cols-1 gap-4 @min-[480px]:grid-cols-2 [&_input:not([type=checkbox])]:min-h-9 [&_select]:min-h-9 [&_[data-type=boolean]]:self-start"
          >
            {section.title ? (
              <legend className="mb-3 text-base font-semibold">
                {pickText(section.title, lang)}
              </legend>
            ) : null}
            {section.fields.map((shown) => {
              const { ref, field, name } = shown;
              const value = ref in typed ? typed[ref] : valueFor(ref);
              const inputId = `${prefix}-${ref}`;
              return (
                <div
                  key={ref}
                  data-field={ref}
                  data-conflict={differs.has(ref) ? '' : undefined}
                  className={`flex min-w-0 flex-col gap-1.5${field.type === 'longText' || field.type === 'multiChoice' ? ' @min-[480px]:col-span-2' : ''}`}
                >
                  <label htmlFor={inputId} className="text-sm font-semibold">
                    {pickText(name ?? {}, lang) || ref}
                    {field.required && canWrite && !field.readonly ? (
                      <span aria-hidden="true" className="text-destructive">
                        {' '}
                        *
                      </span>
                    ) : null}
                  </label>
                  <LiveField logic={logic} field={field} id={inputId}>
                    {(describedBy) => (
                      <FieldInput
                        id={inputId}
                        field={field}
                        value={value}
                        currency={money.currencyFor(shown, value)}
                        readOnly={!canWrite}
                        describedBy={
                          [describedBy, refused[ref] ? `${inputId}-refused` : undefined]
                            .filter(Boolean)
                            .join(' ') || undefined
                        }
                        onChange={(next) => edit(ref, next)}
                        onIssue={(issue) => flag(ref, issue)}
                      />
                    )}
                  </LiveField>
                  <FieldMessages logic={logic} field={ref} />
                  {money.again.has(ref) ? (
                    <span
                      role="alert"
                      data-slot="field-enter-again"
                      className="text-destructive text-xs"
                    >
                      {t('form.enterAgain', { currency: money.again.get(ref) })}
                    </span>
                  ) : null}
                  {missing.has(ref) ? (
                    <span
                      role="alert"
                      data-slot="field-required"
                      className="text-destructive text-xs"
                    >
                      {t('form.required')}
                    </span>
                  ) : null}
                  {refused[ref] ? (
                    <span
                      id={`${inputId}-refused`}
                      role="alert"
                      data-slot="field-refused"
                      className="text-destructive text-xs"
                    >
                      {t(`issue.${refused[ref]}`)}
                    </span>
                  ) : null}
                  {differs.has(ref) ? (
                    <span data-slot="field-differs" className="text-destructive text-xs">
                      {t('form.differs')}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </fieldset>
        ))}
      </div>
      <div data-slot="form-footer" className="flex items-center justify-end gap-2 border-t pt-4">
        <Button type="button" variant="outline" onClick={cancel}>
          {t('form.cancel')}
        </Button>
        {canWrite ? (
          <Button
            type="submit"
            disabled={
              loading ||
              status.kind === 'saving' ||
              status.kind === 'waiting' ||
              status.kind === 'conflict' ||
              (editing && !changed)
            }
          >
            {loading
              ? t('form.loading')
              : status.kind === 'saving'
                ? t('form.saving')
                : status.kind === 'waiting'
                  ? t('form.waiting')
                  : t('form.save')}
          </Button>
        ) : null}
        {status.kind === 'saved' ? (
          <span
            role="status"
            data-slot="form-saved"
            className="text-muted-foreground order-first me-auto text-sm"
          >
            {t('form.saved')}
          </span>
        ) : null}
      </div>
    </form>
  );
}
