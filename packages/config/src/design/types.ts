// Design packs (QDSN.1): the shape of a pack and of a pack applied to a page. A pack is data only:
// `schema.ts` checks every value against a closed grammar, and nothing in a pack is run as code.
// This file imports nothing so the browser entry stays free of zod.

export const DESIGN_SCHEMA_VERSION = 1;
export const DESIGN_COLOR_TOKENS = [
  'background',
  'foreground',
  'card',
  'card-foreground',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'secondary',
  'secondary-foreground',
  'muted',
  'muted-foreground',
  'accent',
  'accent-foreground',
  'destructive',
  'destructive-foreground',
  'border',
  'input',
  'ring',
  'overlay',
  'chart-1',
  'chart-2',
  'chart-3',
  'chart-4',
  'chart-5',
  'sidebar',
  'sidebar-foreground',
  'sidebar-primary',
  'sidebar-primary-foreground',
  'sidebar-accent',
  'sidebar-accent-foreground',
  'sidebar-border',
  'sidebar-ring',
  'signal',
  'signal-foreground',
] as const;
export type DesignColorToken = (typeof DESIGN_COLOR_TOKENS)[number];
export type DesignMode = 'light' | 'dark';
export type DesignLayout = 'sidebar' | 'topbar';
export type DesignSidebarVariant = 'sidebar' | 'floating' | 'inset';

export const DESIGN_MODES: readonly DesignMode[] = ['light', 'dark'];
export const DESIGN_LAYOUTS: readonly DesignLayout[] = ['sidebar', 'topbar'];
export const DESIGN_SIDEBAR_VARIANTS: readonly DesignSidebarVariant[] = [
  'sidebar',
  'floating',
  'inset',
];

export interface DesignPack {
  schema: 1;
  /** `^[a-z][a-z0-9-]{1,39}$`, equal to the file name of a built-in pack. */
  key: string;
  /** Catalog key `common:design.packs.<key>`. */
  nameKey: string;
  /** The mode the pack opens in. */
  appearance: DesignMode;
  colors: { light: Record<DesignColorToken, string>; dark: Record<DesignColorToken, string> };
  /** CSS variable --radius. */
  radius: string;
  /** --spacing (Tailwind's spacing unit: the density). */
  spacing: string;
  /** --font-sans, --font-mono. */
  fonts: { sans: string; mono: string };
  /** --design-shadow-xs ... -lg. */
  shadows: { xs: string; sm: string; md: string; lg: string };
  layout: DesignLayout;
  /** The closed list of component variants. */
  components?: { sidebar?: DesignSidebarVariant };
}

export interface AppliedDesign {
  key: string;
  mode: DesignMode;
  variables: Readonly<Record<string, string>>;
  layout: DesignLayout;
  sidebarVariant: DesignSidebarVariant;
}
