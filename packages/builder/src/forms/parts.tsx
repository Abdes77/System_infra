// The small parts every editor of the form is made of: a labelled row with its errors, a native
// select, and the buttons that add, remove and move. Text comes from the catalog.
import { useTranslation } from '@erp/i18n';
import { Button, cn, Label } from '@erp/ui';
import type { ComponentProps, ReactNode } from 'react';
import type { Schema } from './schema.ts';

export const selectClass =
  'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-2 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive disabled:opacity-50';

/** The label of a property: the catalog text of its `x-label`, else its `title`, else its name. */
export function useLabelOf(): (schema: Schema, name: string) => string {
  const { t } = useTranslation();
  return (schema, name) => {
    const title = typeof schema.title === 'string' && schema.title !== '' ? schema.title : name;
    const key = schema['x-label'];
    return typeof key === 'string' ? t(key, { defaultValue: title }) : title;
  };
}

export function ErrorList({ id, errors }: { id?: string; errors: readonly string[] }) {
  if (errors.length === 0) return null;
  return (
    // The alert stands around the list: with the role on it, it would be no list any more.
    <div
      {...(id ? { id } : {})}
      data-slot="field-errors"
      role="alert"
      className="text-sm text-destructive"
    >
      <ul>
        {errors.map((e) => (
          <li key={e}>{e}</li>
        ))}
      </ul>
    </div>
  );
}

/** A label, its control and the errors of that control. */
export function Row({
  label,
  htmlFor,
  errors,
  errorId,
  children,
}: {
  label?: string | undefined;
  htmlFor?: string | undefined;
  errors: readonly string[];
  errorId?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div data-slot="settings-row" className="flex flex-col gap-1.5">
      {label ? <Label htmlFor={htmlFor}>{label}</Label> : null}
      {children}
      <ErrorList {...(errorId ? { id: errorId } : {})} errors={errors} />
    </div>
  );
}

/** A group of editors under a legend (an object, a list). */
export function Group({
  label,
  errors,
  children,
  className,
}: {
  label?: string | undefined;
  errors: readonly string[];
  children: ReactNode;
  className?: string;
}) {
  return (
    <fieldset
      data-slot="settings-group"
      className={cn('flex min-w-0 flex-col gap-2 rounded-md border p-3', className)}
    >
      {label ? <legend className="px-1 text-sm font-medium">{label}</legend> : null}
      {children}
      <ErrorList errors={errors} />
    </fieldset>
  );
}

export function SmallButton({
  label,
  children,
  ...props
}: { label: string; children: ReactNode } & Omit<ComponentProps<typeof Button>, 'children'>) {
  return (
    <Button type="button" variant="outline" size="sm" aria-label={label} title={label} {...props}>
      {children}
    </Button>
  );
}
