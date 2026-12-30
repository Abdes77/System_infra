// The record type and field editor (S061): the types of the workspace, a new type with its
// label and short key, the fields of a type (add with one of the fourteen types and its
// options, change the label and options, remove) and the pages that show a type.
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import { Button, Input, Label } from '@erp/ui';
import { Fragment, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useBuilder, useKeyPrefix } from '../context.tsx';
import { LocalizedTextEditor } from '../forms/index.ts';
import { ErrorList } from '../forms/parts.tsx';
import type { FieldStatus } from '../formulas/tools.tsx';
import { type FormulaStatus, useFormulaStatus } from '../formulas/useFormulaStatus.ts';
import { FieldForm } from './FieldForm.tsx';
import {
  addFieldOps,
  addTypeOps,
  draftOf,
  fullKey,
  keyIssue,
  removeFieldOps,
  slug,
  type TypeView,
  textValid,
  typePagesOps,
  typesOf,
  updateFieldOps,
} from './model.ts';
import { RulesEditor, useFormulaProblems } from './RulesEditor.tsx';

export function SchemaEditor() {
  const { t, i18n } = useTranslation('builder');
  const { store, registry } = useBuilder();
  const prefix = useKeyPrefix();
  const [typeId, setTypeId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  /** The field in the form, and its name for when somebody else removes it meanwhile. */
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const add = useRef<HTMLButtonElement>(null);
  const [creating, setCreating] = useState(false);
  // The button that opened the form of a field: the focus goes back to it when the form closes.
  const opener = useRef<HTMLButtonElement | null>(null);
  const closeEditing = () => {
    setEditing(null);
    opener.current?.focus();
  };
  const problemsOf = useFormulaProblems();

  // What the tenant's own document holds without a `base` is its own (not a template's).
  const ownIds = useMemo(
    () => new Set((store.state?.doc.objects ?? []).filter((o) => !o.base).map((o) => o.id)),
    [store.state],
  );
  const types = useMemo(() => typesOf(store.objects, ownIds), [store.objects, ownIds]);
  const type = types.find((x) => x.id === typeId);
  const nameOf = (x: TypeView) => text(x.body.pluralName, i18n.language) || x.key;
  // A new type gives the roles that may customize all four actions on it, and the pages of a
  // type are pages: each only for a user whose grants open those kinds (the server refuses the
  // whole call otherwise).
  const grants = store.state?.grants;
  const editsRoles = grants?.['config.edit.roles'] === true;
  const editsPages = grants?.['config.edit.pages'] === true;
  const roles = useMemo(
    () => (editsRoles ? store.objects.filter((o) => o.kind === 'role') : []),
    [store.objects, editsRoles],
  );
  const takenTypeKeys = useMemo(() => new Set(types.map((x) => x.key)), [types]);
  const takenPageKeys = useMemo(() => new Set(store.pages.map((p) => p.key)), [store.pages]);

  async function createType(input: {
    shortKey: string;
    name: Record<string, string>;
    pluralName: Record<string, string>;
  }) {
    const id = newId();
    const ok = await store.applyOps(addTypeOps({ id, ...input }, roles, prefix));
    if (ok) {
      setCreating(false);
      setTypeId(id);
      setAdding(false);
      setEditing(null);
    }
    return ok;
  }

  async function removeField(x: TypeView, fieldId: string) {
    if (await store.applyOps(removeFieldOps(x, fieldId))) {
      setEditing((e) => (e?.id === fieldId ? null : e));
    }
  }

  async function createPages(x: TypeView) {
    const title = (key: string, name: Record<string, string>) => ({
      en: t(key, { name: name.en ?? x.key, lng: 'en' }),
    });
    await store.applyOps(
      typePagesOps(
        x,
        { list: newId(), form: newId(), listNode: newId(), formNode: newId() },
        { list: x.body.pluralName, form: title('data.newPageTitle', x.body.name) },
        { list: registry.get('list')?.version ?? 1, form: registry.get('form')?.version ?? 1 },
        takenPageKeys,
        prefix,
      ),
    );
  }

  return (
    <div data-slot="schema-editor" className="grid gap-4 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={t('data.types')} data-slot="type-list" className="flex flex-col gap-1">
        <h2 className="m-0 text-base font-medium">{t('data.types')}</h2>
        <ul className="m-0 flex list-none flex-col gap-1 p-0">
          {types.map((x) => (
            <li key={x.id}>
              <Button
                type="button"
                size="sm"
                variant={x.id === typeId ? 'secondary' : 'ghost'}
                className="w-full justify-start"
                aria-current={x.id === typeId ? 'page' : undefined}
                data-type-key={x.key}
                onClick={() => {
                  setTypeId(x.id);
                  setAdding(false);
                  setEditing(null);
                  setCreating(false);
                }}
              >
                {nameOf(x)}
              </Button>
            </li>
          ))}
        </ul>
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-expanded={creating}
          onClick={() => setCreating(!creating)}
        >
          {t('data.newType')}
        </Button>
      </nav>

      <div className="flex min-w-0 flex-col gap-4">
        {creating ? (
          <TypeForm
            taken={takenTypeKeys}
            onSubmit={createType}
            onCancel={() => setCreating(false)}
          />
        ) : null}

        {!type ? (
          creating ? null : (
            <p className="text-sm text-muted-foreground">{t('data.choose')}</p>
          )
        ) : (
          <section data-slot="type-work" data-type-key={type.key} className="flex flex-col gap-3">
            <h2 className="m-0 text-lg font-semibold">{nameOf(type)}</h2>
            <p className="m-0 text-sm text-muted-foreground">
              {t('data.typeKey')}: <code data-slot="type-key">{type.key}</code>
            </p>

            <FieldStatuses key={`status:${type.id}`} typeId={type.id}>
              {(status) => (
                <div data-slot="field-scroll" className="min-w-0 overflow-x-auto">
                  <table data-slot="field-table" className="w-full text-sm">
                    <thead>
                      <tr className="text-start">
                        <th className="pe-3 text-start font-medium">{t('data.field.label')}</th>
                        <th className="pe-3 text-start font-medium">{t('data.field.key')}</th>
                        <th className="pe-3 text-start font-medium">{t('data.field.type')}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {type.fields.map((f) => {
                        const name = text(f.body.name, i18n.language) || f.key;
                        return (
                          <Fragment key={f.id}>
                            <tr
                              data-slot="field-row"
                              data-field-key={f.key}
                              className="border-t align-top"
                            >
                              <td className="py-1 pe-3">
                                {name}
                                {f.body.required ? <span aria-hidden="true"> *</span> : null}
                                <StatusLine name={name} fieldId={f.id} status={status} />
                                <ErrorList errors={problemsOf(f.id)} />
                              </td>
                              <td className="py-1 pe-3">
                                <code>{f.key}</code>
                              </td>
                              <td className="py-1 pe-3">{t(`data.type.${f.body.type}`)}</td>
                              <td className="py-1 text-end">
                                <div className="flex flex-wrap justify-end gap-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    data-field-edit=""
                                    aria-label={t('data.field.edit', { name })}
                                    aria-expanded={editing?.id === f.id}
                                    onClick={(e) => {
                                      opener.current = e.currentTarget;
                                      setEditing(editing?.id === f.id ? null : { id: f.id, name });
                                      setAdding(false);
                                    }}
                                  >
                                    {t('data.field.editShort')}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    aria-label={t('data.field.remove', { name })}
                                    disabled={store.saving}
                                    onClick={() => {
                                      if (window.confirm(t('data.field.confirmRemove', { name }))) {
                                        void removeField(type, f.id);
                                      }
                                    }}
                                  >
                                    {t('forms.removeShort')}
                                  </Button>
                                </div>
                              </td>
                            </tr>
                            {editing?.id === f.id ? (
                              <tr data-slot="field-edit-row">
                                <td colSpan={4} className="py-2 text-start">
                                  <FieldForm
                                    mode="edit"
                                    typeId={type.id}
                                    fieldId={f.id}
                                    initial={draftOf(f.key, f.body)}
                                    taken={new Set()}
                                    targets={types.map((x) => ({ id: x.id, name: nameOf(x) }))}
                                    busy={store.saving}
                                    onCancel={closeEditing}
                                    onSubmit={async (draft) => {
                                      const ok = await store.applyOps(
                                        updateFieldOps(type, f, draft),
                                      );
                                      if (ok) closeEditing();
                                      return ok;
                                    }}
                                  />
                                </td>
                              </tr>
                            ) : null}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </FieldStatuses>
            {editing && !type.fields.some((f) => f.id === editing.id) ? (
              <FieldGone
                name={editing.name}
                onClose={() => {
                  setEditing(null);
                  add.current?.focus();
                }}
              />
            ) : null}
            {type.fields.length === 0 ? (
              <p className="m-0 text-sm text-muted-foreground">{t('data.noFields')}</p>
            ) : null}

            {adding ? (
              <FieldForm
                mode="add"
                typeId={type.id}
                taken={new Set(type.fields.map((f) => f.key))}
                targets={types.map((x) => ({ id: x.id, name: nameOf(x) }))}
                busy={store.saving}
                onCancel={() => setAdding(false)}
                onSubmit={async (draft) => {
                  const ok = await store.applyOps(addFieldOps(type, newId(), draft, prefix));
                  if (ok) setAdding(false);
                  return ok;
                }}
              />
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button
                  ref={add}
                  type="button"
                  size="sm"
                  onClick={() => {
                    setAdding(true);
                    setEditing(null);
                  }}
                >
                  {t('data.field.add')}
                </Button>
                {editsPages ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={type.fields.length === 0}
                    onClick={() => void createPages(type)}
                  >
                    {t('data.createPages')}
                  </Button>
                ) : null}
              </div>
            )}
            {editsPages ? (
              <p className="m-0 text-xs text-muted-foreground">{t('data.createPagesHint')}</p>
            ) : null}
            <RulesEditor key={`rules:${type.id}`} type={type} />
          </section>
        )}
      </div>
    </div>
  );
}

/** One reading of the status for all rows of a type; mounted only while a type is open. */
function FieldStatuses({
  typeId,
  children,
}: {
  typeId: string;
  children(status: FormulaStatus): ReactNode;
}) {
  return children(useFormulaStatus(typeId));
}

/** The form of a field went away with the field, which somebody else removed. */
function FieldGone({ name, onClose }: { name: string; onClose(): void }) {
  const { t } = useTranslation(['builder', 'common']);
  const close = useRef<HTMLButtonElement>(null);
  // The focus was in the form; it stays where it is when the person was elsewhere.
  useEffect(() => {
    if (document.activeElement === document.body) close.current?.focus();
  }, []);
  return (
    <div data-slot="field-gone" className="flex flex-wrap items-center gap-2">
      <p role="alert" className="m-0 min-w-0 text-sm text-destructive">
        {t('data.field.gone', { name })}
      </p>
      <Button ref={close} type="button" size="sm" variant="outline" onClick={onClose}>
        {t('common:close')}
      </Button>
    </div>
  );
}

/** How far a stored calculation is, under the name of its field; nothing when it is ready. */
function StatusLine({
  name,
  fieldId,
  status,
}: {
  name: string;
  fieldId: string;
  status: FormulaStatus;
}) {
  const { t, i18n } = useTranslation('builder');
  const field: FieldStatus | undefined = status.fields.get(fieldId);
  if (!field || field.state === 'ready') return null;
  const number = new Intl.NumberFormat(i18n.language);
  const failed = field.state === 'failed';
  return (
    <div className="flex flex-col items-start gap-1">
      <p
        role="status"
        data-slot="field-status"
        data-state={field.state}
        className={`m-0 text-xs ${failed ? 'text-destructive' : 'text-muted-foreground'}`}
      >
        {failed
          ? t('data.status.failed', { code: field.error ?? '' })
          : field.total === null
            ? t('data.status.fillingOpen')
            : t('data.status.filling', {
                done: number.format(field.done),
                total: number.format(field.total),
              })}
      </p>
      {failed ? (
        <Button
          type="button"
          size="sm"
          className="h-auto min-h-8 py-1 text-start whitespace-normal"
          variant="outline"
          onClick={(e) => {
            // The button goes away with the failure; the focus must not go with it.
            const row = e.currentTarget.closest('tr');
            row?.querySelector<HTMLElement>('[data-field-edit]')?.focus();
            void status.retry(fieldId);
          }}
        >
          {t('data.status.retry', { name })}
        </Button>
      ) : null}
      {failed && status.refused?.fieldId === fieldId ? (
        <p role="alert" className="m-0 text-xs text-destructive">
          {status.refused.message}
        </p>
      ) : null}
    </div>
  );
}

function TypeForm({
  taken,
  onSubmit,
  onCancel,
}: {
  taken: ReadonlySet<string>;
  onSubmit(input: {
    shortKey: string;
    name: Record<string, string>;
    pluralName: Record<string, string>;
  }): Promise<boolean>;
  onCancel(): void;
}) {
  const { t } = useTranslation('builder');
  const base = useId();
  const [name, setName] = useState<Record<string, string>>({ en: '' });
  const [pluralName, setPluralName] = useState<Record<string, string>>({ en: '' });
  const [shortKey, setShortKey] = useState('');
  const [keyTouched, setKeyTouched] = useState(false);
  const prefix = useKeyPrefix();
  const issue = keyIssue(shortKey, taken, prefix);
  const valid = textValid(name) && textValid(pluralName) && !issue;
  return (
    <section data-slot="type-form" className="flex flex-col gap-3 rounded-md border p-3">
      <h3 className="m-0 text-base font-medium">{t('data.newType')}</h3>
      <LocalizedTextEditor
        label={t('data.type_.name')}
        value={name}
        onChange={(next) => {
          setName(next);
          if (!keyTouched) setShortKey(slug(next.en ?? ''));
        }}
      />
      <LocalizedTextEditor
        label={t('data.type_.pluralName')}
        value={pluralName}
        onChange={setPluralName}
      />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${base}-key`}>{t('data.type_.key')}</Label>
        <div className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground" aria-hidden="true">
            {fullKey('', prefix)}
          </span>
          <Input
            id={`${base}-key`}
            value={shortKey}
            aria-invalid={Boolean(issue) || undefined}
            onChange={(e) => {
              setKeyTouched(true);
              setShortKey(e.target.value);
            }}
          />
        </div>
        <p className="m-0 text-xs text-muted-foreground">{t('data.keyHint')}</p>
        <ErrorList errors={issue && shortKey !== '' ? [t(`data.issue.${issue}`)] : []} />
      </div>
      <p className="m-0 text-xs text-muted-foreground">{t('data.storageHint')}</p>
      <div className="flex gap-2">
        <Button
          type="button"
          size="sm"
          disabled={!valid}
          onClick={() => void onSubmit({ shortKey, name, pluralName })}
        >
          {t('data.createType')}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={onCancel}>
          {t('data.cancel')}
        </Button>
      </div>
    </section>
  );
}
