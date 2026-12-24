// What a page's own style says about whether a person can see its text (docs/design/
// part-40-documents.md, D8). Only a small part of CSS is read: the declarations on an element, and
// the rules of `<style>` whose selector is one tag, class or id, or `*`. A rule with a combined
// selector or under a condition that not every screen meets (`@media print`, a width) counts as not
// written; so does a value that cannot be worked out here, such as `var()`.
import { COLOR_NAMES } from './html-colors.ts';

/** Text smaller than this, in points, is not seen. */
const MIN_POINTS = 2;
/** Colours that differ by no more in each channel look the same: 240 on white is not seen. */
const SAME_COLOR = 15;
/** So is black on white that is no more solid than this. */
const MIN_OPACITY = SAME_COLOR / 255;

interface Color {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}
const WHITE: Color = { red: 255, green: 255, blue: 255, alpha: 1 };
const BLACK: Color = { red: 0, green: 0, blue: 0, alpha: 1 };
const CLEAR: Color = { red: 0, green: 0, blue: 0, alpha: 0 };

/** A length: points, or a part of the size of the text around it or of the page's. */
interface Size {
  value: number;
  of: 'points' | 'around' | 'page';
}

interface Values {
  display: string;
  visibility: 'visible' | 'hidden' | 'inherit';
  opacity: number;
  'font-size': Size | 'inherit';
  /** Null: the colour of the browser. */
  color: Color | null | 'inherit';
  /** `text`: that of its own text. */
  'background-color': Color | 'text';
  'background-image': boolean;
  /** True for `hidden` and `clip`. */
  overflow: boolean;
  /** True when nothing fits in it. */
  width: boolean;
  height: boolean;
  'max-width': boolean;
  'max-height': boolean;
  /** True when it gives room. */
  'min-width': boolean;
  'min-height': boolean;
  'padding-top': boolean;
  'padding-bottom': boolean;
  /** True when it takes the element out of the line of text. */
  position: boolean;
  /** True when line ends of the source are line ends of the page. */
  'white-space': boolean;
  /** Over `color`: the colour the letters are filled with. */
  fill: Color | null | 'inherit';
  /** True when the letters are filled with the ground. */
  'background-clip': boolean;
  /** True when `offset` counts: every `position` but `static`. */
  placed: boolean;
  /** Each true when it takes the text away from the page, whatever is said of the text in it. */
  left: boolean;
  top: boolean;
  right: boolean;
  bottom: boolean;
  'margin-left': boolean;
  'margin-top': boolean;
  'text-indent': boolean;
  transform: boolean;
  scale: boolean;
  zoom: boolean;
  clip: boolean;
  'clip-path': boolean;
  'content-visibility': boolean;
  filter: boolean;
}
const OFFSETS = ['left', 'top', 'right', 'bottom'] as const;
const TAKES_AWAY = [
  ...(['margin-left', 'margin-top', 'text-indent', 'transform', 'scale', 'zoom'] as const),
  ...(['clip', 'clip-path', 'content-visibility', 'filter'] as const),
];
type Declared = { [K in keyof Values]?: { value: Values[K]; rank: number } };
type Declaration = {
  [K in keyof Values]: { name: K; value: Values[K]; important: boolean };
}[keyof Values];

// ---------- reading CSS ----------

const OPENS: ReadonlyMap<string, string> = new Map([
  ['(', ')'],
  ['[', ']'],
  ['{', '}'],
]);

/** The index of the first of `stops` in `css` that stands in no bracket, or the end. */
function until(css: string, from: number, stops: string): number {
  const open: string[] = [];
  for (let i = from; i < css.length; i++) {
    const letter = css[i] as string;
    if (letter === '\\') {
      i++;
      continue;
    }
    if (open.length === 0 && stops.includes(letter)) return i;
    const close = OPENS.get(letter);
    if (close) open.push(close);
    else if (letter === open.at(-1)) open.pop();
  }
  return css.length;
}

/** `css` without comments, strings and addresses, in which any sign can stand. */
function bare(css: string): string {
  if (!/["'(]|\/\*/.test(css)) return css;
  let out = '';
  let kept = 0;
  const skip = (from: number, to: number, instead: string) => {
    out += css.slice(kept, from) + instead;
    kept = to;
  };
  for (let i = 0; i < css.length; i = Math.max(i + 1, kept)) {
    const letter = css[i];
    if (letter === '\\') i++;
    else if (letter === '"' || letter === "'") {
      let end = i + 1;
      while (end < css.length && css[end] !== letter && css[end] !== '\n') {
        end += css[end] === '\\' ? 2 : 1;
      }
      skip(i, end + 1, '""');
    } else if (letter === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      skip(i, end < 0 ? css.length : end + 2, ' ');
    } else if (letter === '(' && css.slice(Math.max(0, i - 3), i).toLowerCase() === 'url') {
      let start = i + 1;
      while (/\s/.test(css[start] ?? '')) start++;
      if (css[start] === '"' || css[start] === "'") continue;
      const end = css.indexOf(')', start);
      skip(i, end < 0 ? css.length : end + 1, '()');
    }
  }
  return out + css.slice(kept);
}

/** Letters can be written by their number: `n\6fne`. */
const withoutEscapes = (text: string): string =>
  text.includes('\\')
    ? text.replace(/\\(?:([0-9a-f]{1,6})\s?|([\s\S]))/gi, (_, hex?: string, letter?: string) => {
        const code = hex ? Number.parseInt(hex, 16) : 0;
        return letter ?? (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd');
      })
    : text;

/** What `css`, the inside of a rule or of a `style` attribute, declares; `css` is `bare`. */
function declarations(css: string): Declaration[] {
  const found: Declaration[] = [];
  for (let at = 0; at < css.length; ) {
    const end = until(css, at, ';{');
    if (css[end] === '{') {
      // A rule inside of the rule.
      at = until(css, end + 1, '}') + 1;
      continue;
    }
    const one = css.slice(at, end);
    const colon = one.indexOf(':');
    if (colon >= 0) {
      const name = withoutEscapes(one.slice(0, colon)).trim().toLowerCase();
      const said = withoutEscapes(one.slice(colon + 1))
        .trim()
        .toLowerCase();
      // Without a pattern: one that begins with `\s*` takes hours for a value of many spaces.
      const mark = said.lastIndexOf('!');
      const important = mark >= 0 && said.slice(mark + 1).trim() === 'important';
      understand(name, important ? said.slice(0, mark).trimEnd() : said, important, found);
    }
    at = end + 1;
  }
  return found;
}

const DISPLAYS = new Set(
  (
    'none contents block inline flow flow-root inline-block flex inline-flex grid inline-grid ' +
    'table inline-table table-row-group table-header-group table-footer-group table-row ' +
    'table-cell table-column-group table-column table-caption list-item run-in ruby math ' +
    '-webkit-box -webkit-inline-box -webkit-flex -webkit-inline-flex'
  ).split(' '),
);
const FOR_ALL = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
/** The words of `background` that name no colour and no picture. */
const PLACING =
  /^(?:none|(?:no-)?repeat(?:-[xy])?|space|round|scroll|fixed|local|top|bottom|left|right|center|cover|contain|auto|(?:border|padding|content)-box|text|[-+.\d]+(?:%|[a-z]+)?|calc\(.*\)|\/)$/;

/** Adds the declarations that `name: value` makes. One that is not understood makes none, as in a
 * browser: then the one before it holds. */
function understand(name: string, value: string, important: boolean, into: Declaration[]): void {
  const add = <K extends keyof Values>(key: K, of: Values[K] | undefined) => {
    if (of !== undefined) into.push({ name: key, value: of, important } as Declaration);
  };
  const forAll = FOR_ALL.has(value);
  switch (name) {
    case '-webkit-text-fill-color':
      if (forAll) add('fill', value === 'initial' ? null : 'inherit');
      else add('fill', value === 'currentcolor' ? null : colorOf(value));
      break;
    case 'background-clip':
    case '-webkit-background-clip':
      add('background-clip', value === 'text');
      break;
    case 'left':
    case 'top':
    case 'right':
    case 'bottom':
    case 'margin-left':
    case 'margin-top':
    case 'text-indent':
      add(name, isFarOff(value));
      break;
    case 'margin': {
      const [top = '', right = top, , left = right] = value.split(/\s+/);
      add('margin-top', isFarOff(top));
      add('margin-left', isFarOff(left));
      break;
    }
    case 'transform':
      add(
        name,
        callsOf(value).some(({ called, given }) =>
          called.startsWith('scale')
            ? given.slice(0, 2).some(isNearNothing)
            : called.startsWith('translate') && given.some(isFarOff),
        ),
      );
      break;
    case 'scale':
      add(name, value.split(/\s+/).some(isNearNothing));
      break;
    case 'zoom':
      add(name, isNearNothing(value));
      break;
    case 'clip':
      add(name, isShut(value));
      break;
    case 'clip-path':
      add(name, isCutAway(value));
      break;
    case 'content-visibility':
      add(name, value === 'hidden');
      break;
    case 'filter':
      add(
        name,
        (part(/\bopacity\(([^()]*)\)/.exec(value)?.[1]?.trim() ?? '', 1) ?? 1) <= MIN_OPACITY,
      );
      break;
    case 'display':
      if (forAll) add(name, value === 'initial' || value === 'unset' ? 'inline' : '');
      else if (value !== '' && value.split(/\s+/).every((word) => DISPLAYS.has(word))) {
        add(name, value.split(/\s+/)[0]);
      }
      break;
    case 'visibility':
      if (forAll) add(name, value === 'initial' ? 'visible' : 'inherit');
      else if (value === 'visible') add(name, value);
      else if (value === 'hidden' || value === 'collapse') add(name, 'hidden');
      break;
    case 'opacity':
      if (forAll) add(name, 1);
      else add(name, part(value, 1));
      break;
    case 'font-size':
      if (forAll) add(name, value === 'initial' ? points(12) : 'inherit');
      else add(name, sizeOf(value));
      break;
    case 'font':
      if (forAll) add('font-size', value === 'initial' ? points(12) : 'inherit');
      else {
        // The size stands before the line height and the name of the font; `700` is a weight.
        const words = value.split(/\s*\/\s*|\s+/).filter((word) => !/^[1-9]\d*$/.test(word));
        add(
          'font-size',
          words.map(sizeOf).find((size) => size !== undefined),
        );
      }
      break;
    case 'color':
      if (forAll) add(name, value === 'initial' ? null : 'inherit');
      else if (value === 'currentcolor') add(name, 'inherit');
      else add(name, colorOf(value));
      break;
    case 'background-color':
      add(name, forAll ? CLEAR : groundOf(value));
      break;
    case 'background-image': {
      const flat = flatGradient(value);
      if (flat) add('background-color', flat);
      add(name, !flat && value.includes('('));
      break;
    }
    case 'background': {
      let color: Color | 'text' | undefined;
      let picture = false;
      if (!forAll) {
        for (const word of wordsOf(value)) {
          const named = groundOf(word) ?? flatGradient(word);
          if (named) color = named;
          else if (/^(?:url|image|image-set|[a-z-]+-gradient|[a-z-]+-image-set)\(/.test(word)) {
            picture = true;
          } else if (!PLACING.test(word)) return;
        }
      }
      add('background-color', color ?? CLEAR);
      add('background-image', picture);
      break;
    }
    case 'overflow':
      add(name, /^(?:hidden|clip)\b/.test(value));
      break;
    case 'width':
    case 'max-width':
    case 'height':
    case 'max-height': {
      const size = sizeOf(value);
      add(name, size !== undefined && size.value < (size.of === 'points' ? MIN_POINTS : 1e-9));
      break;
    }
    case 'min-width':
    case 'min-height': {
      // A part of a height that nobody said is nothing.
      const { value: least, of } = sizeOf(value) ?? points(0);
      add(name, of === 'points' ? least >= MIN_POINTS : name === 'min-width' && least >= 0.1);
      break;
    }
    case 'padding': {
      const [top = '', , bottom = top] = value.split(/\s+/);
      add('padding-top', !/^0\D*$/.test(top));
      add('padding-bottom', !/^0\D*$/.test(bottom));
      break;
    }
    case 'padding-top':
    case 'padding-bottom':
      add(name, !/^0\D*$/.test(value));
      break;
    case 'position':
      add(name, value === 'absolute' || value === 'fixed');
      add('placed', !forAll && value !== 'static');
      break;
    case 'white-space':
      if (value === 'inherit' || value === 'unset') break;
      add(name, /^(?:pre|pre-wrap|pre-line|break-spaces)$/.test(value));
      break;
  }
}

/** The words of a value; brackets hold one together. */
function wordsOf(value: string): string[] {
  const words: string[] = [];
  for (let at = 0; at < value.length; ) {
    const end = until(value, at, ' \t\n\r\f,/');
    if (end > at) words.push(value.slice(at, end));
    at = end + 1;
  }
  return words;
}

const points = (value: number): Size => ({ value, of: 'points' });

/** Points of a unit; a percent of the window is taken as that of a window of 800 pixels. */
const UNITS: ReadonlyMap<string, number> = new Map([
  ['', 0.75],
  ['px', 0.75],
  ['pt', 1],
  ['pc', 12],
  ['in', 72],
  ['cm', 72 / 2.54],
  ['mm', 72 / 25.4],
  ['q', 72 / 101.6],
  ['vw', 6],
  ['vh', 6],
  ['vmin', 6],
  ['vmax', 6],
]);
const FONT_SIZES =
  /^(?:(?:xx|x)-small|small|medium|large|(?:x|xx|xxx)-large|-webkit-xxx-large|math)$/;

/** Farther than any page is wide, in points, to the side or up. */
const FAR_OFF = 500;

function isFarOff(value: string): boolean {
  if (!value.startsWith('-')) return false;
  const size = sizeOf(value.slice(1));
  return size !== undefined && size.value * (size.of === 'points' ? 1 : 12) >= FAR_OFF;
}

/** A factor that leaves nothing to be read of a text of any usual size; a negative one turns it. */
const isNearNothing = (value: string): boolean => (part(value.replace(/^-/, ''), 1) ?? 1) < 0.1;

/** `translate(-9999px, 0) scale(0)` by its parts. */
const callsOf = (value: string): { called: string; given: string[] }[] =>
  [...value.matchAll(/([a-z\d]+)\(([^()]*)\)/g)].map(([, called = '', given = '']) => ({
    called,
    given: given.split(',').map((one) => one.trim()),
  }));

/** A shape of `clip-path` with nothing in it. */
function isCutAway(value: string): boolean {
  const [{ called = '', given = [] } = {}] = callsOf(value);
  const words = (given[0] ?? '').split(/\s+/);
  if (called === 'polygon') return given.every((point) => /^0(?:px|%)? +0(?:px|%)?$/.test(point));
  if (called === 'circle' || called === 'ellipse') return /^0(?:px|%)?$/.test(words[0] ?? '');
  if (called !== 'inset') return false;
  const sides = words.slice(0, Math.max(0, `${words} round`.split(/[ ,]/).indexOf('round')));
  const [top = 0, right = top, bottom = top, left = right] = sides.map((side) =>
    side.endsWith('%') ? Number.parseFloat(side) : 0,
  );
  return top + bottom >= 100 || right + left >= 100;
}

/** `rect(top, right, bottom, left)` with nothing between two of its sides. */
function isShut(value: string): boolean {
  const sides =
    /^rect\(([^()]*)\)$/
      .exec(value)?.[1]
      ?.split(/[\s,]+/)
      .filter(Boolean) ?? [];
  const [top, right, bottom, left] = sides.map((side) => sizeOf(side)?.value ?? Number.NaN);
  if (sides.length !== 4) return false;
  const isLess = (to: number | undefined, from: number | undefined) =>
    (to as number) - (from as number) < MIN_POINTS;
  return isLess(bottom, top) || isLess(right, left);
}

/** In a pattern no two parts beside each other take the same digits: a number of a million of them
 * would be tried in every way to divide it. */
function sizeOf(given: string): Size | undefined {
  // `calc()` around one size is that size.
  const value = /^calc\(([^()]*)\)$/.exec(given)?.[1]?.trim() ?? given;
  if (FONT_SIZES.test(value)) return points(12);
  if (value === 'smaller') return { value: 1 / 1.2, of: 'around' };
  if (value === 'larger') return { value: 1.2, of: 'around' };
  const [, digits = '', unit = ''] =
    /^\+?(\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?([a-z]*|%)$/.exec(value) ?? [];
  if (digits === '') return undefined;
  const number = Number.parseFloat(value);
  const inPoints = UNITS.get(unit);
  if (inPoints !== undefined) return points(number * inPoints);
  if (unit === '%') return { value: number / 100, of: 'around' };
  if (unit === 'em') return { value: number, of: 'around' };
  if (unit === 'ex' || unit === 'ch') return { value: number / 2, of: 'around' };
  if (unit === 'rem') return { value: number, of: 'page' };
  return undefined;
}

/** A number or a percentage as a number from 0 to `whole`. */
function part(value: string, whole: number): number | undefined {
  if (!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?%?$/.test(value)) return undefined;
  const number = Number.parseFloat(value) * (value.endsWith('%') ? whole / 100 : 1);
  return Math.min(whole, Math.max(0, number));
}

function hexColor(digits: string): Color | undefined {
  if (!/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(digits)) return undefined;
  const long = digits.length > 4 ? digits : digits.replace(/./g, '$&$&');
  const channel = (at: number) => Number.parseInt(long.slice(at, at + 2) || 'ff', 16);
  return { red: channel(0), green: channel(2), blue: channel(4), alpha: channel(6) / 255 };
}

const channelsOf = (color: Color): number[] => [color.red, color.green, color.blue];
const isAlike = (one: Color, two: Color): boolean =>
  channelsOf(one).every(
    (value, i) => Math.abs(value - (channelsOf(two)[i] as number)) <= SAME_COLOR,
  );

/** The colour of a gradient from one colour to the same. */
function flatGradient(value: string): Color | undefined {
  const inside = /^[a-z-]*gradient\((.*)\)$/.exec(value)?.[1];
  if (inside === undefined) return undefined;
  const [first, ...others] = wordsOf(inside).flatMap((word) => colorOf(word) ?? []);
  return first && others.every((one) => one.alpha === first.alpha && isAlike(one, first))
    ? first
    : undefined;
}

/** The ways to write a colour that later browsers know. Of those by lightness only a grey one, white
 * and black among them, is worked out: a colour is seen on any ground but its own. */
function laterColor(value: string): Color | undefined {
  const [, kind = '', inside = ''] =
    /^(hwb|(?:ok)?lab|(?:ok)?lch|color)\(([^()]*)\)$/.exec(value) ?? [];
  const words = inside.split(/[\s,/]+/).filter((word) => word !== '');
  const space = kind === 'color' ? words.shift() : '';
  if (words.length < 3 || words.length > 4) return undefined;
  const alpha = part(words[3] ?? '1', 1);
  if (alpha === undefined) return undefined;
  const all = (channel: number): Color => {
    const value8 = 255 * Math.min(1, Math.max(0, channel));
    return { red: value8, green: value8, blue: value8, alpha };
  };
  if (kind === 'color') {
    if (space !== 'srgb' && space !== 'display-p3') return undefined;
    const [red, green, blue] = words.map((word) => part(word, 1));
    if (red === undefined || green === undefined || blue === undefined) return undefined;
    return { red: 255 * red, green: 255 * green, blue: 255 * blue, alpha };
  }
  const [first, second, third] = words.map((word) => Number.parseFloat(word)) as number[];
  if (kind === 'hwb') {
    const [white, black] = [(second as number) / 100, (third as number) / 100];
    if (white + black >= 1) return all(white / (white + black));
    const pure = colorOf(`hsl(${first} 100% 50%)`);
    if (!pure) return undefined;
    const part8 = (value: number) => value * (1 - white - black) + 255 * white;
    return { red: part8(pure.red), green: part8(pure.green), blue: part8(pure.blue), alpha };
  }
  // Of 1 or of 100 %; the others of 100 either way.
  const isOk = kind.startsWith('ok');
  const light = (first as number) / (isOk && !words[0]?.endsWith('%') ? 1 : 100);
  if (light >= 1) return all(1);
  if (light <= 0) return all(0);
  const colorful = kind.endsWith('lch') ? [second] : [second, third];
  if (colorful.some((one) => !(Math.abs(one as number) <= (isOk ? 0.01 : 2)))) return undefined;
  // https://www.w3.org/TR/css-color-4/#color-conversion-code
  const linear = isOk ? light ** 3 : ((100 * light + 16) / 116) ** 3;
  return all(linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055);
}

/** A colour as CSS writes it, in lower case. */
function colorOf(value: string): Color | undefined {
  if (value === 'transparent') return CLEAR;
  if (value.startsWith('#')) return hexColor(value.slice(1));
  const named = COLOR_NAMES.get(value);
  if (named) return hexColor(named);
  const [, kind, inside = ''] = /^(rgb|hsl)a?\(([^()]*)\)$/.exec(value) ?? [];
  if (!kind) return laterColor(value);
  const parts = inside.split(/[\s,/]+/).filter((word) => word !== '');
  if (parts.length < 3 || parts.length > 4) return undefined;
  const alpha = part(parts[3] ?? '1', 1);
  if (alpha === undefined) return undefined;
  if (kind === 'rgb') {
    const [red, green, blue] = parts.map((word) => part(word, 255));
    if (red === undefined || green === undefined || blue === undefined) return undefined;
    return { red, green, blue, alpha };
  }
  const hue = Number.parseFloat(parts[0] as string);
  const [saturation, light] = parts.slice(1, 3).map((word) => part(word.replace(/%?$/, '%'), 1));
  if (Number.isNaN(hue) || saturation === undefined || light === undefined) return undefined;
  // https://www.w3.org/TR/css-color-4/#hsl-to-rgb
  const channel = (n: number) => {
    const k = (((n + hue / 30) % 12) + 12) % 12;
    return (
      255 *
      (light - saturation * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
    );
  };
  return { red: channel(0), green: channel(8), blue: channel(4), alpha };
}

const groundOf = (value: string): Color | 'text' | undefined =>
  value === 'currentcolor' ? 'text' : colorOf(value);

/** A colour of `<font color>` or `bgcolor`, where any text names one: `ffffff` is white
 * (https://html.spec.whatwg.org/multipage/common-microsyntaxes.html#rules-for-parsing-a-legacy-colour-value). */
function attributeColor(given: string): Color | undefined {
  const value = given.trim().toLowerCase();
  if (value === '' || value === 'transparent') return undefined;
  const named = COLOR_NAMES.get(value);
  if (named) return hexColor(named);
  if (/^#[\da-f]{3}$/.test(value)) return hexColor(value.slice(1));
  let digits = value
    .replace(/^#/, '')
    .slice(0, 128)
    .replace(/[^\da-f]/g, '0');
  while (digits.length === 0 || digits.length % 3 !== 0) digits += '0';
  const length = digits.length / 3;
  let parts = [0, 1, 2].map((i) => digits.slice(i * length, (i + 1) * length).slice(-8));
  while ((parts[0] as string).length > 2 && parts.every((one) => one.startsWith('0'))) {
    parts = parts.map((one) => one.slice(1));
  }
  return hexColor(parts.map((one) => one.slice(0, 2).padStart(2, '0')).join(''));
}

// ---------- which declaration holds ----------

/** Attributes of the page's language stand below every rule, a `style` attribute above them. */
const LEVELS = { attribute: 0, tag: 1, class: 2, id: 3, style: 4 };
const LEVEL = 2 ** 40;

function put<K extends keyof Values>(into: Declared, name: K, value: Values[K], rank: number) {
  if (rank >= (into[name]?.rank ?? 0)) into[name] = { value, rank } as Declared[K];
}

/** `!important` stands above everything without it. */
const rankOf = (level: number, order: number, important: boolean): number =>
  (level + (important ? 8 : 0)) * LEVEL + order;

/** Every screen is as wide and high as this, and none wider or higher than that; in points. */
const LEAST_SCREEN = 240;
const MOST_SCREEN = 3_000;

/** `screen`, or a condition that every screen meets, such as `(min-width: 1px)`. */
function isMet(condition: string): boolean {
  if (/^(?:only\s+)?(?:all|screen)$/.test(condition)) return true;
  const [, bound = '', size = ''] =
    /^\(\s*(min|max)-(?:width|height)\s*:([^():]*)\)$/.exec(condition) ?? [];
  const { value, of } = sizeOf(size.trim()) ?? { value: Number.NaN, of: 'points' };
  const length = value * (of === 'points' ? 1 : 12);
  return bound === 'min' ? length <= LEAST_SCREEN : length >= MOST_SCREEN;
}

/** True for a `media` attribute or the words after `@media` that hold on any screen. */
export const isForScreens = (media: string): boolean =>
  media.trim() === '' ||
  media.split(',').some((query) =>
    query
      .trim()
      .toLowerCase()
      .split(/\sand\s/)
      .every((condition) => isMet(condition.trim())),
  );

/** An `@` block whose rules hold. What it asks for (`@supports`) every browser is taken to have. */
const holds = (head: string): boolean =>
  (/^@media\b/i.test(head) && isForScreens(head.slice(6))) ||
  /^@layer\b/i.test(head) ||
  (/^@supports\b/i.test(head) && !/\bnot\b/i.test(head));

/** The rules of a page's `<style>` elements whose selector is one tag, class or id. */
export class StyleSheet {
  /** By selector: `p`, `.small`, `#top`, in small letters: a page without a doctype asks for that,
   * and nobody tells two classes apart by their capitals. */
  readonly #rules = new Map<string, Declared>();
  #order = 0;

  add(text: string): void {
    const css = bare(text);
    for (let at = 0; at < css.length; ) {
      const [gap = ''] = /^(?:\s|\}|<!--|-->)*/.exec(css.slice(at, at + 1000)) ?? [];
      if (gap !== '') {
        // Also the end of an `@` block whose rules were taken.
        at += gap.length;
        continue;
      }
      const isAt = css[at] === '@';
      const open = until(css, at, isAt ? ';{}' : '{}');
      if (css[open] !== '{') {
        at = open + 1;
        continue;
      }
      const head = css.slice(at, open);
      if (isAt && holds(head)) {
        at = open + 1;
        continue;
      }
      const end = until(css, open + 1, '}');
      if (!isAt) this.#rule(head, css.slice(open + 1, end));
      at = end + 1;
    }
  }

  #rule(selectors: string, body: string): void {
    const names = selectors.split(',').flatMap((selector) => {
      const name = selector.trim();
      if (name === '*') return [name];
      const signs = name.replace(/\\(?:[0-9a-f]{1,6}\s?|[\s\S])/gi, 'x');
      return /^[.#]?[^\s.#:[\](){}>+~*&|"@%]+$/.test(signs)
        ? [withoutEscapes(name).toLowerCase()]
        : [];
    });
    if (names.length === 0) return;
    const declared: Declared = {};
    this.#order++;
    for (const { name, value, important } of declarations(body)) {
      put(declared, name, value, rankOf(0, this.#order, important));
    }
    if (Object.keys(declared).length === 0) return;
    for (const name of names) {
      const level =
        name === '*'
          ? LEVELS.attribute
          : name[0] === '.'
            ? LEVELS.class
            : name[0] === '#'
              ? LEVELS.id
              : LEVELS.tag;
      const rule = this.#rules.get(name) ?? {};
      raise(rule, declared, level);
      this.#rules.set(name, rule);
    }
  }

  /** What holds for an element. */
  of(name: string, attributes: Attributes): Declared {
    const { id, class: classes, style } = attributes;
    const declared: Declared = {};
    const take = (selector: string) => {
      const rule = this.#rules.get(selector);
      if (rule) raise(declared, rule, 0);
    };
    if (this.#rules.size > 0) {
      take('*');
      take(name);
      if (classes) for (const one of classes.toLowerCase().split(/\s+/)) take(`.${one}`);
      if (id) take(`#${id.toLowerCase()}`);
    }
    if (style) {
      for (const { name, value, important } of declarations(bare(style))) {
        put(declared, name, value, rankOf(LEVELS.style, 0, important));
      }
    }
    return declared;
  }
}

/** Puts each of `from` into `into`, `level` levels higher, where it outranks what is there. */
function raise(into: Declared, from: Declared, level: number): void {
  for (const name of Object.keys(from) as (keyof Values)[]) {
    const given = from[name];
    if (given) put(into, name, given.value, given.rank + level * LEVEL);
  }
}

// ---------- how an element looks ----------

/** The attributes that are kept; the tree reads no others. */
const KEPT = [
  ...(['id', 'class', 'style', 'hidden', 'open', 'popover', 'href', 'media', 'type'] as const),
  ...(['color', 'size', 'text', 'bgcolor', 'background', 'colspan', 'rowspan'] as const),
];
export type Attributes = { [K in (typeof KEPT)[number]]?: string };
export const ATTRIBUTES: ReadonlySet<string> = new Set(KEPT);

/** What an element hands on to the elements in it, and what follows from it for its text. */
export interface Look {
  /** Takes no room: the page looks as if it were not there. */
  readonly none: boolean;
  /** Its text is not seen. */
  readonly hidden: boolean;
  /** Line ends of the source are line ends of the page. */
  readonly breaks: boolean;
  /** Cut off or see-through, which no element in it can take back. */
  readonly gone: boolean;
  readonly opacity: number;
  readonly invisible: boolean;
  /** In points; `page` is that of the whole page. */
  readonly size: number;
  readonly page: number;
  /** Null: the colour of the browser, taken as one that can be read. */
  readonly color: Color | null;
  /** The colour the letters are filled with in place of `color`; null when none is said. */
  readonly fill: Color | null;
  /** Null: none was said, so the page is white. */
  readonly ground: Color | 'picture' | null;
}

export const PAGE: Look = {
  none: false,
  hidden: false,
  breaks: false,
  gone: false,
  opacity: 1,
  invisible: false,
  size: 12,
  page: 12,
  color: null,
  fill: null,
  ground: null,
};

/** Browsers show nothing of what stands in them. */
const NEVER_SHOWN = new Set(
  (
    'noscript noembed noframes iframe object audio video canvas datalist rp annotation ' +
    'annotation-xml'
  ).split(' '),
);
/** They do not take over the colour and the size of the text around them. */
const OWN_LETTERS = new Set(['button', 'select', 'textarea', 'input']);
const HAS_GROUND = new Set(['body', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th']);
/** Their height grows with what stands in them. */
const GROWS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption']);

function mix(over: Color, under: Color): Color {
  const { alpha } = over;
  const channel = (a: number, b: number) => a * alpha + b * (1 - alpha);
  return {
    red: channel(over.red, under.red),
    green: channel(over.green, under.green),
    blue: channel(over.blue, under.blue),
    alpha: 1,
  };
}

/** How the element `name` looks inside of `around`, and its own `display` ('' when nobody said).
 * `block`: it is a block unless its style says other. */
export function lookOf(
  around: Look,
  name: string,
  attributes: Attributes,
  sheet: StyleSheet,
  block: boolean,
): { look: Look; display: string } {
  const own = sheet.of(name, attributes);
  let { color, size, ground } = around;

  // What the browser and the attributes say.
  if (OWN_LETTERS.has(name) || (name === 'a' && attributes.href !== undefined)) color = null;
  if (OWN_LETTERS.has(name)) size = 10;
  if (name === 'font') {
    color = attributeColor(attributes.color ?? '') ?? color;
    if (/^\s*[-+]?\d/.test(attributes.size ?? '')) size = 12;
  }
  if (name === 'body') color = attributeColor(attributes.text ?? '') ?? color;
  let backColor: Color | 'text' | undefined;
  let picture = false;
  if (HAS_GROUND.has(name)) {
    backColor = attributeColor(attributes.bgcolor ?? '');
    picture = Boolean(attributes.background?.trim());
  }

  // What the style says.
  const saidSize = own['font-size']?.value;
  if (saidSize === 'inherit') size = around.size;
  else if (saidSize) {
    const of = { points: 1, around: around.size, page: around.page }[saidSize.of];
    size = saidSize.value * of;
  }
  const saidColor = own.color?.value;
  if (saidColor === 'inherit') color = around.color;
  else if (saidColor !== undefined) color = saidColor;
  backColor = own['background-color']?.value ?? backColor;
  picture = own['background-image']?.value ?? picture;
  if (backColor === 'text') {
    color ??= BLACK;
    backColor = color;
  }
  if (backColor && backColor.alpha > 0) {
    // A colour under a picture is what shows when there is no picture.
    if (backColor.alpha === 1 || ground !== 'picture') {
      ground = mix(backColor, ground === 'picture' ? WHITE : (ground ?? WHITE));
    }
  } else if (picture) ground = 'picture';
  let fill = own.fill?.value === undefined ? around.fill : own.fill.value;
  if (fill === 'inherit') fill = around.fill;
  if (own['background-clip']?.value && (picture || backColor)) {
    // Letters cut out of a picture: they are seen, and what is behind them is that of the element
    // around.
    ({ ground } = around);
    color = null;
    fill = null;
  }

  const display = own.display?.value ?? '';
  const visibility = own.visibility?.value ?? 'inherit';
  const isBox =
    !GROWS.has(name) &&
    (block ? display !== 'inline' : !/^(?:inline|contents|)$/.test(display) || own.position?.value);
  const clipped =
    isBox &&
    own.overflow?.value &&
    (((own.width?.value || own['max-width']?.value) && !own['min-width']?.value) ||
      ((own.height?.value || own['max-height']?.value) &&
        !own['min-height']?.value &&
        !own['padding-top']?.value &&
        !own['padding-bottom']?.value));
  const isAway =
    TAKES_AWAY.some((name) => own[name]?.value) ||
    (own.placed?.value && OFFSETS.some((name) => own[name]?.value));
  const opacity = around.opacity * (own.opacity?.value ?? 1);

  const look = {
    none:
      around.none ||
      display === 'none' ||
      attributes.hidden !== undefined ||
      NEVER_SHOWN.has(name) ||
      (name === 'dialog' && attributes.open === undefined && display === '') ||
      (attributes.popover !== undefined && display === ''),
    breaks: own['white-space']?.value ?? (around.breaks || name === 'pre' || name === 'textarea'),
    gone: around.gone || Boolean(clipped || isAway) || opacity <= MIN_OPACITY,
    opacity,
    invisible: visibility === 'inherit' ? around.invisible : visibility === 'hidden',
    size,
    page: name === 'html' ? size : around.page,
    color,
    fill,
    ground,
  };
  const hidden =
    look.none || look.gone || look.invisible || size < MIN_POINTS || isPale(fill ?? color, ground);
  return { look: { ...look, hidden }, display };
}

/** Text in `color` cannot be told from what is behind it. */
function isPale(color: Color | null, ground: Look['ground']): boolean {
  if (color === null) return false;
  if (ground === 'picture') return color.alpha <= MIN_OPACITY;
  const behind = ground ?? WHITE;
  const seen = mix(color, behind);
  return (['red', 'green', 'blue'] as const).every(
    (channel) => Math.abs(seen[channel] - behind[channel]) <= SAME_COLOR,
  );
}
