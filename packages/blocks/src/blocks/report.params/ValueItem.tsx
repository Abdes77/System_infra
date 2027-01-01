// The items of the bar that set one variable through `FieldInput`: a choice and a person at once, a
// text and a number once the typing pauses. A value the model refuses sets nothing.
import { useTranslation } from '@erp/i18n';
import { Input } from '@erp/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { FieldInput } from '../../fields/FieldInput.tsx';
import type { WidgetField } from '../../fields/format.ts';
import { usePeopleNamesState } from '../../hooks.ts';
import { FIELD, FIELD_INPUT, Label } from './look.tsx';

/** How long after the last key a text or a number is set. */
export const TYPING_WAIT_MS = 400;

type Value = string | number | null;

export interface ValueItemProps {
  label: string;
  kind: 'choice' | 'user' | 'text' | 'number';
  options?: WidgetField['options'];
  value: Value;
  onChange(value: Value): void;
  /** Whether the field holds something that was not set. */
  onWrong(wrong: boolean): void;
}

const BOX = 'flex w-full flex-col gap-1.5 sm:w-60';

export function ValueItem(props: ValueItemProps) {
  return props.kind === 'user' ? <PersonItem {...props} /> : <TypedItem {...props} />;
}

const fieldOf = (kind: ValueItemProps['kind'], options: WidgetField['options']): WidgetField => ({
  id: kind,
  key: kind,
  type: kind,
  ...(options ? { options } : {}),
});

function TypedItem({ label, kind, options, value, onChange, onWrong }: ValueItemProps) {
  const id = useId();
  const waits = kind === 'text' || kind === 'number';
  /** What the field gave last; `due`: it is not set yet. */
  const [held, setHeld] = useState<{ value: Value; due: boolean } | null>(null);
  const mine = useRef(value);

  const set = (next: Value) => {
    mine.current = next;
    setHeld({ value: next, due: false });
    onChange(next);
  };
  const due = held?.due ? held : null;
  const settle = () => {
    if (due) set(due.value);
  };
  useEffect(() => {
    if (!due) return;
    const timer = setTimeout(settle, TYPING_WAIT_MS);
    return () => clearTimeout(timer);
  }, [due]);
  // Another bar or an action set the variable: its value is shown, whatever was typed here.
  useEffect(() => {
    if (value === mine.current) return;
    mine.current = value;
    setHeld(null);
    onWrong(false);
  }, [value]);

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: hears the keys of the field inside it
    <div
      className={`${BOX} ${FIELD_INPUT}`}
      // Whoever leaves the field, by a press on an export button too, waits for nothing.
      onBlur={settle}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && !event.nativeEvent.isComposing) settle();
      }}
    >
      <Label htmlFor={id}>{label}</Label>
      <FieldInput
        id={id}
        field={fieldOf(kind, options)}
        value={held ? held.value : value}
        onChange={(next) => {
          onWrong(false);
          if (waits) setHeld({ value: next as Value, due: true });
          else set(next as Value);
        }}
        onIssue={(code) => {
          if (code === null) return;
          onWrong(true);
          setHeld((last) => last && { ...last, due: false });
        }}
      />
    </div>
  );
}

function PersonItem({ label, kind, value, onChange }: ValueItemProps) {
  const { t } = useTranslation('records');
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [round, setRound] = useState(0);
  // The field is off until the name of the person the page starts with is here.
  const { status } = usePeopleNamesState(typeof value === 'string' ? [value] : []);
  const [ready, setReady] = useState(status !== 'pending');
  useEffect(() => {
    if (status !== 'pending') setReady(true);
  }, [status]);

  // The picker of the forms leaves its list open when it is left; here it would cover the figures.
  useEffect(() => {
    const away = ({ target }: Event) => {
      const list = box.current?.querySelector('[role="listbox"]');
      if (list && !box.current?.contains(target as Node)) setRound((n) => n + 1);
    };
    document.addEventListener('focusin', away);
    document.addEventListener('pointerdown', away);
    return () => {
      document.removeEventListener('focusin', away);
      document.removeEventListener('pointerdown', away);
    };
  }, []);

  return (
    <div ref={box} className={`${BOX} ${FIELD_INPUT}`}>
      <Label htmlFor={id}>{label}</Label>
      {ready ? (
        <FieldInput
          key={round}
          id={id}
          field={fieldOf(kind, undefined)}
          value={value}
          onChange={(next) => onChange(next as Value)}
        />
      ) : (
        <Input id={id} disabled className={FIELD} placeholder={t('user.loading')} />
      )}
    </div>
  );
}
