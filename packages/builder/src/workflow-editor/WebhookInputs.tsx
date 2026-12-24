// The values an incoming call sends in: a name and a type each, 20 at most.
import { useTranslation } from '@erp/i18n';
import { Input } from '@erp/ui';
import { type Trigger, WORKFLOW_LIMITS } from '@erp/workflow';
import { useId } from 'react';
import { ListEditor } from '../forms/ListEditor.tsx';
import { ErrorList, selectClass } from '../forms/parts.tsx';

export type WebhookTrigger = Extract<Trigger, { kind: 'webhook' }>;
type WebhookInput = WebhookTrigger['inputs'][number];

const TYPES: readonly WebhookInput['type'][] = ['text', 'number', 'boolean', 'date'];

export interface WebhookInputsProps {
  value: WebhookTrigger;
  onChange(value: WebhookTrigger): void;
  /** The problems of the list itself. */
  errors: readonly string[];
  /** The problems of one input's name. */
  nameErrors(index: number): readonly string[];
}

export function WebhookInputs({ value, onChange, errors, nameErrors }: WebhookInputsProps) {
  const { t } = useTranslation('workflowEditor');
  return (
    <div data-slot="webhook-inputs" className="flex min-w-0 flex-col gap-2">
      <ListEditor<WebhookInput>
        label={t('trigger.inputs')}
        items={value.inputs}
        max={WORKFLOW_LIMITS.webhookInputs}
        errors={errors}
        onChange={(inputs) => onChange({ ...value, inputs })}
        makeItem={() => ({ name: '', type: 'text' })}
        renderItem={(item, index, onItem) => (
          <InputRow item={item} index={index} errors={nameErrors(index)} onChange={onItem} />
        )}
      />
      <p className="m-0 text-sm text-muted-foreground">{t('trigger.inputsHint')}</p>
      <p className="m-0 text-sm">{t('trigger.address')}</p>
    </div>
  );
}

function InputRow({
  item,
  index,
  errors,
  onChange,
}: {
  item: WebhookInput;
  index: number;
  errors: readonly string[];
  onChange(item: WebhookInput): void;
}) {
  const { t } = useTranslation('workflowEditor');
  const errorId = useId();
  const n = index + 1;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Input
        dir="ltr"
        autoComplete="off"
        spellCheck={false}
        maxLength={40}
        aria-label={t('trigger.inputName', { n })}
        aria-invalid={errors.length > 0 || undefined}
        aria-describedby={errors.length > 0 ? errorId : undefined}
        value={item.name}
        onChange={(e) => onChange({ ...item, name: e.target.value })}
      />
      <select
        className={selectClass}
        aria-label={t('trigger.inputType', { n })}
        value={item.type}
        onChange={(e) => onChange({ ...item, type: e.target.value as WebhookInput['type'] })}
      >
        {TYPES.map((type) => (
          <option key={type} value={type}>
            {t(`trigger.type.${type}`)}
          </option>
        ))}
      </select>
      <ErrorList id={errorId} errors={errors} />
    </div>
  );
}
