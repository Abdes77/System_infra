// A design pack as CSS custom properties (QDSN.4). Only the values that differ from the `default`
// pack in the same mode are returned, so the stylesheet stays the only source of today's look and
// `designVariables(default)` is empty in both modes.
import { DEFAULT_DESIGN_PACK_KEY, designPack } from './registry.ts';
import {
  type AppliedDesign,
  DESIGN_COLOR_TOKENS,
  type DesignMode,
  type DesignPack,
} from './types.ts';

function allVariables(pack: DesignPack, mode: DesignMode): Record<string, string> {
  const vars: Record<string, string> = {};
  const colors = pack.colors[mode];
  for (const token of DESIGN_COLOR_TOKENS) vars[`--${token}`] = colors[token];
  vars['--radius'] = pack.radius;
  vars['--spacing'] = pack.spacing;
  vars['--font-sans'] = pack.fonts.sans;
  vars['--font-mono'] = pack.fonts.mono;
  vars['--design-shadow-xs'] = pack.shadows.xs;
  vars['--design-shadow-sm'] = pack.shadows.sm;
  vars['--design-shadow-md'] = pack.shadows.md;
  vars['--design-shadow-lg'] = pack.shadows.lg;
  return vars;
}

/** The CSS custom properties of `mode` whose value differs from the `default` pack's. */
export function designVariables(
  pack: DesignPack,
  mode: DesignMode = pack.appearance,
): Record<string, string> {
  const base = designPack(DEFAULT_DESIGN_PACK_KEY);
  const baseVars = base ? allVariables(base, mode) : {};
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(allVariables(pack, mode))) {
    if (baseVars[name] !== value) out[name] = value;
  }
  return out;
}

/** What a page needs to show a pack in a mode (the pack's own appearance unless asked). */
export function appliedDesign(pack: DesignPack, mode: DesignMode = pack.appearance): AppliedDesign {
  return {
    key: pack.key,
    mode,
    variables: designVariables(pack, mode),
    layout: pack.layout,
    sidebarVariant: pack.components?.sidebar ?? 'sidebar',
  };
}
