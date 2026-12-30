// One text field of a form of the portal itself: its label, and under it what is wrong with the
// input, tied to the field.
import { Input, Label } from '@erp/ui';
import { type ComponentProps, useId } from 'react';

export interface TextFieldProps extends Omit<ComponentProps<'input'>, 'id' | 'className'> {
  label: string;
  /** What is wrong, and what to do. Take it away before a try, so that it is said again after it. */
  problem?: string | null;
}

export function TextField({ label, problem, ...input }: TextFieldProps) {
  const id = useId();
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        {...input}
        id={id}
        className="max-md:h-11"
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-problem` : undefined}
      />
      {problem ? (
        <p id={`${id}-problem`} role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
