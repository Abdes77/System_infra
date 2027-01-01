// The look the fields of the bar share: 36 px high, 44 px with text of 16 px on the phone.
import { Label as UiLabel } from '@erp/ui';
import type { ComponentProps } from 'react';

export const FIELD = 'max-sm:h-11 max-sm:text-base';

export const SELECT = `h-9 w-full min-w-0 rounded-md border border-input bg-card px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 ${FIELD}`;

/** The same for the controls of `FieldInput`, which take no class of their own. */
export const FIELD_INPUT =
  '[&_:is(input,select)]:h-9 [&_:is(input,select)]:bg-card max-sm:[&_:is(input,select)]:h-11 max-sm:[&_:is(input,select)]:text-base';

export const Label = (props: ComponentProps<typeof UiLabel>) => (
  <UiLabel style={{ lineHeight: '1.25rem' }} {...props} />
);
