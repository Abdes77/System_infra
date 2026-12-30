// The ways CSS writes a colour, read from tokens into `#rrggbb`, and the variables of `:root`
// they are written with. The newer spaces (`oklch`, `lab`, `color-mix`) are stepped over.
import { type CSSToken, TokenType } from '@csstools/css-tokenizer';

import type { CssValue } from './brand-css.ts';

/** A variable is followed through at most this many others. */
export const MAX_VARIABLE_STEPS = 5;
/** Tokens looked at for the numbers of one `rgb()` or `hsl()`, its variables included. */
const MAX_COLOR_TOKENS = 200;

/** A colour nobody sees: `transparent`, `none`, an alpha under 0.5. */
export const CLEAR = 'clear';

const NAMES = new Map([
  ['aqua', '#00ffff'],
  ['black', '#000000'],
  ['blue', '#0000ff'],
  ['fuchsia', '#ff00ff'],
  ['gray', '#808080'],
  ['green', '#008000'],
  ['lime', '#00ff00'],
  ['maroon', '#800000'],
  ['navy', '#000080'],
  ['olive', '#808000'],
  ['orange', '#ffa500'],
  ['purple', '#800080'],
  ['red', '#ff0000'],
  ['silver', '#c0c0c0'],
  ['teal', '#008080'],
  ['white', '#ffffff'],
  ['yellow', '#ffff00'],
  ['transparent', CLEAR],
  ['none', CLEAR],
]);
const COLOR_FUNCTIONS = new Set(['rgb', 'rgba', 'hsl', 'hsla']);

/** Degrees in one unit of an angle. */
const ANGLES = new Map([
  ['deg', 1],
  ['grad', 0.9],
  ['rad', 180 / Math.PI],
  ['turn', 360],
]);

export type Rgb = readonly [number, number, number];

const hex = (channels: Rgb) =>
  `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;

/** The channels of `#rrggbb`. */
export function channelsOf(color: string): Rgb {
  const value = Number.parseInt(color.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255];
}

/** White, black and grey, nearly or wholly: no colour a business is known by. */
export function isNeutral(color: string): boolean {
  const channels = channelsOf(color).map((channel) => channel / 255);
  const max = Math.max(...channels);
  const min = Math.min(...channels);
  const light = (max + min) / 2;
  if (light > 0.95 || light < 0.06) return true;
  return (max - min) / (1 - Math.abs(2 * light - 1)) < 0.12;
}

function fromHash(value: string): string | null {
  if (!/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value)) return null;
  const digits = value.toLowerCase();
  const long = digits.length > 4 ? digits : digits.replaceAll(/./g, '$&$&');
  if (long.length === 8 && Number.parseInt(long.slice(6), 16) / 255 < 0.5) return CLEAR;
  return `#${long.slice(0, 6)}`;
}

function fromHsl(hue: number, saturation: number, light: number): Rgb {
  const turned = ((hue % 360) + 360) % 360;
  const reach = saturation * Math.min(light, 1 - light);
  const channel = (offset: number) => {
    const place = (offset + turned / 30) % 12;
    return Math.round(255 * (light - reach * Math.max(-1, Math.min(place - 3, 9 - place, 1))));
  };
  return [channel(0), channel(8), channel(4)];
}

const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));

/** The colour of the numbers between the brackets: commas or blanks, with or without an alpha. */
function fromNumbers(name: string, parts: readonly (CSSToken | null)[]): string | null {
  const values: (CSSToken | null)[] = [];
  for (const part of parts) {
    if (part?.[0] === TokenType.Comma) continue;
    if (part?.[0] === TokenType.Delim) {
      if (part[4].value !== '/' || values.length !== 3) return null;
      continue;
    }
    values.push(part);
  }
  if (values.length < 3 || values.length > 4) return null;
  /** A number as it stands, or a percentage as its part of `whole`. */
  const amount = (token: CSSToken | null | undefined, whole: number): number => {
    if (token?.[0] === TokenType.Number) return token[4].value;
    if (token?.[0] === TokenType.Percentage) return (token[4].value / 100) * whole;
    if (token?.[0] === TokenType.Ident && token[4].value.toLowerCase() === 'none') return 0;
    return Number.NaN;
  };
  const [first, second, third] = values;
  let channels: Rgb;
  if (name.startsWith('rgb')) {
    const channel = (token: CSSToken | null | undefined) =>
      Math.round(clamp(amount(token, 255), 255));
    channels = [channel(first), channel(second), channel(third)];
  } else {
    const hue =
      first?.[0] === TokenType.Dimension
        ? first[4].value * (ANGLES.get(first[4].unit.toLowerCase()) ?? Number.NaN)
        : first?.[0] === TokenType.Percentage
          ? Number.NaN
          : amount(first, 360);
    const share = (token: CSSToken | null | undefined) => clamp(amount(token, 100), 100) / 100;
    channels = fromHsl(hue, share(second), share(third));
  }
  // An alpha in a variable that is set elsewhere (`--tw-bg-opacity`) counts as full.
  const alpha = values.length < 4 || values[3] === null ? 1 : amount(values[3], 1);
  if (Number.isNaN(alpha) || channels.some((channel) => !Number.isFinite(channel))) return null;
  return alpha < 0.5 ? CLEAR : hex(channels);
}

/** The index of the bracket that closes the function at `open`; `end` when none does. */
function closeOf(tokens: readonly CSSToken[], open: number, end: number): number {
  let depth = 0;
  for (let index = open; index < end; index += 1) {
    const type = tokens[index]?.[0];
    if (type === TokenType.Function || type === TokenType.OpenParen) depth += 1;
    else if (type === TokenType.CloseParen) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return end;
}

/** The first token from `index` on that is neither blank nor a comment. */
function solid(tokens: readonly CSSToken[], index: number, end: number): number {
  let at = index;
  while (
    at < end &&
    (tokens[at]?.[0] === TokenType.Whitespace || tokens[at]?.[0] === TokenType.Comment)
  ) {
    at += 1;
  }
  return at;
}

/** The names in `var(…)` of a value. */
export function variablesIn({ tokens, start, end }: CssValue): string[] {
  const out: string[] = [];
  for (let index = start; index < end; index += 1) {
    const token = tokens[index] as CSSToken;
    if (token[0] !== TokenType.Function || token[4].value.toLowerCase() !== 'var') continue;
    const name = tokens[solid(tokens, index + 1, end)];
    if (name?.[0] === TokenType.Ident) out.push(name[4].value);
  }
  return out;
}

/** True when a value is one colour or one variable and nothing beside it. */
export function isSingle({ tokens, start, end }: CssValue): boolean {
  const first = solid(tokens, start, end);
  const token = tokens[first];
  if (first >= end || token === undefined) return false;
  let last = first;
  if (token[0] === TokenType.Function) {
    if (!/^(?:var|rgba?|hsla?)$/i.test(token[4].value)) return false;
    last = closeOf(tokens, first, end);
  }
  return solid(tokens, last + 1, end) >= end;
}

/** The variables of the page, and colours read with them. The map keeps names such as `__proto__` harmless. */
export class Colors {
  readonly #variables: ReadonlyMap<string, CssValue>;
  /** By the steps that are left: each variable is worked out once for each. */
  readonly #known: Map<string, string | null>[] = Array.from(
    { length: MAX_VARIABLE_STEPS + 1 },
    () => new Map(),
  );

  constructor(variables: ReadonlyMap<string, CssValue>) {
    this.#variables = variables;
  }

  /** The first colour in a value; `CLEAR` when all it has is see-through; null when it has none. */
  first(value: CssValue, steps = MAX_VARIABLE_STEPS): string | null {
    const { tokens, start, end } = value;
    let found: string | null = null;
    let index = start;
    while (index < end) {
      const token = tokens[index] as CSSToken;
      let color: string | null = null;
      if (token[0] === TokenType.Hash) color = fromHash(token[4].value);
      else if (token[0] === TokenType.Ident) {
        color = NAMES.get(token[4].value.toLowerCase()) ?? null;
      } else if (token[0] === TokenType.Function) {
        const name = token[4].value.toLowerCase();
        if (name === 'var') {
          const at = solid(tokens, index + 1, end);
          const variable = tokens[at];
          if (variable?.[0] === TokenType.Ident && this.#variables.has(variable[4].value)) {
            color = this.#resolve(variable[4].value, steps);
            index = closeOf(tokens, index, end);
          } else {
            // Not set: what follows the comma stands in for it and is read next.
            index = at;
          }
        } else if (COLOR_FUNCTIONS.has(name)) {
          const close = closeOf(tokens, index, end);
          color = this.#numbers(name, { tokens, start: index + 1, end: close }, steps);
          index = close;
        } else if (!name.endsWith('gradient')) {
          index = closeOf(tokens, index, end);
        }
      }
      if (color !== null) {
        if (color !== CLEAR) return color;
        found = CLEAR;
      }
      index += 1;
    }
    return found;
  }

  #resolve(name: string, steps: number): string | null {
    const value = this.#variables.get(name);
    const known = this.#known[steps];
    if (steps === 0 || value === undefined || known === undefined) return null;
    const before = known.get(name);
    if (before !== undefined) return before;
    const color = this.first(value, steps - 1);
    known.set(name, color);
    return color;
  }

  #numbers(name: string, value: CssValue, steps: number): string | null {
    const parts: (CSSToken | null)[] = [];
    let left = MAX_COLOR_TOKENS;
    /** Puts the tokens of a value into `parts`, variables replaced; false when it cannot. */
    const spread = ({ tokens, start, end }: CssValue, deeper: number): boolean => {
      /** Open `var(` whose replacement is being read. */
      let open = 0;
      for (let index = start; index < end; index += 1) {
        left -= 1;
        if (left < 0) return false;
        const token = tokens[index] as CSSToken;
        if (token[0] === TokenType.Whitespace || token[0] === TokenType.Comment) continue;
        if (token[0] === TokenType.CloseParen && open > 0) {
          open -= 1;
          continue;
        }
        if (token[0] !== TokenType.Function) {
          parts.push(token);
          continue;
        }
        if (token[4].value.toLowerCase() !== 'var') return false;
        const at = solid(tokens, index + 1, Math.min(end, index + left));
        const variable = tokens[at];
        if (variable?.[0] !== TokenType.Ident) return false;
        const target = this.#variables.get(variable[4].value);
        if (target !== undefined) {
          if (deeper === 0 || !spread(target, deeper - 1)) return false;
          const close = closeOf(tokens, index, Math.min(end, index + left));
          left -= close - index;
          index = close;
          continue;
        }
        const comma = solid(tokens, at + 1, Math.min(end, at + left));
        if (tokens[comma]?.[0] === TokenType.Comma) {
          open += 1;
          index = comma;
        } else {
          parts.push(null);
          index = comma;
        }
      }
      return true;
    };
    return spread(value, steps) ? fromNumbers(name, parts) : null;
  }
}
