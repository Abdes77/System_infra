// One input of a form after board 25: its label above, then a help text and, when the server
// refused what was typed, the reason under it.
import { Label } from '@erp/ui';
import { type ReactNode, useId } from 'react';
import { type Refusal, useErrorText } from './error-text';

/** What the input takes over, so its label, help and refusal belong to it. */
export interface FieldControl {
  id: string;
  'aria-required': true | undefined;
  'aria-invalid': true | undefined;
  'aria-describedby': string | undefined;
}

export function Field({
  label,
  help,
  required = false,
  refusal,
  words,
  children,
}: {
  label: string;
  help?: ReactNode;
  required?: boolean;
  refusal?: Refusal | undefined;
  /** What to say of a refusal in place of the text of its code: the input knows more. */
  words?: string | undefined;
  children: (control: FieldControl) => ReactNode;
}) {
  const errorText = useErrorText();
  const id = useId();
  const helpId = help !== undefined ? `${id}-help` : undefined;
  const errorId = refusal !== undefined ? `${id}-error` : undefined;
  return (
    <div data-slot="field" className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id} className="gap-1 font-semibold">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-destructive">
            *
          </span>
        ) : null}
      </Label>
      {children({
        id,
        'aria-required': required || undefined,
        'aria-invalid': refusal !== undefined || undefined,
        'aria-describedby': [errorId, helpId].filter(Boolean).join(' ') || undefined,
      })}
      {help !== undefined ? (
        <p id={helpId} className="m-0 text-[13px] text-muted-foreground">
          {help}
        </p>
      ) : null}
      {refusal !== undefined ? (
        <p id={errorId} role="alert" className="m-0 text-[13px] text-destructive">
          {words ?? errorText(refusal.code, refusal.path)}
        </p>
      ) : null}
    </div>
  );
}
