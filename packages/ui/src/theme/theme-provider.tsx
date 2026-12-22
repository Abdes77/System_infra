import { Direction } from 'radix-ui';
import { createContext, type ReactNode, useContext, useLayoutEffect, useMemo } from 'react';
import { type AppliedDesign, DEFAULT_APPLIED_DESIGN } from './design';

export type ThemeColors = { primary?: string; accent?: string };
export type Dir = 'ltr' | 'rtl';

const rtlScripts = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']);

/** Writing direction of a language tag such as `ar`, `ar-XB` or `en-GB`. */
export function directionOf(lang: string): Dir {
  const base = lang.split(/[-_]/)[0]?.toLowerCase() ?? '';
  return rtlScripts.has(base) ? 'rtl' : 'ltr';
}

/** Readable text colour (black or white) for a `#rrggbb` or `#rgb` background; other formats get none. */
export function contrastOf(color: string): string | undefined {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!m?.[1]) return undefined;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16));
  const luminance = (0.299 * (r ?? 0) + 0.587 * (g ?? 0) + 0.114 * (b ?? 0)) / 255;
  return luminance > 0.6 ? '#000000' : '#ffffff';
}

/** CSS variables set on the root element for a colour object. */
export function themeVariables(colors: ThemeColors): Record<string, string> {
  const vars: Record<string, string> = {};
  if (colors.primary) {
    vars['--primary'] = colors.primary;
    vars['--sidebar-primary'] = colors.primary;
    const fg = contrastOf(colors.primary);
    if (fg) {
      vars['--primary-foreground'] = fg;
      vars['--sidebar-primary-foreground'] = fg;
    }
  }
  if (colors.accent) {
    vars['--accent'] = colors.accent;
    vars['--sidebar-accent'] = colors.accent;
    const fg = contrastOf(colors.accent);
    if (fg) {
      vars['--accent-foreground'] = fg;
      vars['--sidebar-accent-foreground'] = fg;
    }
  }
  return vars;
}

type ThemeValue = { colors: ThemeColors; lang: string; dir: Dir; design: AppliedDesign };
const ThemeContext = createContext<ThemeValue>({
  colors: {},
  lang: 'en',
  dir: 'ltr',
  design: DEFAULT_APPLIED_DESIGN,
});

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}

/** The design applied by the nearest `ThemeProvider` (pack `default` in light mode outside one). */
export function useDesign(): AppliedDesign {
  return useContext(ThemeContext).design;
}

export type ThemeProviderProps = {
  colors?: ThemeColors;
  /** Active language tag; sets `lang` on the root element. */
  lang: string;
  /** Overrides the direction taken from the language. */
  dir?: Dir;
  /** Element that receives the attributes and variables; the document element by default. */
  root?: HTMLElement;
  /**
   * Design pack applied to the root (QDSN.4): `data-design`, dark mode and the pack's variables.
   * The `colors` (the tenant's branding) are written after it and win. `DEFAULT_APPLIED_DESIGN`
   * when absent, which leaves the page as the stylesheet draws it.
   */
  design?: AppliedDesign;
  children?: ReactNode;
};

export function ThemeProvider({
  colors,
  lang,
  dir,
  root,
  design = DEFAULT_APPLIED_DESIGN,
  children,
}: ThemeProviderProps) {
  const activeDir = dir ?? directionOf(lang);
  const primary = colors?.primary;
  const accent = colors?.accent;
  const { key, mode, variables, layout, sidebarVariant } = design;
  // Depends on the design's fields and the identity of its variables, not on a new object each
  // render; the element tree below is the same for every design, so a switch never remounts.
  const value = useMemo<ThemeValue>(
    () => ({
      colors: { primary, accent },
      lang,
      dir: activeDir,
      design: { key, mode, variables, layout, sidebarVariant },
    }),
    [primary, accent, lang, activeDir, key, mode, variables, layout, sidebarVariant],
  );

  useLayoutEffect(() => {
    const el = root ?? document.documentElement;
    el.setAttribute('dir', activeDir);
    el.setAttribute('lang', lang);
  }, [root, activeDir, lang]);

  useLayoutEffect(() => {
    const el = root ?? document.documentElement;
    el.setAttribute('data-design', key);
    const dark = mode === 'dark';
    // Only what this effect added is taken away again.
    const addedClass = dark && !el.classList.contains('dark');
    if (addedClass) el.classList.add('dark');
    if (dark) el.style.colorScheme = 'dark';
    // The branding is written last, so it wins over the pack's --primary, --accent and twins.
    const vars = { ...variables, ...themeVariables({ primary, accent }) };
    for (const [k, v] of Object.entries(vars)) el.style.setProperty(k, v);
    return () => {
      for (const k of Object.keys(vars)) el.style.removeProperty(k);
      if (dark) el.style.removeProperty('color-scheme');
      if (addedClass) el.classList.remove('dark');
      el.removeAttribute('data-design');
    };
  }, [root, key, mode, variables, primary, accent]);

  return (
    <ThemeContext.Provider value={value}>
      <Direction.DirectionProvider dir={activeDir}>{children}</Direction.DirectionProvider>
    </ThemeContext.Provider>
  );
}
