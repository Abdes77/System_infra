// The look the fields of the bar share: 36 px high, 44 px with text of 16 px on the phone.
import { Label as UiLabel } from '@erp/ui';
import type { ComponentProps } from 'react';

export const FIELD = 'max-sm:h-11 max-sm:text-base';

export const SELECT = `h-9 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 ${FIELD}`;

/** The same for the controls of `FieldInput`, which take no class of their own. */
export const FIELD_INPUT =
  '[&_input]:h-9 [&_input]:bg-card [&_select]:h-9 [&_select]:bg-card max-sm:[&_input]:h-11 max-sm:[&_input]:text-base max-sm:[&_select]:h-11 max-sm:[&_select]:text-base';

export const Label = (props: ComponentProps<typeof UiLabel>) => (
  <UiLabel className="leading-5" {...props} />
);
