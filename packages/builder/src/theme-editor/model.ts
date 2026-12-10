// What the theme editor decides, apart from the screen: the limits of each member, the contrast of
// a colour with the text the app draws on it, the checks of an image before it is uploaded, and
// the draft operations that add or update the one theme of the stack. Pure. The body is
// `ThemeBody` of `@erp/config` (design part 4, 2.11): a member that is not set is absent, never
// an empty string or an empty object.
import type { DraftOp, LiveObject, ThemeBody } from '@erp/config';
import { KEY_PATTERN, TENANT_KEY_PREFIX } from '@erp/config';
import { contrastOf, type ThemeColors } from '@erp/ui';

/** The feature that lets a tenant edit its theme (and upload its files). */
export const THEME_FEATURE = 'builder.theme';

export const APP_NAME_MAX = 60;
export const SHORT_NAME_MAX = 12;
/** A logo is at most this many bytes (the server's limit for a file). */
export const FILE_MAX_BYTES = 512 * 1024;
/** The least side of the image an app icon is made from. */
export const ICON_SOURCE_MIN = 512;
/** The sides of the two icons made from it. */
export const ICON_SIDES = [192, 512] as const;
/** What a logo or an icon source may be. */
export const IMAGE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp'];
/** The contrast under which the editor warns (WCAG AA for normal text). */
export const CONTRAST_MIN = 4.5;

export type ThemeObject = LiveObject<'theme'>;
export type ThemeIcons = NonNullable<ThemeBody['icons']>;
export type TextMember = 'appName' | 'shortName';
export type ColorMember = 'primary' | 'accent';

const MAX: Record<TextMember, number> = { appName: APP_NAME_MAX, shortName: SHORT_NAME_MAX };
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

/** The theme of the stack. A stack has at most one; with several, the smallest id (as the server reads it). */
export function themeOf(objects: readonly LiveObject[]): ThemeObject | undefined {
  return objects
    .flatMap((o) => (o.kind === 'theme' ? [o as ThemeObject] : []))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
}

/** The colours of the theme of the stack, for the preview; none without a theme. */
export function themeColorsOf(objects: readonly LiveObject[]): ThemeColors {
  const colors = themeOf(objects)?.body.colors;
  return {
    ...(colors?.primary ? { primary: colors.primary } : {}),
    ...(colors?.accent ? { accent: colors.accent } : {}),
  };
}

// ---------- the texts ----------

/** Why a text is refused: `blank` (only spaces) or `tooLong`; `null` for a good one or none. */
export function textProblem(member: TextMember, value: string): 'blank' | 'tooLong' | null {
  if (value === '') return null;
  if (value.trim() === '') return 'blank';
  return [...value].length > MAX[member] ? 'tooLong' : null;
}

/** The body with the name or short name set; an empty text removes the member. */
export function setText(body: ThemeBody, member: TextMember, value: string): ThemeBody {
  const { [member]: _old, ...rest } = body;
  return value === '' ? rest : { ...rest, [member]: value };
}

// ---------- the colours ----------

/** Why a colour is refused: it is not `#rrggbb`; `null` for a good one or none. */
export function colorProblem(value: string): 'format' | null {
  return value === '' || COLOR_PATTERN.test(value) ? null : 'format';
}

/** The body with a colour set (kept in lower case); an empty text removes it, and `colors` with it. */
export function setColor(body: ThemeBody, member: ColorMember, value: string): ThemeBody {
  const { colors, ...rest } = body;
  const { [member]: _old, ...others } = colors ?? {};
  const next = value === '' ? others : { ...others, [member]: value.toLowerCase() };
  return Object.keys(next).length > 0 ? { ...rest, colors: next } : rest;
}

/** The relative luminance of `#rrggbb` as WCAG 2 defines it. */
function luminance(hex: string): number {
  const channel = (i: number): number => {
    const c = Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(1) + 0.0722 * channel(2);
}

/** The WCAG contrast ratio of two `#rrggbb` colours, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export interface ColorCheck {
  /** The text colour the app draws on the colour (`themeVariables`' own choice). */
  text: string;
  ratio: number;
  /** Under `CONTRAST_MIN`: the editor warns in words. */
  low: boolean;
}

/** The text colour the app draws on a `#rrggbb` colour and the contrast between the two. */
export function colorCheck(color: string): ColorCheck | undefined {
  if (!COLOR_PATTERN.test(color)) return undefined;
  const text = contrastOf(color);
  if (!text) return undefined;
  const ratio = contrastRatio(color.toLowerCase(), text);
  return { text, ratio, low: ratio < CONTRAST_MIN };
}

// ---------- the images ----------

export type FileProblem = 'type' | 'size';
export type IconProblem = 'notSquare' | 'tooSmall';

/** Why a file cannot be the logo: not a PNG, JPEG or WebP, or over 512 kB. */
export function logoProblem(file: { type: string; size: number }): FileProblem | null {
  if (!IMAGE_TYPES.includes(file.type)) return 'type';
  return file.size > FILE_MAX_BYTES ? 'size' : null;
}

/** Why an image cannot make the app icon: it is not square, or under 512 by 512 pixels. */
export function iconProblem(image: { width: number; height: number }): IconProblem | null {
  if (image.width !== image.height) return 'notSquare';
  return image.width < ICON_SOURCE_MIN ? 'tooSmall' : null;
}

/** The body with the logo set, or, with `undefined`, without one. */
export function setLogo(body: ThemeBody, fileId: string | undefined): ThemeBody {
  const { logoFileId: _old, ...rest } = body;
  return fileId === undefined ? rest : { ...rest, logoFileId: fileId };
}

/** The body with the three icon files set, or, with `undefined`, without icons. */
export function setIcons(body: ThemeBody, icons: ThemeIcons | undefined): ThemeBody {
  const { icons: _old, ...rest } = body;
  return icons === undefined ? rest : { ...rest, icons };
}

/** The icons from the ids the three uploads answered; the maskable one is the 512 again. */
export function iconsFrom(ids: { s192: string; s512: string; maskable512: string }): ThemeIcons {
  return { s192: ids.s192, s512: ids.s512, maskable512: ids.maskable512 };
}

/** Base64 of bytes, in chunks (a long image does not fit one `apply` call's arguments). */
export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

// ---------- the draft operations ----------

/** A key for a new theme: `<prefix>theme`, with the id's end when a theme of that key is there. */
export function themeKey(
  id: string,
  taken: ReadonlySet<string>,
  prefix: string = TENANT_KEY_PREFIX,
): string {
  const base = `${prefix}theme`;
  const key = taken.has(base) ? `${base}_${id.replaceAll('-', '').slice(-5)}` : base;
  return KEY_PATTERN.test(key) ? key : `${prefix}theme_${id.replaceAll('-', '').slice(-8)}`;
}

/**
 * The operation that sets the theme to `body`: an update of the theme the stack has (a
 * template's or the tenant's own), else the addition of one with `input.id`. A stack never gets
 * a second theme.
 */
export function themeOps(
  existing: { id: string } | undefined,
  input: { id: string; key: string },
  body: ThemeBody,
): DraftOp[] {
  if (existing) return [{ op: 'update', id: existing.id, body }];
  return [{ op: 'add', object: { id: input.id, kind: 'theme', key: input.key, body } }];
}
