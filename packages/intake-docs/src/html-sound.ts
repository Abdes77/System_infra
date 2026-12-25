// Whether a browser is certain to take a value as html-values.ts reads it (docs/design/
// part-40-documents.md, D8). One that a browser does not take is no declaration, and the one before it
// holds: `left:-9999px;left:nowhere` hides. What is not known here to be right is therefore only
// perhaps said; that makes a difference only where another declaration says something else.
import { partsOf, until } from './html-css.ts';
import { angleOf, colorOf, lengthOf, plainNumber } from './html-values.ts';

/** The words of a value that stand apart by a space; a comma or a stroke stays in its word. */
function spaced(value: string): string[] {
  const words: string[] = [];
  for (let at = 0; at < value.length; ) {
    const end = until(value, at, ' \t\n\r\f');
    if (end > at) words.push(value.slice(at, end));
    at = end + 1;
  }
  return words;
}

const NUMBER = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?([a-z]+|%)?$/;
const CALLED = /^(?:-webkit-)?(?:calc|min|max|clamp|abs)\(/;

/** A length or a part of one. Without a unit only 0 is one, but for pages without a doctype. */
function isLength(word: string): boolean {
  const [whole, unit] = NUMBER.exec(word) ?? [];
  if (whole === undefined) return CALLED.test(word) && lengthOf(word) !== undefined;
  return unit === undefined ? Number(word) === 0 : lengthOf(word) !== undefined;
}
/** One that is not under 0. */
const isRoom = (word: string): boolean => !word.startsWith('-') && isLength(word);
const isNumber = (word: string): boolean =>
  (NUMBER.test(word) || CALLED.test(word)) && plainNumber(word) !== undefined;
/** Without a unit only 0 is one, and in few places. */
const isAngle = (word: string): boolean =>
  angleOf(word) !== undefined && (/[a-z]$/.test(word) || Number(word) === 0);

const areAll = (words: readonly string[], is: (word: string) => boolean, least = 1, most = 1) =>
  words.length >= least && words.length <= most && words.every(is);
const oneOf = (names: string) => {
  const known = new Set(names.split(' '));
  return (word: string) => known.has(word);
};

// ---------- calls ----------

/** `name(a, b)` as its name and what stands between the commas; null for anything else. */
function callOf(word: string): { name: string; given: string[] } | null {
  const open = word.indexOf('(');
  if (open <= 0 || until(word, open + 1, ')') !== word.length - 1) return null;
  const inside = word.slice(open + 1, -1);
  return { name: word.slice(0, open), given: partsOf(inside, ',').map((one) => one.trim()) };
}

type Check = (word: string) => boolean;
/** How many of what stand in the brackets. */
const MOVES: Readonly<Record<string, readonly [check: Check, least: number, most: number]>> = {
  translate: [isLength, 1, 2],
  ...{ translatex: [isLength, 1, 1], translatey: [isLength, 1, 1], translatez: [isLength, 1, 1] },
  translate3d: [isLength, 3, 3],
  scale: [isNumber, 1, 2],
  ...{ scalex: [isNumber, 1, 1], scaley: [isNumber, 1, 1], scalez: [isNumber, 1, 1] },
  scale3d: [isNumber, 3, 3],
  ...{ rotate: [isAngle, 1, 1], rotatex: [isAngle, 1, 1], rotatey: [isAngle, 1, 1] },
  rotatez: [isAngle, 1, 1],
  ...{ skew: [isAngle, 1, 2], skewx: [isAngle, 1, 1], skewy: [isAngle, 1, 1] },
  matrix: [(word) => isNumber(word) && !word.includes('%'), 6, 6],
  perspective: [isRoom, 1, 1],
};
const FILTERS: Readonly<Record<string, Check>> = {
  ...{ opacity: isNumber, brightness: isNumber, contrast: isNumber, invert: isNumber },
  ...{ grayscale: isNumber, sepia: isNumber, saturate: isNumber },
  blur: (word) => isRoom(word) && !word.includes('%'),
  'hue-rotate': isAngle,
};

function isMove(word: string): boolean {
  const { name = '', given = [] } = callOf(word) ?? {};
  if (name === 'rotate3d')
    return areAll(given.slice(0, 3), isNumber, 3, 3) && areAll(given.slice(3), isAngle);
  const known = Object.hasOwn(MOVES, name) ? MOVES[name] : undefined;
  return known !== undefined && areAll(given, ...known);
}
function isFilter(word: string): boolean {
  const { name = '', given = [] } = callOf(word) ?? {};
  const check = Object.hasOwn(FILTERS, name) ? FILTERS[name] : undefined;
  if (!check || given.length !== 1) return false;
  return given[0] === '' || (check(given[0] as string) && !given[0]?.startsWith('-'));
}
/** `scale(1)rotate(5deg)`: calls need no space between them. */
const callsIn = (value: string): string[] => spaced(value.replace(/\)(?=[a-z])/g, ') '));

const SHAPE = /^(?:closest|farthest)-(?:side|corner)$/;
const PLACES = /^(?:left|right|top|bottom|center)$/;
const isPlaced = (words: string[]): boolean =>
  areAll(words, (word) => PLACES.test(word) || isLength(word), 1, 2);

function isCut(word: string): boolean {
  const { name = '', given = [] } = callOf(word) ?? {};
  const words = spaced(given[0] ?? '');
  if (name === 'inset') {
    const round = words.indexOf('round');
    const corners = round < 0 ? [] : words.slice(round + 1);
    const isRound = round < 0 || areAll(corners, isRoom, 1, 4);
    return (
      given.length === 1 &&
      isRound &&
      areAll(words.slice(0, round < 0 ? undefined : round), isLength, 1, 4)
    );
  }
  if (name === 'circle' || name === 'ellipse') {
    const at = words.indexOf('at');
    const sizes = at < 0 ? words : words.slice(0, at);
    const count = name === 'circle' ? 1 : 2;
    const isSized =
      sizes.length === 0 || areAll(sizes, (one) => SHAPE.test(one) || isRoom(one), count, count);
    return given.length === 1 && isSized && (at < 0 || isPlaced(words.slice(at + 1)));
  }
  if (name === 'rect' || name === 'xywh') {
    return given.length === 1 && areAll(words, name === 'rect' ? move : isLength, 4, 4);
  }
  if (name !== 'polygon') return false;
  const points = /^(?:nonzero|evenodd)$/.test(given[0] ?? '') ? given.slice(1) : given;
  return points.length > 0 && points.every((point) => areAll(spaced(point), isLength, 2, 2));
}

// ---------- colours and pictures ----------

const isColor: Check = (word) => word === 'currentcolor' || colorOf(word) !== undefined;

const SIDE = '(?:left|right|top|bottom)';
const TOWARDS = new RegExp(`^to ${SIDE}(?: ${SIDE})?$`);
const TOWARDS_OLD = new RegExp(`^${SIDE}(?: ${SIDE})?$`);

function isGradient(word: string): boolean {
  const { name = '', given = [] } = callOf(word) ?? {};
  const [, old, kind] =
    /^(-webkit-)?(?:repeating-)?(linear|radial|conic)-gradient$/.exec(name) ?? [];
  if (kind === undefined) return false;
  const [first = '', ...others] = given;
  const words = spaced(first);
  const at = words.indexOf('at');
  const isDirected =
    kind === 'linear'
      ? (old ? TOWARDS_OLD : TOWARDS).test(first) || isAngle(first)
      : !old &&
        kind === 'radial' &&
        areAll(at < 0 ? words : words.slice(0, at), oneOf('circle ellipse'), at < 0 ? 1 : 0) &&
        (at < 0 || isPlaced(words.slice(at + 1)));
  const stops = isDirected ? others : given;
  return (
    stops.length > 1 &&
    stops.every((stop) => {
      const [color = '', ...places] = spaced(stop);
      return isColor(color) && areAll(places, kind === 'conic' ? isAngle : isLength, 0, 2);
    })
  );
}
const isPicture = (word: string): boolean => /^url\([^()]*\)$/.test(word) || isGradient(word);

const isBox = oneOf('border-box padding-box content-box text');
const isRepeat = oneOf('repeat no-repeat space round');

/** `color`: the layer may have one. */
function isLayer(layer: string, color: boolean): boolean {
  const words = spaced(partsOf(layer, '/').join(' / '));
  const count = { picture: 0, color: 0, place: 0, size: 0, repeat: 0, fixed: 0, box: 0 };
  let isSize = false;
  for (const [i, word] of words.entries()) {
    if (word === '/') {
      if (isSize || count.place === 0 || words[i + 1] === undefined) return false;
      isSize = true;
    } else if (isSize && count.size < 2 && /^(?:cover|contain|auto)$/.test(word)) count.size++;
    else if (isSize && count.size < 2 && isRoom(word)) count.size++;
    else if (word === 'none' || isPicture(word)) count.picture++;
    else if (isColor(word)) count.color++;
    else if (PLACES.test(word) || isLength(word)) {
      const isNext = i === 0 || PLACES.test(words[i - 1] ?? '') || isLength(words[i - 1] ?? '');
      if (isSize || (count.place > 0 && !isNext)) return false;
      count.place++;
    } else if (/^repeat-[xy]$/.test(word)) count.repeat += 2;
    else if (isRepeat(word)) count.repeat++;
    else if (/^(?:scroll|fixed|local)$/.test(word)) count.fixed++;
    else if (isBox(word)) count.box++;
    else return false;
  }
  if (isSize && count.size === 0) return false;
  // Two sides that are the same are no place, and one of four words is not known here.
  const sides = words.filter((word) => PLACES.test(word) && word !== 'center');
  const across = sides.filter((word) => word === 'left' || word === 'right').length;
  if (across > 1 || sides.length - across > 1 || count.place > 2) return false;
  const { picture, repeat, fixed, box } = count;
  const isMost = picture <= 1 && repeat <= 2 && fixed <= 1 && box <= 2;
  return words.length > 0 && isMost && count.color <= (color ? 1 : 0);
}

// ---------- properties ----------

const DISPLAY =
  /^(?:none|contents|(?:inline-)?(?:block|flex|grid|table)|inline|flow-root|table-(?:row|header|footer)-group|table-row|table-cell|table-column(?:-group)?|table-caption|list-item|-webkit-(?:inline-)?(?:box|flex)|(?:block|inline) (?:flow|flow-root|flex|grid|table))$/;
const FONT_SIZE =
  /^(?:(?:xx?-)?(?:small|large)|xxx-large|medium|smaller|larger|-webkit-xxx-large|math)$/;
const isFontSize = (word: string): boolean => FONT_SIZE.test(word) || isRoom(word);
const BEFORE_SIZE =
  /^(?:normal|italic|oblique|small-caps|bold|bolder|lighter|[1-9]\d{0,2}|(?:(?:ultra|extra|semi)-)?(?:condensed|expanded))$/;

function isFont(value: string): boolean {
  const words = spaced(value.replace(/\s*\/\s*/g, '/'));
  const before = words.findIndex((word) => !BEFORE_SIZE.test(word));
  const kinds = words.slice(0, before).map((word) => {
    if (word === 'normal') return `${word}`;
    if (/^(?:italic|oblique)$/.test(word)) return 'style';
    return /^(?:bold|bolder|lighter|\d+)$/.test(word) ? 'weight' : word.replace(/^.*-/, '');
  });
  const named = kinds.filter((kind) => kind !== 'normal');
  if (before < 0 || before > 4 || new Set(named).size !== named.length) return false;
  const [size = '', height, ...none] = (words[before] ?? '').split('/');
  const isHigh = height === undefined || height === 'normal' || isRoom(height) || isHeight(height);
  const family = words.slice(before + 1).join(' ');
  const isNamed = partsOf(family, ',').every((one) =>
    /^(?:"\d*"|-?[a-z_\u0080-\uffff][\w\u0080-\uffff-]*(?:\s+-?[a-z_\u0080-\uffff][\w\u0080-\uffff-]*)*)$/.test(
      one.trim(),
    ),
  );
  return none.length === 0 && isFontSize(size) && isHigh && isNamed;
}
const isHeight = (word: string): boolean =>
  !word.startsWith('-') && isNumber(word) && !word.includes('%');

const TIMING =
  /^(?:ease(?:-in)?(?:-out)?|linear|step-(?:start|end)|(?:cubic-bezier|steps|linear)\(.*\))$/;
const TIME = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?m?s$/;
/** Of each kind one word, two times, and one more that is the name. */
function isMovement(value: string): boolean {
  return partsOf(value, ',').every((one) => {
    const words = spaced(one);
    const kinds = words.map((word) => {
      if (TIME.test(word)) return 'time';
      if (TIMING.test(word)) return 'timing';
      if (word === 'infinite' || /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(word)) return 'count';
      if (/^(?:normal|(?:alternate-)?reverse|alternate)$/.test(word)) return 'direction';
      if (/^(?:forwards|backwards|both)$/.test(word)) return 'fill';
      if (/^(?:running|paused)$/.test(word)) return 'state';
      return /^(?:"\d*"|-?[a-z_\u0080-\uffff][\w\u0080-\uffff-]*)$/.test(word) ? 'name' : '';
    });
    const times = kinds.filter((kind) => kind === 'time').length;
    const others = kinds.filter((kind) => kind !== 'time');
    const isEach = new Set(others).size === others.length && !kinds.includes('');
    return words.length > 0 && times <= 2 && isEach;
  });
}

const move: Check = (value) => value === 'auto' || isLength(value);
const moves =
  (most: number): Check =>
  (value) =>
    areAll(spaced(value), move, 1, most);
const least: Check = (value) => value === 'auto' || KEEPS.test(value) || isRoom(value);
/** Sizes by what stands in the element. */
const KEEPS = /^(?:(?:min|max|fit)-content|stretch|-webkit-fill-available|-moz-available)$/;
const greatest: Check = (value) => value === 'none' || KEEPS.test(value) || isRoom(value);
const OVERFLOW = /^(?:visible|hidden|clip|auto|scroll|overlay)$/;
const layers =
  (is: Check): Check =>
  (value) =>
    partsOf(value, ',').every((one) => is(one.trim()));

const CHECKS: Readonly<Record<string, Check>> = {
  display: (value) => DISPLAY.test(value.replace(/\s+/g, ' ')),
  position: oneOf('static relative absolute fixed sticky -webkit-sticky'),
  overflow: (value) => areAll(spaced(value), (word) => OVERFLOW.test(word), 1, 2),
  ...{
    'overflow-x': (value) => OVERFLOW.test(value),
    'overflow-y': (value) => OVERFLOW.test(value),
  },
  ...{
    left: move,
    top: move,
    right: move,
    bottom: move,
    'margin-left': move,
    'margin-right': move,
    'margin-top': move,
  },
  ...{ inset: moves(4), 'inset-inline': moves(2), 'inset-block': moves(2) },
  ...{ margin: moves(4), 'margin-inline': moves(2), 'margin-block': moves(2) },
  'text-indent': isLength,
  ...{ width: least, height: least, 'min-width': least, 'min-height': least },
  ...{ 'max-width': greatest, 'max-height': greatest },
  padding: (value) => areAll(spaced(value), isRoom, 1, 4),
  ...{ 'padding-left': isRoom, 'padding-top': isRoom, 'padding-bottom': isRoom },
  'font-size': isFontSize,
  font: (value) =>
    /^(?:caption|icon|menu|message-box|small-caption|status-bar)$/.test(value) || isFont(value),
  'text-align': oneOf(
    'left right center justify start end -webkit-left -webkit-right -webkit-center',
  ),
  transform: (value) => value === 'none' || areAll(callsIn(value), isMove, 1, 50),
  translate: (value) => value === 'none' || areAll(spaced(value), isLength, 1, 3),
  scale: (value) => value === 'none' || areAll(spaced(value), isNumber, 1, 3),
  rotate(value) {
    const words = spaced(value);
    const [axis = '', angle] = words;
    if (words.length === 1) return axis === 'none' || (isAngle(axis) && /[a-z]$/.test(axis));
    return words.length === 2 && /^[xyz]$/.test(axis) && isAngle(angle ?? '');
  },
  zoom: (value) => value === 'normal' || (!value.startsWith('-') && isNumber(value)),
  opacity: isNumber,
  clip(value) {
    const inside = /^rect\(([^()]*)\)$/.exec(value)?.[1] ?? '';
    const sides = inside.includes(',')
      ? inside.split(',').map((one) => one.trim())
      : spaced(inside);
    return value === 'auto' || areAll(sides, move, 4, 4);
  },
  'clip-path': (value) => value === 'none' || isCut(value),
  'content-visibility': oneOf('visible auto hidden'),
  filter: (value) => value === 'none' || areAll(callsIn(value), isFilter, 1, 50),
  mask: (value) => value === 'none' || layers(isPicture)(value),
  'mix-blend-mode': oneOf(
    'normal multiply screen overlay darken lighten color-dodge color-burn hard-light soft-light ' +
      'difference exclusion hue saturation color luminosity plus-lighter',
  ),
  content: (value) => /^(?:none|normal|"\d*")$/.test(value),
  contain: (value) =>
    /^(?:none|strict|content)$/.test(value) ||
    areAll([value], oneOf('size layout style paint inline-size')),
  'grid-template-rows': (value) =>
    value === 'none' ||
    areAll(
      spaced(value),
      (word) => word === 'auto' || /^(?:\d+|\d*\.\d+)fr$/.test(word) || isRoom(word),
      1,
      100,
    ),
  'letter-spacing': (value) => value === 'normal' || isLength(value),
  '-webkit-text-security': oneOf('none disc circle square'),
  'line-height': (value) => value === 'normal' || isRoom(value) || isHeight(value),
  'background-clip': layers(isBox),
  'background-image': layers((value) => value === 'none' || isPicture(value)),
  ...{ color: isColor, 'background-color': isColor },
  background(value) {
    const all = partsOf(value, ',');
    return all.every((layer, i) => isLayer(layer.trim(), i === all.length - 1));
  },
  animation: isMovement,
  'animation-name': layers((value) =>
    /^(?:"\d*"|-?[a-z_\u0080-\uffff][\w\u0080-\uffff-]*)$/.test(value),
  ),
  'animation-fill-mode': layers(oneOf('none forwards backwards both')),
};

/** `value` in small letters; `name` as it was written or as the property it stands for. */
export function isSound(name: string, value: string): boolean {
  const check = Object.hasOwn(CHECKS, name) ? CHECKS[name] : undefined;
  return !check || check(value.trim());
}
