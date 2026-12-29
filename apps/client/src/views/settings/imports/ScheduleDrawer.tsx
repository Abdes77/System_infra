// The drawer that adds and edits a scheduled import, with a preview of its rows
// (autobuild/SPEC.md QU06.15, QU06.16). The form's rules are `schedule-form.ts`. A save that meets a newer version
// reads the schedule again, keeps what was typed and sends the new version with the next save.
import { OperationInputs } from '@erp/builder/operation-inputs';
import { DATA_SOURCE_PATH_MAX } from '@erp/config';
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@erp/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { api, errorCode, limitsRefusalOf, limitsTextKey, queryClient } from '../../../api';
import { SELECT_CLASS } from '../parts/controls';
import { FormDrawer } from '../parts/FormDrawer';
import { conflictReason, issuesOf } from '../parts/problem';
import { useReturnFocus } from '../parts/return-focus';
import { Mapping } from './Mapping';
import { type Preview, PreviewRows } from './PreviewRows';
import { connectionsQuery, SCHEDULES_KEY, type Schedule, schedulesQuery } from './queries';
import { reasonOf } from './reasons';
import {
  definitionOf,
  emptyForm,
  type Form,
  formOf,
  type Group,
  hasErrors,
  matchChoices,
  type Placed,
  placeIssues,
  rebase,
  rowOf,
  rowOperations,
  same,
  sameForm,
  scheduleDefinitionOf,
  scheduleOf,
  shownValues,
  storedDefinition,
  withConnection,
  withOperation,
  withRows,
  withValues,
} from './schedule-form';
import { type ReaderConfig, unseenOf } from './unseen';
import { When } from './When';
import { scheduleWords } from './words';

const typesQuery = () => ({
  queryKey: ['connections', 'types'] as const,
  queryFn: () => api.connections.types(),
  retry: false,
});

const ERROR = 'm-0 text-[13px] text-destructive';
const HINT = 'm-0 text-[13px] text-muted-foreground';

/** What a refusal that names no field says. */
function problemKey(error: unknown): string {
  if (conflictReason(error) === 'connection') return 'imports:editor.connectionChanged';
  const code = errorCode(error);
  if (code === 'NOT_FOUND') return 'imports:errors.notFound';
  if (code === 'FORBIDDEN') return 'imports:errors.forbidden';
  if (code === 'TENANT_READ_ONLY') return 'billing:readOnly.refused';
  const limit = limitsRefusalOf(error);
  return limit ? limitsTextKey(limit) : 'imports:errors.general';
}

/** What a save sends, and the entries of the form it was made of. */
type Sent = { value: ReturnType<typeof scheduleDefinitionOf>['value']; rows: Form['rows'] };

type Refused = Omit<Placed, 'reason'>;
const NOTHING: Refused = { errors: {}, inputs: {}, general: [] };

/** What one preview gave, and what was asked for. */
type Shown = { asked: string } & ({ preview: Preview; typeId: string } | { reason: string[] });

export interface ScheduleDrawerProps {
  open: boolean;
  /** The schedule to edit as the list holds it at the opening; null adds one. */
  schedule: Schedule | null;
  config: ReaderConfig;
  /** The reader's user id. */
  me: string;
  /** Whether the workspace has connections (`connectors.core`). */
  connectors: boolean;
  onClose: () => void;
  /** `how`: what happened, a key of `imports:editor.saved`. */
  onSaved: (name: string, how: 'added' | 'saved' | 'unchanged') => void;
}

export function ScheduleDrawer({
  open,
  schedule,
  config,
  me,
  connectors,
  onClose,
  onSaved,
}: ScheduleDrawerProps) {
  const { t, i18n } = useTranslation(['imports', 'datasources', 'billing', 'limits']);
  const lang = i18n.language;
  const ids = useId();
  // The stored schedule the form compares against, as read at the opening or after a conflict.
  const [stored, setStored] = useState(schedule);
  const [initial, setInitial] = useState<Form>(() =>
    schedule
      ? formOf(schedule, newId)
      : emptyForm(Intl.DateTimeFormat().resolvedOptions().timeZone, newId()),
  );
  const [form, setForm] = useState(initial);
  // The id a new schedule is created with: the same again after a lost answer.
  const [createId] = useState(() => newId());
  const [refused, setRefused] = useState<Refused>(NOTHING);
  const [differs, setDiffers] = useState<Group[]>([]);
  /** Counts the refusals: after each the first field with an issue gets the focus. */
  const [refusals, setRefusals] = useState(0);
  const [shown, setShown] = useState<Shown | null>(null);
  /** What the preview that is under way was asked for. */
  const [asking, setAsking] = useState<string | null>(null);
  /** The type chosen while the mapping is not empty. */
  const [newType, setNewType] = useState<string | null>(null);
  const [typeAsked, setTypeAsked] = useState(false);
  const typeFocus = useReturnFocus();
  const body = useRef<HTMLDivElement>(null);

  const connections = useQuery({ ...connectionsQuery(), enabled: open && connectors }, queryClient);
  const types = useQuery({ ...typesQuery(), enabled: open && connectors }, queryClient);
  const list = connections.data?.items;
  const connectorTypes = types.data?.types;
  const typeOf = (connectionId: string) => {
    const connector = list?.find((c) => c.id === connectionId)?.connector;
    return connectorTypes?.find((x) => x.key === connector);
  };
  const connectorType = typeOf(form.connectionId);
  const operations = rowOperations(connectorType);
  const operation = operations.find((o) => o.key === form.operation);
  const fields = operation?.input;
  const ready = list !== undefined && connectorTypes !== undefined;

  // The sent definition of the form as it is now; a preview belongs to one.
  const current = JSON.stringify(definitionOf(form, stored, fields).value);
  const latest = useRef(current);
  latest.current = current;

  useEffect(() => {
    if (refusals === 0) return;
    body.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-invalid]')?.focus();
  }, [refusals]);

  const blind = stored !== null && unseenOf(stored, config).any;
  const dirty = !sameForm(form, initial);

  function change(next: Form, places: string[] = []) {
    setForm(next);
    if (places.length === 0) return;
    setRefused((r) => ({
      ...r,
      inputs: places.includes('input') ? {} : r.inputs,
      errors: Object.fromEntries(Object.entries(r.errors).filter(([k]) => !places.includes(k))),
    }));
  }
  function refuse(next: Partial<Refused>) {
    setRefused({ ...NOTHING, ...next });
    setRefusals((n) => n + 1);
  }

  const save = useMutation(
    {
      mutationFn: async ({ value: sent }: Sent) =>
        stored
          ? api.importSchedules.update({ ...sent, id: stored.id, expectedVersion: stored.version })
          : api.importSchedules.create({ ...sent, id: createId }),
      onSuccess: async (_answer, { value: sent }) => {
        await queryClient.invalidateQueries({ queryKey: SCHEDULES_KEY, exact: true });
        onSaved(sent.name, stored ? 'saved' : 'added');
      },
      onError: async (error, { value: sent, rows }) => {
        const conflict = conflictReason(error);
        if (conflict !== 'version' && conflict !== 'id_taken') {
          const issues = issuesOf(error);
          if (issues.length === 0) refuse({ general: [problemKey(error)] });
          else {
            const { reason, ...placed } = placeIssues(issues, rows);
            refuse({
              ...placed,
              general: reason ? [...placed.general, reasonOf(reason).text] : placed.general,
            });
          }
          return;
        }
        let item: Schedule | undefined;
        try {
          const listed = await queryClient.fetchQuery({ ...schedulesQuery(), staleTime: 0 });
          item = listed.items.find((s) => s.id === (stored?.id ?? createId));
        } catch {
          refuse({ general: ['imports:errors.general'] });
          return;
        }
        if (!item) {
          refuse({ general: [stored ? 'imports:errors.notFound' : 'imports:errors.general'] });
          return;
        }
        const now = formOf(item, newId);
        if (conflict === 'id_taken') {
          // Saved by the attempt whose answer was lost; what was typed since is not.
          if (same(sent, storedDefinition(item))) {
            onSaved(item.name, 'added');
            return;
          }
          setStored(item);
          setInitial(now);
          refuse({ general: ['imports:editor.savedEarlier'] });
          return;
        }
        const inputsChanged = stored !== null && !same(stored.input, item.input);
        const next = rebase(form, initial, now, inputsChanged);
        setStored(item);
        setInitial(now);
        setForm(next.form);
        setDiffers(next.differs);
        refuse({ general: ['imports:editor.changed'] });
      },
    },
    queryClient,
  );

  function submit() {
    if (!ready || blind || save.isPending) return;
    // Nothing was changed: nothing is written, and nobody becomes the owner by it.
    if (stored && !dirty) {
      onSaved(stored.name, 'unchanged');
      return;
    }
    const built = scheduleDefinitionOf(form, stored, fields);
    if (hasErrors(built)) {
      refuse({ errors: built.errors, inputs: built.inputs });
      return;
    }
    setRefused(NOTHING);
    save.mutate({ value: built.value, rows: form.rows });
  }

  async function preview() {
    if (asking === current) return;
    const built = definitionOf(form, stored, fields);
    if (hasErrors(built)) {
      refuse({ errors: built.errors, inputs: built.inputs });
      return;
    }
    const asked = current;
    const { rows } = form;
    setRefused(NOTHING);
    setShown(null);
    setAsking(asked);
    let result: Shown | null = null;
    let placed: Placed | null = null;
    try {
      const answer = await api.importSchedules.preview(built.value);
      result = { asked, preview: answer, typeId: built.value.typeId };
    } catch (error) {
      const issues = issuesOf(error);
      if (issues.length === 0) result = { asked, reason: [problemKey(error)] };
      else {
        placed = placeIssues(issues, rows);
        const reason = placed.reason ? reasonOf(placed.reason) : null;
        const said = [...(reason ? [reason.text, reason.next] : []), ...placed.general];
        if (said.length > 0) result = { asked, reason: said };
      }
    }
    setAsking((a) => (a === asked ? null : a));
    // The form is another one by now: this answer says nothing about it.
    if (latest.current !== asked) return;
    setShown(result);
    if (placed) refuse({ errors: placed.errors, inputs: placed.inputs });
  }

  const recordType = config.recordTypes.find((x) => x.id === form.typeId);
  const creatable = config.recordTypes.filter((x) => x.access.create.allow);
  const matches = matchChoices(recordType, form.rows);
  const errorAt = (place: string) => refused.errors[place];

  const control = (place: string, hint?: string) => {
    const error = errorAt(place);
    const id = `${ids}-${place}`;
    const described = [error ? `${id}-error` : '', hint ? `${id}-hint` : ''].join(' ').trim();
    return {
      id,
      name: place,
      'aria-invalid': error ? true : undefined,
      'aria-describedby': described || undefined,
    } as const;
  };
  const storedForm = initial;
  const storedLine = (group: Group, value: string) =>
    differs.includes(group) ? (
      <p data-stored={group} className={HINT}>
        {t('editor.stored', { value })}
      </p>
    ) : null;
  const box = (
    place: string,
    label: string,
    child: ReactNode,
    hint?: string,
    after?: ReactNode,
  ) => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={`${ids}-${place}`}>{label}</Label>
      {child}
      {hint ? (
        <p id={`${ids}-${place}-hint`} className={HINT}>
          {hint}
        </p>
      ) : null}
      {errorAt(place) ? (
        <p id={`${ids}-${place}-error`} role="alert" className={ERROR}>
          {t(errorAt(place) as string)}
        </p>
      ) : null}
      {after}
    </div>
  );

  const connectionName = (id: string) => list?.find((c) => c.id === id)?.name ?? t('aConnection');
  const typeName = (id: string) => {
    const found = config.recordTypes.find((x) => x.id === id);
    return found ? text(found.name, lang) : t('unseenType');
  };
  const storedSource = () => {
    const name = connectionName(storedForm.connectionId);
    const call = typeOf(storedForm.connectionId)?.operations.find(
      (o) => o.key === storedForm.operation,
    );
    const input = JSON.stringify(stored?.input ?? {});
    return `${name}, ${call ? t(call.labelKey) : t('editor.operationGone')}, ${input}`;
  };
  const storedTarget = () => {
    const known = config.recordTypes.find((x) => x.id === storedForm.typeId);
    const fieldName = (target: string) => {
      const found = known?.fields.find((f) => f.id === target.split(':')[0]);
      if (!found) return t('unseenField');
      const name = text(found.name, lang);
      return target.includes(':') ? t('currencyOf', { field: name }) : name;
    };
    const mapped = storedForm.rows.map((r) => `${r.from} → ${fieldName(r.target)}`).join(', ');
    const by = storedForm.matchFieldId
      ? `; ${t('editor.updateBy', { field: fieldName(storedForm.matchFieldId) })}`
      : '';
    return `${typeName(storedForm.typeId)}: ${mapped}${by}`;
  };
  const storedWhen = () => {
    const at = scheduleOf(storedForm);
    return at ? scheduleWords(at, t, lang) : '';
  };

  const failed = (connections.isError && !list) || (types.isError && !connectorTypes);
  const source = () => {
    if (!ready) {
      if (failed) {
        return (
          <div className="flex flex-col items-start gap-2">
            <Alert variant="destructive">
              <AlertDescription>{t('editor.loadFailed')}</AlertDescription>
            </Alert>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void connections.refetch();
                void types.refetch();
              }}
            >
              {t('common:tryAgain')}
            </Button>
          </div>
        );
      }
      return (
        <p role="status" className={HINT}>
          {t('editor.loading')}
        </p>
      );
    }
    const unknownConnection =
      form.connectionId !== '' && !list.some((c) => c.id === form.connectionId);
    const unknownOperation = form.operation !== '' && !operation;
    return (
      <>
        {box(
          'connectionId',
          t('editor.connection'),
          <select
            {...control('connectionId')}
            className={SELECT_CLASS}
            value={form.connectionId}
            onChange={(e) =>
              change(
                withConnection(form, e.target.value, stored, connectorType, typeOf(e.target.value)),
                ['connectionId', 'operation', 'input'],
              )
            }
          >
            <option value="">{t('editor.choose')}</option>
            {unknownConnection ? (
              <option value={form.connectionId}>{t('editor.connectionGone')}</option>
            ) : null}
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>,
          list.length === 0 ? t('editor.noConnections') : undefined,
          storedLine('source', differs.includes('source') ? storedSource() : ''),
        )}
        {box(
          'operation',
          t('editor.operation'),
          <select
            {...control('operation')}
            className={SELECT_CLASS}
            value={form.operation}
            onChange={(e) =>
              change(withOperation(form, e.target.value, stored, fields), ['operation', 'input'])
            }
          >
            <option value="">{t('editor.choose')}</option>
            {unknownOperation ? (
              <option value={form.operation}>{t('editor.operationGone')}</option>
            ) : null}
            {operations.map((o) => (
              <option key={o.key} value={o.key}>
                {t(o.labelKey)}
              </option>
            ))}
          </select>,
        )}
        {fields && fields.length > 0 ? (
          <div
            className="flex flex-col gap-1.5"
            {...(errorAt('input') ? { 'data-invalid': true, tabIndex: -1 } : {})}
          >
            <OperationInputs
              fields={fields}
              value={shownValues(form, stored, fields)}
              issues={refused.inputs}
              onChange={(values) => change(withValues(form, stored, fields, values), ['input'])}
            />
          </div>
        ) : null}
        {errorAt('input') ? (
          <p role="alert" className={ERROR}>
            {t(errorAt('input') as string)}
          </p>
        ) : null}
      </>
    );
  };

  const problems = [...refused.general.map((key) => t(key))];
  const reason = !connectors
    ? t('editor.noConnectors')
    : blind
      ? t('editor.unseen')
      : t(failed ? 'editor.loadFailed' : 'editor.loading');
  const outdated = shown !== null && shown.asked !== current;
  const previewing = asking === current;

  return (
    <>
      <FormDrawer
        open={open}
        title={stored ? t('editor.editTitle', { name: stored.name }) : t('editor.addTitle')}
        dirty={dirty}
        saving={save.isPending}
        canSave={connectors && !blind && ready}
        noSave={!connectors || blind}
        cannotSaveReason={reason}
        problem={
          problems.length > 0
            ? problems.map((line) => (
                <span key={line} className="block">
                  {line}
                </span>
              ))
            : undefined
        }
        onSubmit={submit}
        onClose={onClose}
      >
        {connectors ? (
          <div ref={body} className="flex min-w-0 flex-col gap-4">
            {box(
              'name',
              t('editor.name'),
              <Input
                {...control('name')}
                maxLength={100}
                autoComplete="off"
                value={form.name}
                onChange={(e) => change({ ...form, name: e.target.value }, ['name'])}
              />,
              undefined,
              storedLine('name', storedForm.name),
            )}
            {source()}
            {box(
              'format',
              t('editor.format'),
              <select
                {...control(form.format === 'csv' ? 'rows' : 'format')}
                id={`${ids}-format`}
                className={SELECT_CLASS}
                value={form.format}
                onChange={(e) =>
                  change({ ...form, format: e.target.value === 'csv' ? 'csv' : 'json' }, ['rows'])
                }
              >
                <option value="json">{t('editor.formatOption.json')}</option>
                <option value="csv">{t('editor.formatOption.csv')}</option>
              </select>,
              undefined,
              storedLine(
                'answer',
                `${t(`editor.formatOption.${storedForm.format}`)} ${storedForm.pointer}`,
              ),
            )}
            {form.format === 'json' ? (
              box(
                'rows',
                t('editor.pointer'),
                <Input
                  {...control('rows', 'hint')}
                  maxLength={DATA_SOURCE_PATH_MAX}
                  dir="ltr"
                  autoComplete="off"
                  spellCheck={false}
                  value={form.pointer}
                  onChange={(e) => change({ ...form, pointer: e.target.value }, ['rows'])}
                />,
                t('editor.pointerHint'),
              )
            ) : errorAt('rows') ? (
              <p id={`${ids}-rows-error`} role="alert" className={ERROR}>
                {t(errorAt('rows') as string)}
              </p>
            ) : null}
            {box(
              'typeId',
              t('editor.type'),
              <select
                {...control('typeId')}
                className={SELECT_CLASS}
                value={form.typeId}
                onChange={(e) => {
                  const typeId = e.target.value;
                  if (form.rows.some((r) => r.from !== '' || r.target !== '')) {
                    setNewType(typeId);
                    setTypeAsked(true);
                  } else change({ ...form, typeId, matchFieldId: '' }, ['typeId']);
                }}
              >
                <option value="">{t('editor.choose')}</option>
                {form.typeId !== '' && !creatable.some((x) => x.id === form.typeId) ? (
                  <option value={form.typeId}>{typeName(form.typeId)}</option>
                ) : null}
                {creatable.map((x) => (
                  <option key={x.id} value={x.id}>
                    {text(x.name, lang)}
                  </option>
                ))}
              </select>,
              creatable.length === 0 ? t('editor.noTypes') : undefined,
              storedLine('target', differs.includes('target') ? storedTarget() : ''),
            )}
            <Mapping
              type={recordType}
              rows={form.rows}
              csv={form.format === 'csv'}
              errors={refused.errors}
              onChange={(rows, places) => change(withRows(form, rows), [...places, 'matchFieldId'])}
            />
            {box(
              'matchFieldId',
              t('editor.match'),
              <select
                {...control('matchFieldId', 'hint')}
                className={SELECT_CLASS}
                value={form.matchFieldId}
                onChange={(e) =>
                  change({ ...form, matchFieldId: e.target.value }, ['matchFieldId'])
                }
              >
                <option value="">{t('editor.everyRowCreates')}</option>
                {form.matchFieldId !== '' && !matches.some((f) => f.id === form.matchFieldId) ? (
                  <option value={form.matchFieldId}>
                    {(() => {
                      const found = recordType?.fields.find((f) => f.id === form.matchFieldId);
                      return t('editor.updateBy', {
                        field: found ? text(found.name, lang) : t('unseenField'),
                      });
                    })()}
                  </option>
                ) : null}
                {matches.map((f) => (
                  <option key={f.id} value={f.id}>
                    {t('editor.updateBy', { field: text(f.name, lang) })}
                  </option>
                ))}
              </select>,
              matches.length === 0 ? t('editor.noMatch') : t('editor.matchHint'),
            )}
            <When
              form={form}
              error={errorAt('schedule')}
              onChange={(patch) => change({ ...form, ...patch }, ['schedule'])}
            />
            {storedLine('when', differs.includes('when') ? storedWhen() : '')}
            <section data-slot="import-preview" className="flex flex-col items-start gap-2">
              <Button
                type="button"
                variant="outline"
                aria-disabled={previewing || !ready || undefined}
                aria-describedby={`${ids}-preview-hint`}
                className="aria-disabled:opacity-50"
                onClick={() => {
                  if (ready) void preview();
                }}
              >
                {t('editor.preview')}
              </Button>
              <p id={`${ids}-preview-hint`} className={HINT}>
                {t('editor.previewHint')}
              </p>
              <p role="status" className={previewing ? HINT : 'sr-only'}>
                {previewing ? t('editor.previewing') : ''}
              </p>
              {outdated ? (
                <p data-slot="preview-old" className={HINT}>
                  {t('editor.previewOld')}
                </p>
              ) : null}
              {shown && 'reason' in shown ? (
                <Alert variant="destructive">
                  <AlertDescription>
                    {shown.reason.map((key) => (
                      <span key={key} className="block">
                        {t(key)}
                      </span>
                    ))}
                  </AlertDescription>
                </Alert>
              ) : null}
              {shown && 'preview' in shown ? (
                <div className="w-full min-w-0">
                  <PreviewRows
                    preview={shown.preview}
                    type={config.recordTypes.find((x) => x.id === shown.typeId)}
                  />
                </div>
              ) : null}
            </section>
            {stored && stored.ownerUserId !== me ? (
              <p data-slot="owner-note" className="m-0 text-sm">
                {t('editor.becomeOwner')}
              </p>
            ) : null}
          </div>
        ) : (
          <p className="m-0 text-sm">{t('editor.noConnectors')}</p>
        )}
      </FormDrawer>
      <Dialog open={open && typeAsked} onOpenChange={setTypeAsked}>
        <DialogContent closeLabel={t('common:close')} className="bg-card" {...typeFocus}>
          <DialogHeader>
            <DialogTitle>{t('editor.changeType.title')}</DialogTitle>
            <DialogDescription>{t('editor.changeType.text')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setTypeAsked(false)}>
              {t('common:cancel')}
            </Button>
            <Button
              type="button"
              onClick={() => {
                change(
                  { ...form, typeId: newType ?? '', rows: [rowOf(newId())], matchFieldId: '' },
                  [
                    'typeId',
                    'matchFieldId',
                    ...Object.keys(refused.errors).filter((k) => k.startsWith('mapping.')),
                  ],
                );
                setTypeAsked(false);
              }}
            >
              {t('editor.changeType.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
