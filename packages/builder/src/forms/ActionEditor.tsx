// The action editor: one of the actions of `@erp/config` with its parameters (`runWorkflow` is
// offered only where a workflow can be run). The values the action hands on are operands: a
// value, a page variable or a field of the event.
import type { Action } from '@erp/config';
import { useTranslation } from '@erp/i18n';
import type { Operand } from '@erp/records/expr';
import { Input } from '@erp/ui';
import {
  firstRunAction,
  RunWorkflowFields,
  useOfferedWorkflows,
} from '../workflow-editor/RunWorkflowFields.tsx';
import { TypeScopeProvider, useEventScope, useLookups } from './context.tsx';
import { OperandEditor, type OperandKindOption } from './OperandEditor.tsx';
import { ErrorList, Group, Row, SmallButton, selectClass } from './parts.tsx';
import { FieldPicker, PagePicker, RecordTypePicker } from './pickers.tsx';

export const ACTION_DOS = [
  'openPage',
  'openDrawer',
  'openModal',
  'createRecord',
  'updateRecord',
  'setVariable',
  'runWorkflow',
] as const satisfies readonly Action['do'][];

type OperandMap = Record<string, Operand>;
const emptyOperand = (): Operand => ({ value: '' });

/** What a newly chosen action starts with. */
export function newAction(kind: Action['do']): Action {
  switch (kind) {
    case 'openPage':
    case 'openDrawer':
    case 'openModal':
      return { do: kind, pageId: '' };
    case 'createRecord':
      return { do: 'createRecord', typeId: '', values: {} };
    case 'updateRecord':
      return { do: 'updateRecord', typeId: '', id: emptyOperand(), values: {} };
    case 'setVariable':
      return { do: 'setVariable', name: '', value: emptyOperand() };
    case 'runWorkflow':
      return { do: 'runWorkflow', workflowId: '' };
  }
}

/** Rows of name (or field) and operand: the `params` of a page or a block and the `values` of a record. */
export function OperandMap({
  label,
  value,
  onChange,
  keys,
  typeId,
  kinds,
  errors = [],
}: {
  label: string;
  value: OperandMap;
  onChange(value: OperandMap): void;
  /** `name`: the key is typed; `field`: the key is a field of the record type. */
  keys: 'name' | 'field';
  typeId?: string;
  /** The kinds of operand a value may be; every kind when it is left out. */
  kinds?: readonly OperandKindOption[];
  errors?: readonly string[];
}) {
  const { t } = useTranslation('builder');
  const { recordTypes } = useLookups();
  const entries = Object.entries(value);
  const rebuild = (next: Array<[string, Operand]>) => onChange(Object.fromEntries(next));
  const type = recordTypes.find((r) => r.id === typeId);
  const nextKey = (): string | undefined => {
    if (keys === 'field') return type?.fields.find((f) => !(f.id in value))?.id;
    let n = entries.length + 1;
    while (`param${n}` in value) n++;
    return `param${n}`;
  };
  return (
    <Group label={label} errors={errors}>
      {entries.map(([key, operand], i) => (
        // By place: with its name as the key a row would be drawn anew at each letter of the name,
        // and the focus lost. A row keeps nothing of its own.
        <div key={`row-${i + 1}`} data-slot="operand-row" className="flex items-start gap-2">
          <div className="w-48 shrink-0">
            {keys === 'field' ? (
              <FieldPicker
                typeId={typeId}
                value={key}
                label={t('forms.action.field')}
                exclude={Object.keys(value)}
                onChange={(v) => {
                  if (v && !(v in value)) rebuild(entries.map((e, j) => (j === i ? [v, e[1]] : e)));
                }}
              />
            ) : (
              <Input
                aria-label={t('forms.action.paramName')}
                value={key}
                onChange={(e) => {
                  const name = e.target.value;
                  if (name !== '' && !(name in value) && name !== key) {
                    rebuild(entries.map((en, j) => (j === i ? [name, en[1]] : en)));
                  }
                }}
              />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <OperandEditor
              value={operand as Record<string, unknown>}
              label={key}
              {...(kinds ? { kinds } : {})}
              onChange={(o) => rebuild(entries.map((e, j) => (j === i ? [e[0], o as Operand] : e)))}
            />
          </div>
          <SmallButton
            label={t('forms.remove', { n: i + 1 })}
            onClick={() => rebuild(entries.filter((_, j) => j !== i))}
          >
            {t('forms.removeShort')}
          </SmallButton>
        </div>
      ))}
      <div>
        <SmallButton
          label={t('forms.add')}
          disabled={nextKey() === undefined}
          onClick={() => {
            const key = nextKey();
            if (key !== undefined) rebuild([...entries, [key, emptyOperand()]]);
          }}
        >
          {t('forms.add')}
        </SmallButton>
      </div>
    </Group>
  );
}

export interface ActionEditorProps {
  value: Action | undefined;
  onChange(value: Action): void;
  label?: string | undefined;
  errors?: readonly string[];
}

export function ActionEditor({ value, onChange, label, errors = [] }: ActionEditorProps) {
  const { t } = useTranslation('builder');
  const action = value ?? newAction('openPage');
  const offered = useOfferedWorkflows();
  const scope = useEventScope();
  return (
    <fieldset
      data-slot="action-editor"
      aria-label={label}
      className="m-0 min-w-0 border-0 p-0 flex flex-col gap-2"
    >
      <Row label={t('forms.action.do')} errors={[]}>
        <select
          aria-label={t('forms.action.do')}
          className={selectClass}
          value={action.do}
          onChange={(e) => {
            const kind = e.target.value as Action['do'];
            onChange(kind === 'runWorkflow' ? firstRunAction(offered, scope) : newAction(kind));
          }}
        >
          {ACTION_DOS.filter(
            (d) => d !== 'runWorkflow' || d === action.do || offered.length > 0,
          ).map((d) => (
            <option key={d} value={d}>
              {t(`forms.action.${d}`)}
            </option>
          ))}
        </select>
      </Row>
      {action.do === 'openPage' || action.do === 'openDrawer' || action.do === 'openModal' ? (
        <>
          <Row label={t('forms.action.page')} errors={[]}>
            <PagePicker
              label={t('forms.action.page')}
              value={action.pageId === '' ? undefined : action.pageId}
              onChange={(pageId) => onChange({ ...action, pageId: pageId ?? '' })}
            />
          </Row>
          <OperandMap
            label={t('forms.action.params')}
            keys="name"
            value={action.params ?? {}}
            onChange={(params) => {
              const { params: _old, ...rest } = action;
              onChange(Object.keys(params).length > 0 ? { ...rest, params } : rest);
            }}
          />
        </>
      ) : null}
      {action.do === 'createRecord' || action.do === 'updateRecord' ? (
        <TypeScopeProvider value={action.typeId}>
          <Row label={t('forms.action.recordType')} errors={[]}>
            <RecordTypePicker
              label={t('forms.action.recordType')}
              value={action.typeId === '' ? undefined : action.typeId}
              onChange={(typeId) => onChange({ ...action, typeId: typeId ?? '', values: {} })}
            />
          </Row>
          {action.do === 'updateRecord' ? (
            <Row label={t('forms.action.recordId')} errors={[]}>
              <OperandEditor
                label={t('forms.action.recordId')}
                value={action.id as Record<string, unknown>}
                onChange={(id) => onChange({ ...action, id: id as Operand })}
              />
            </Row>
          ) : null}
          <OperandMap
            label={t('forms.action.values')}
            keys="field"
            typeId={action.typeId}
            value={action.values}
            onChange={(values) => onChange({ ...action, values })}
          />
        </TypeScopeProvider>
      ) : null}
      {action.do === 'setVariable' ? (
        <>
          <Row label={t('forms.action.variable')} errors={[]}>
            <Input
              aria-label={t('forms.action.variable')}
              value={action.name}
              onChange={(e) => onChange({ ...action, name: e.target.value })}
            />
          </Row>
          <Row label={t('forms.action.newValue')} errors={[]}>
            <OperandEditor
              label={t('forms.action.newValue')}
              value={action.value as Record<string, unknown>}
              onChange={(v) => onChange({ ...action, value: v as Operand })}
            />
          </Row>
        </>
      ) : null}
      {action.do === 'runWorkflow' ? (
        <RunWorkflowFields value={action} onChange={onChange} />
      ) : null}
      <ErrorList errors={errors} />
    </fieldset>
  );
}
