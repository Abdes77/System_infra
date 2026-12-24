// The form block in the page: fields in sections, create or edit. A save sends only the changed
// fields with the version the user started from. On `CONFLICT` the user's input stays, the
// message offers "reload", and the fields whose saved value differs are marked.
import type { ResolvedRecordType } from '@erp/config';
import { text as pickText, useTranslation } from '@erp/i18n';
import type { RecordRow, FieldValue as StoredValue, Values } from '@erp/records/model';
import { Button } from '@erp/ui';
import { type FormEvent, useId, useMemo, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { FieldInput } from '../../fields/index.ts';
import { type BlockDataError, useAction, usePageScope, useRecord } from '../../hooks.ts';
import { startingValues, useCopied } from './copy.ts';
import {
  changedPatch,
  createValues,
  differing,
  missingRequired,
  payloadOf,
  resolveDefaults,
  resolveRecordId,
  resolveSections,
  type SectionView,
} from './model.ts';
import type { FormSettings } from './settings.ts';

type Draft = Record<string, StoredValue | null>;
type Status =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved' }
  | { kind: 'error'; message: string }
  | { kind: 'conflict'; current: RecordRow | null };

const IDLE: Status = { kind: 'idle' };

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

  const sections: SectionView[] = useMemo(
    () => resolveSections(type, settings.sections, true),
    [type, settings.sections],
  );
  const fields = useMemo(() => sections.flatMap((s) => s.fields), [sections]);

  // The page's starting values of a create form (never in edit mode). No event payload opened
  // the page, so a `{ field }` default has no value. They are not kept in the draft: a field the
  // person has not edited follows the newly resolved default, an edited one keeps the edit.
  const startKey = editing ? '' : JSON.stringify(resolveDefaults(settings.defaults, type, scope));
  const starting: Values = useMemo(() => (startKey ? JSON.parse(startKey) : {}), [startKey]);

  const [draft, setDraft] = useState<Draft>({});
  // The record the user started from: kept while there are edits, so a newer version arriving
  // from the server does not change what a save is based on.
  const [frozen, setFrozen] = useState<RecordRow | null>(null);
  const [invalid, setInvalid] = useState<Readonly<Record<string, true>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [status, setStatus] = useState<Status>(IDLE);
  const [round, setRound] = useState(0);

  const dirty = Object.keys(draft).length > 0;
  const base = dirty ? (frozen ?? live) : live;
  const entered = startingValues(draft, copied.values, starting);
  const valueFor = (field: string) => (field in entered ? entered[field] : base?.values[field]);
  const patch = editing && base ? changedPatch(base.values, draft) : {};
  const changed = Object.keys(patch).length > 0;
  const missing = submitted ? new Set(missingRequired(fields, valueFor)) : new Set<string>();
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
    if (status.kind === 'saved' || status.kind === 'error') setStatus(IDLE);
  };
  const flag = (field: string, issue: string | null) => {
    // A refused edit is typed too: the value under it stays as it is, so that a copy or a default
    // that arrives now does not replace the text while the save still counts it as refused.
    if (issue !== null && !editing && !(field in draft)) {
      const under = valueFor(field) ?? null;
      setDraft((d) => (field in d ? d : { ...d, [field]: under }));
    }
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
    setSubmitted(false);
    setRound((r) => r + 1);
  };
  const doReload = () => {
    clear();
    setStatus(IDLE);
    reload();
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!canWrite || copied.loading || status.kind === 'saving' || status.kind === 'conflict')
      return;
    setSubmitted(true);
    if (Object.keys(invalid).length > 0) return;
    if (missingRequired(fields, valueFor).length > 0) return;
    if (editing && (!base || !changed)) return;
    setStatus({ kind: 'saving' });
    try {
      const row =
        editing && base
          ? await actions.updateRecord(type.id, base.id, base.version, patch)
          : await actions.createRecord(type.id, createValues(entered));
      clear();
      setStatus({ kind: 'saved' });
      emit('saved', payloadOf(row));
    } catch (error) {
      const err = error as Partial<BlockDataError>;
      if (err.code === 'CONFLICT') setStatus({ kind: 'conflict', current: err.current ?? null });
      else setStatus({ kind: 'error', message: err.message ?? '' });
    }
  };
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
      onSubmit={save}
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
      {status.kind === 'error' ? (
        <p role="alert" data-slot="form-error" className="text-destructive text-sm">
          {t('form.saveFailed')}
        </p>
      ) : null}
      {canWrite && fields.some(({ field }) => field.required && !field.readonly) ? (
        <p className="text-muted-foreground text-sm">{t('form.requiredNote')}</p>
      ) : null}
      <div key={round} className="@container flex flex-col gap-6">
        {sections.map((section, i) => (
          <fieldset
            key={i}
            data-slot="form-section"
            className="grid min-w-0 grid-cols-1 gap-4 @min-[480px]:grid-cols-2 [&_input:not([type=checkbox])]:min-h-9 [&_select]:min-h-9 [&_[data-type=boolean]]:self-start"
          >
            {section.title ? (
              <legend className="mb-3 text-base font-semibold">
                {pickText(section.title, lang)}
              </legend>
            ) : null}
            {section.fields.map(({ ref, field, name }) => {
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
                  <FieldInput
                    id={inputId}
                    field={field}
                    value={valueFor(ref)}
                    readOnly={!canWrite}
                    onChange={(value) => edit(ref, value)}
                    onIssue={(issue) => flag(ref, issue)}
                  />
                  {missing.has(ref) ? (
                    <span
                      role="alert"
                      data-slot="field-required"
                      className="text-destructive text-xs"
                    >
                      {t('form.required')}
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
              copied.loading ||
              status.kind === 'saving' ||
              status.kind === 'conflict' ||
              (editing && !changed)
            }
          >
            {copied.loading
              ? t('form.loading')
              : status.kind === 'saving'
                ? t('form.saving')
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
