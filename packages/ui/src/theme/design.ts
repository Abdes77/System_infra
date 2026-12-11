// A design pack applied to a page (QDSN.4). `@erp/ui` may not import `@erp/config`
// (.dependency-cruiser.cjs), so this mirrors `AppliedDesign` of `packages/config/src/design/types.ts`
// exactly; the apps pass `appliedDesign(...)` from `@erp/config/design` here and their `tsc`
// proves the two shapes match.

export type DesignMode = 'light' | 'dark';
export type DesignLayout = 'sidebar' | 'topbar';
export type DesignSidebarVariant = 'sidebar' | 'floating' | 'inset';

export interface AppliedDesign {
  key: string;
  mode: DesignMode;
  variables: Readonly<Record<string, string>>;
  layout: DesignLayout;
  sidebarVariant: DesignSidebarVariant;
}

const NO_VARIABLES: Readonly<Record<string, string>> = Object.freeze({});

/** Pack `default` in light mode: the stylesheet alone draws today's look. */
export const DEFAULT_APPLIED_DESIGN: AppliedDesign = Object.freeze({
  key: 'default',
  mode: 'light',
  variables: NO_VARIABLES,
  layout: 'sidebar',
  sidebarVariant: 'sidebar',
});
