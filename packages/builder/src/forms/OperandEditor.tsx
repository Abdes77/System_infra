// The operand editor: a value or a page variable (or a field of the event), one at a time. The
// same editor serves the `operand` hint of the settings form, where the kinds are the branches of
// the schema's union with their own labels, and the parameters of an action.
import { useTranslation } from '@erp/i18n';
import { cn, Input, Switch } from '@erp/ui';
import { useId } from 'react';
import { ErrorList, selectClass } from './parts.tsx';

export type LiteralKind = 'text' | 'number' | 'boolean' | 'money' | 'date';
/** What is offered when nothing is said; `date` (a day as `YYYY-MM-DD`) only when it is named. */
export const LITERAL_KINDS: readonly LiteralKind[] = ['text', 'number', 'boolean', 'money'];

export type LiteralValue = string | number | boolean | { amount: number; currency: string } | null;

function kindOf(value: unknown, allowed: readonly LiteralKind[]): LiteralKind {
  const own: LiteralKind | undefined =
    typeof value === 'string'
      ? 'text'
      : typeof value === 'number'
        ? 'number'
        : typeof value === 'boolean'
          ? 'boolean'
          : typeof value === 'object' && value !== null
            ? 'money'
            : undefined;
  return own && allowed.includes(own) ? own : (allowed[0] ?? 'text');
}

const startValue = (kind: LiteralKind): LiteralValue =>
  kind === 'text' || kind === 'date'
    ? ''
    : kind === 'number'
      ? 0
      : kind === 'boolean'
        ? false
        : { amount: 0, currency: 'EUR' };

/** A literal: text, a number, yes or no, or money in minor units with a currency code. */
export function LiteralInput({
  value,
  onChange,
  allowed = LITERAL_KINDS,
  label,
}: {
  value: unknown;
  onChange(value: LiteralValue): void;
  allowed?: readonly LiteralKind[];
  label?: string | undefined;
}) {
  const { t } = useTranslation('builder');
  const kind = kindOf(value, allowed);
  const money =
    typeof value === 'object' && value !== null
      ? (value as { amount: number; currency: string })
      : { amount: 0, currency: 'EUR' };
  return (
    <div data-slot="literal-input" className="flex min-w-0 flex-1 items-center gap-2">
      {allowed.length > 1 ? (
        <select
          aria-label={t('forms.literal.kind')}
          className={cn(selectClass, 'w-32 shrink-0')}
          value={kind}
          onChange={(e) => onChange(startValue(e.target.value as LiteralKind))}
        >
          {allowed.map((k) => (
            <option key={k} value={k}>
              {t(`forms.literal.${k}`)}
            </option>
          ))}
        </select>
      ) : null}
      {kind === 'boolean' ? (
        <Switch
          aria-label={label}
          checked={value === true}
          onCheckedChange={(on) => onChange(on)}
        />
      ) : kind === 'number' ? (
        <Input
          type="number"
          aria-label={label}
          value={typeof value === 'number' ? value : 0}
          onChange={(e) =>
            onChange(Number.isFinite(e.target.valueAsNumber) ? e.target.valueAsNumber : 0)
          }
        />
      ) : kind === 'money' ? (
        <>
          <Input
            type="number"
            aria-label={
              label ? `${label}: ${t('forms.literal.amount')}` : t('forms.literal.amount')
            }
            value={money.amount}
            onChange={(e) =>
              onChange({
                ...money,
                amount: Number.isSafeInteger(e.target.valueAsNumber) ? e.target.valueAsNumber : 0,
              })
            }
          />
          <Input
            aria-label={t('forms.literal.currency')}
            className="w-24 shrink-0"
            value={money.currency}
            onChange={(e) => onChange({ ...money, currency: e.target.value.toUpperCase() })}
          />
        </>
      ) : (
        <Input
          {...(kind === 'date' ? { type: 'date' } : {})}
          aria-label={label}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

export interface OperandKindOption {
  /** The key of the operand: `value`, `var`, `field`, or a branch of a schema's union. */
  kind: string;
  label: string;
  /** For `value`: the literal types it may hold. */
  literals?: readonly LiteralKind[];
  /** A choice that says it all: no input beside it. */
  bare?: boolean;
}

export interface OperandEditorProps {
  value: Record<string, unknown> | undefined;
  onChange(value: Record<string, unknown>): void;
  kinds?: readonly OperandKindOption[];
  label?: string | undefined;
  errors?: readonly string[];
  id?: string | undefined;
}

/** `value`, `var` and `field`, in the order of `Operand` of `@erp/records/expr`. */
export function useDefaultKinds(fieldKind = true): OperandKindOption[] {
  const { t } = useTranslation('builder');
  return [
    { kind: 'value', label: t('forms.operand.value') },
    { kind: 'var', label: t('forms.operand.var') },
    ...(fieldKind ? [{ kind: 'field', label: t('forms.operand.field') }] : []),
  ];
}

export function OperandEditor({
  value,
  onChange,
  kinds,
  label,
  errors = [],
  id,
}: OperandEditorProps) {
  const { t } = useTranslation('builder');
  const defaults = useDefaultKinds();
  const options = kinds ?? defaults;
  const own = useId();
  const current = options.find((o) => value && Object.hasOwn(value, o.kind)) ?? options[0];
  if (!current) return null;
  const inner = value?.[current.kind];
  return (
    <fieldset
      data-slot="operand-editor"
      aria-label={label}
      className="m-0 min-w-0 border-0 p-0 flex flex-col gap-1.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <select
          id={id ?? own}
          aria-label={t('forms.operand.kind')}
          aria-invalid={errors.length > 0 || undefined}
          className={`${selectClass} w-40 shrink-0`}
          value={current.kind}
          onChange={(e) => {
            const next = options.find((o) => o.kind === e.target.value);
            if (next) onChange({ [next.kind]: '' });
          }}
        >
          {options.map((o) => (
            <option key={o.kind} value={o.kind}>
              {o.label}
            </option>
          ))}
        </select>
        {current.kind === 'value' ? (
          <LiteralInput
            value={inner}
            label={current.label}
            allowed={current.literals ?? LITERAL_KINDS}
            onChange={(v) => onChange({ value: v })}
          />
        ) : current.bare ? null : (
          <Input
            aria-label={current.label}
            value={typeof inner === 'string' ? inner : ''}
            onChange={(e) => onChange({ [current.kind]: e.target.value })}
          />
        )}
      </div>
      <ErrorList errors={errors} />
    </fieldset>
  );
}
