// The touch size of the staff pages, on its own: the tenant page and the tenants list take it
// without `page-parts.tsx`, which exports it again.

/** Every button, input and select in a part is at least 44 px high on a phone. */
export const TOUCH =
  'max-md:[&_button:not([role=switch]):not([role=checkbox]):not([role=radio])]:min-h-11 max-md:[&_a[data-slot=button]]:min-h-11 max-md:[&_input:not([type=checkbox]):not([type=radio])]:min-h-11 max-md:[&_select]:min-h-11';
