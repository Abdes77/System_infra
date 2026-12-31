// The fields of the sign-in rules: the ways to sign in, the second step and how long a sign-in lasts.
import type { SigninFirstFactor } from '@erp/api-contract';
import { useTranslation } from '@erp/i18n';
import { Input, Label, Switch } from '@erp/ui';
import { SELECT_CLASS } from '@erp/ui/page-parts';
import { type ReactNode, useId } from 'react';
import { type Form, type Problems, type Read, type Unit, unitsOf } from './model';
import { Card, CONTROL, describedBy, fieldId, Problem, useWords } from './parts';

/** Every way there is, in the order of the page. The types say when one is missing. */
const WAYS = Object.keys({
  'email-code': true,
  password: true,
  passkey: true,
  google: true,
  microsoft: true,
  sso: true,
} satisfies Record<SigninFirstFactor, true>);

interface FieldsProps {
  form: Form;
  read: Read;
  /** The workspace has the feature that lets it choose among the ways. */
  mayChoose: boolean;
  problems: Problems;
  onChange: (change: Partial<Form>) => void;
}

/** A switch with its label and what is said about it; the whole line is what a finger hits. */
function SwitchRow(props: {
  id: string;
  label: string;
  help?: string | undefined;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  const { id, label, help, checked, disabled, onChange } = props;
  return (
    <div className="flex items-center gap-3 max-md:min-h-11">
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        aria-describedby={help ? `${id}-help` : undefined}
        onCheckedChange={onChange}
      />
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={id}>{label}</Label>
        {help ? (
          <p id={`${id}-help`} className="text-sm text-muted-foreground">
            {help}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function Methods({ form, read, mayChoose, problems, onChange }: FieldsProps) {
  const { t } = useTranslation('signin');
  const { way } = useWords();
  // A way a later version of the server adds is shown while the rules name it.
  const ways = [...WAYS, ...read.policy.methods.filter((m) => !WAYS.includes(m))];
  const why = (method: string): string => {
    if (method === 'sso') return t('methods.sso');
    return t(mayChoose ? 'methods.here' : 'methods.plan');
  };
  return (
    <Card title={t('methods.title')} help={t('methods.help')}>
      <fieldset
        id={fieldId('methods')}
        tabIndex={-1}
        aria-label={t('methods.title')}
        aria-describedby={describedBy('methods', problems.methods)}
        className="flex flex-col gap-3 outline-none"
      >
        {ways.map((method) => {
          const on = form.methods.includes(method);
          const open = read.available.methods.includes(method);
          return (
            <SwitchRow
              key={method}
              id={`${fieldId('methods')}-${method}`}
              label={way(method)}
              help={open ? undefined : why(method)}
              checked={on}
              // One that is on and not available can only be switched off.
              disabled={!open && !on}
              onChange={(next) =>
                onChange({
                  methods: next
                    ? [...form.methods, method]
                    : form.methods.filter((m) => m !== method),
                })
              }
            />
          );
        })}
      </fieldset>
      <Problem field="methods" keys={problems.methods} />
    </Card>
  );
}

/** Shown while the rules say something about a single sign-on; nothing is chosen here. */
export function SsoNote({ read, problems }: Pick<FieldsProps, 'read' | 'problems'>) {
  const { t } = useTranslation('signin');
  if (!read.policy.ssoRequired && !problems.ssoRequired) return null;
  return (
    <div
      id={fieldId('ssoRequired')}
      tabIndex={-1}
      className="flex flex-col gap-2 rounded-xl border bg-card p-4 text-sm outline-none md:p-5"
    >
      {read.policy.ssoRequired ? <p>{t('ssoRequired')}</p> : null}
      <Problem field="ssoRequired" keys={problems.ssoRequired} />
    </div>
  );
}

export function SecondStep({ form, read, problems, onChange }: FieldsProps) {
  const { t } = useTranslation('signin');
  const id = fieldId('secondFactor');
  const closed = !read.available.secondFactor;
  return (
    <Card title={t('second.title')} help={t('second.help')}>
      <fieldset
        id={id}
        tabIndex={-1}
        aria-label={t('second.title')}
        aria-describedby={describedBy('secondFactor', problems.secondFactor)}
        className="flex flex-col gap-3 outline-none"
      >
        {(['optional', 'required'] as const).map((choice) => {
          const shut = choice === 'required' && closed;
          return (
            <div key={choice} className="flex items-start gap-3 max-md:min-h-11">
              <input
                type="radio"
                id={`${id}-${choice}`}
                name={id}
                checked={form.secondFactor === choice}
                disabled={shut && form.secondFactor !== 'required'}
                onChange={() => onChange({ secondFactor: choice })}
                aria-describedby={`${id}-${choice}-help`}
                className="mt-0.5 size-4 shrink-0 accent-primary"
              />
              <div className="flex min-w-0 flex-col gap-0.5">
                <Label htmlFor={`${id}-${choice}`}>{t(`second.${choice}`)}</Label>
                <p id={`${id}-${choice}-help`} className="text-sm text-muted-foreground">
                  {t(shut ? 'second.unavailable' : `second.${choice}Help`)}
                </p>
              </div>
            </div>
          );
        })}
      </fieldset>
      <Problem field="secondFactor" keys={problems.secondFactor} />
    </Card>
  );
}

function PeriodField(props: {
  field: 'idleMinutes' | 'absoluteHours';
  form: Form;
  problems: Problems;
  onChange: FieldsProps['onChange'];
}) {
  const { field, form, problems, onChange } = props;
  const { t } = useTranslation('signin');
  const typed = form[field];
  const keys = problems[field];
  const label = t(`limits.${field}`);
  return (
    <Amount
      field={field}
      label={label}
      help={t(`limits.${field}Help`)}
      amount={typed.amount}
      keys={keys}
      onAmount={(amount) => onChange({ [field]: { ...typed, amount } })}
    >
      <select
        aria-label={t('limits.unitOf', { label })}
        value={typed.unit}
        className={`${SELECT_CLASS} max-w-40 max-md:h-11`}
        onChange={(e) => onChange({ [field]: { ...typed, unit: e.target.value as Unit } })}
      >
        {unitsOf(field).map((unit) => (
          <option key={unit} value={unit}>
            {t(`unit.${unit}`)}
          </option>
        ))}
      </select>
    </Amount>
  );
}

/** A number, its unit beside it, what is allowed and what is wrong with it. */
function Amount(props: {
  field: 'idleMinutes' | 'absoluteHours' | 'rememberIdleDays';
  label: string;
  help: string;
  amount: string;
  keys: string[] | undefined;
  onAmount: (amount: string) => void;
  children: ReactNode;
}) {
  const { field, label, help, amount, keys, onAmount, children } = props;
  const helpId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={fieldId(field)}>{label}</Label>
      <div className="flex items-center gap-2">
        <Input
          id={fieldId(field)}
          inputMode="numeric"
          autoComplete="off"
          value={amount}
          aria-invalid={keys !== undefined}
          aria-describedby={describedBy(field, keys, helpId)}
          className={`${CONTROL} max-w-24`}
          onChange={(e) => onAmount(e.target.value)}
        />
        {children}
      </div>
      <p id={helpId} className="text-sm text-muted-foreground">
        {help}
      </p>
      <Problem field={field} keys={keys} />
    </div>
  );
}

export function Limits({ form, problems, onChange }: FieldsProps) {
  const { t } = useTranslation('signin');
  return (
    <Card title={t('limits.title')} help={t('limits.help')}>
      <PeriodField field="idleMinutes" form={form} problems={problems} onChange={onChange} />
      <SwitchRow
        id="sign-in-stay"
        label={t('limits.stay')}
        help={t('limits.stayHelp')}
        checked={form.stay}
        onChange={(stay) => onChange({ stay })}
      />
      {form.stay ? (
        <Amount
          field="rememberIdleDays"
          label={t('limits.rememberIdleDays')}
          help={t('limits.rememberIdleDaysHelp')}
          amount={form.days}
          keys={problems.rememberIdleDays}
          onAmount={(days) => onChange({ days })}
        >
          <span className="text-sm">{t('unit.days')}</span>
        </Amount>
      ) : null}
      <PeriodField field="absoluteHours" form={form} problems={problems} onChange={onChange} />
    </Card>
  );
}
