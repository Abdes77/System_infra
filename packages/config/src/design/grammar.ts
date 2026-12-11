// The closed value grammar of a design pack (QDSN.1). Every value of a pack must match one of
// these patterns before it reaches a CSS custom property, so a pack can never carry `url(`, `;`,
// `{`, `}`, `var(`, `expression(`, `@import` or a named colour into the page. Hand-written on
// purpose: a general CSS parser accepts far more than this list. No zod here (browser-safe).

const NUM = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
const NUM_OR_PCT = `${NUM}%?`;
const HEX = `#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})`;
const OKLCH = String.raw`oklch\(${NUM_OR_PCT} +${NUM} +${NUM}(?: +\/ +${NUM_OR_PCT})?\)`;
const RGB = String.raw`rgb\(${NUM} +${NUM} +${NUM}(?: +\/ +${NUM_OR_PCT})?\)`;
const COLOR = `(?:${HEX}|${OKLCH}|${RGB})`;

const colorPattern = new RegExp(`^${COLOR}$`);
const lengthPattern = new RegExp(`^(-?)(${NUM})(px|rem)$`);
const unitPattern = new RegExp(`^(${NUM})(px|rem)$`);
const layerPattern = new RegExp(`^(.+?) +(${COLOR})$`);
const familyPattern = /^(?:[A-Za-z0-9-]+(?: [A-Za-z0-9-]+)*|"[A-Za-z0-9 -]+"|'[A-Za-z0-9 -]+')$/;

export const DESIGN_KEY_PATTERN = /^[a-z][a-z0-9-]{1,39}$/;
export const DESIGN_MAX_FONT_FAMILIES = 16;
export const DESIGN_MAX_SHADOW_LAYERS = 4;
export const DESIGN_MAX_LIST_LENGTH = 300;

/** `#rgb`, `#rrggbb`, `#rrggbbaa`, `oklch(L C H[ / A])` or `rgb(R G B[ / A])`; nothing else. */
export function isDesignColor(value: string): boolean {
  return colorPattern.test(value);
}

/** `0`, or a number with `rem` (at most 2) or `px` (at most 32). */
export function isDesignRadius(value: string): boolean {
  if (value === '0') return true;
  const m = unitPattern.exec(value);
  if (!m) return false;
  const n = Number(m[1]);
  return m[2] === 'rem' ? n <= 2 : n <= 32;
}

/** A number with `rem` (0.125 to 0.5) or `px` (2 to 8). */
export function isDesignSpacing(value: string): boolean {
  const m = unitPattern.exec(value);
  if (!m) return false;
  const n = Number(m[1]);
  return m[2] === 'rem' ? n >= 0.125 && n <= 0.5 : n >= 2 && n <= 8;
}

/** 1 to 16 comma-separated families: letters, digits, spaces and hyphens, bare or quoted. */
export function isDesignFontList(value: string): boolean {
  if (value.length === 0 || value.length > DESIGN_MAX_LIST_LENGTH) return false;
  const families = value.split(',').map((f) => f.trim());
  if (families.length > DESIGN_MAX_FONT_FAMILIES) return false;
  return families.every((f) => familyPattern.test(f));
}

function isLength(token: string, signed: boolean): boolean {
  if (token === '0') return true;
  const m = lengthPattern.exec(token);
  return m !== null && (signed || m[1] === '');
}

/** `none`, or 1 to 4 layers `<x> <y> [<blur> [<spread>]] <colour>`. */
export function isDesignShadow(value: string): boolean {
  if (value === 'none') return true;
  if (value.length === 0 || value.length > DESIGN_MAX_LIST_LENGTH) return false;
  const layers = value.split(',').map((l) => l.trim());
  if (layers.length > DESIGN_MAX_SHADOW_LAYERS) return false;
  return layers.every((layer) => {
    const m = layerPattern.exec(layer);
    if (!m?.[1]) return false;
    const lengths = m[1].split(/ +/);
    if (lengths.length < 2 || lengths.length > 4) return false;
    return lengths.every((token, i) => isLength(token, i !== 2));
  });
}
