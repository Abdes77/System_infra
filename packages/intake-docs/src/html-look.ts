// How an element looks inside of the one around it, and whether a person sees its text
// (docs/design/part-40-documents.md, D8). Where it is not certain which rules meet an element, or
// what a value comes to, the element is looked at in each way it can be: a text that is seen in one
// and not in another is possibly hidden.
import type { Asked, Level } from './html-select.ts';
import { greater, lesser } from './html-select.ts';
import {
  attributeColor,
  awayAt,
  BLACK,
  BUTTON,
  type Color,
  colorOf,
  FAR_OFF,
  FAR_ON,
  FILLED,
  INHERITED,
  isAlike,
  isExact,
  lengthOf as lengthIn,
  MIN_OPACITY,
  MIN_POINTS,
  type Move,
  mix,
  type Name,
  type Sizes,
  UNSAID,
  USUAL,
  type Values,
  WHITE,
} from './html-values.ts';

/** What holds of each property for an element. The higher rank wins, first by `high`. */
export type Declared = { [K in Name]?: { value: Values[K]; high: number; low: number } };

export function put(into: Declared, name: Name, value: unknown, high: number, low: number): void {
  const known = into[name];
  if (known && (known.high > high || (known.high === high && known.low > low))) return;
  (into as Record<string, unknown>)[name] = { value, high, low };
}

/** What a page brings along for all its elements. */
export interface Setting {
  /** Tables begin with letters of their own, as in a page without a doctype. */
  isLoose: boolean;
  /** Other styles belong to the page that nobody reads here. */
  hasUnread: boolean;
  /** Colour of a link nobody gave one. */
  link: Color;
}

/** One way an element can look, and what it hands on to the elements in it. */
export interface World {
  /** Takes no room: the page looks as if it were not there. */
  readonly none: Level;
  /** Cut off, moved away or see-through, which no element in it can take back. */
  readonly gone: Level;
  /** Cut off by a box too small, out of which some elements can be placed. */
  readonly cut: Level;
  /** Its lines begin far off the page, unless they end at the right edge. */
  readonly away: Level;
  /** So many letters of a line that begins there are off the page. */
  readonly room: number;
  readonly isRight: boolean;
  readonly opacity: number;
  readonly invisible: boolean;
  /** Of the letters, in points; `page` is that of the whole page. */
  readonly size: number;
  readonly page: number;
  /** Said in points or pixels, not only as a part of the size a browser takes. */
  readonly isExact: boolean;
  /** How large a point of it is drawn. */
  readonly scale: number;
  /** Null: one that is not known, taken as one that can be read. */
  readonly color: Color | null;
  /** The colour the letters are filled with in place of `color`; null when none is said. */
  readonly fill: Color | null;
  /** Of the whole page. */
  readonly ink: Color | null;
  /** Null: none was said, so the page is white. */
  readonly ground: Color | 'picture' | null;
  /** Behind the blocks in it: that of a part of a line does not reach them. */
  readonly wall: Color | 'picture' | null;
  /** Moved off its place, so that something else may be behind it. */
  readonly isLifted: boolean;
  /** Its letters are cut out of the ground of an element around it. `line`: of one in a line of text,
   * whose ground does not reach the blocks in it. */
  readonly inked: 'box' | 'line' | null;
  /** Its letters have a line around them or a shadow. */
  readonly isEdged: boolean;
  /** Its letters are pushed together, or shown as dots. */
  readonly pushed: Level;
  readonly dotted: Level;
  /** Made as small as another font would be. */
  readonly shrunk: Level;
  /** Its lines have no height, and something around it cuts off what does not fit. */
  readonly isFlat: boolean;
  readonly cuts: boolean;
  /** Line ends of the source are line ends of the page. */
  readonly breaks: boolean;
  /** The elements in it are boxes, whatever they are. */
  readonly isApart: boolean;
  /** Its own `display`, '' when nobody says one. */
  readonly display: string;
}

export const PAGE: World = {
  none: 0,
  gone: 0,
  cut: 0,
  away: 0,
  room: Number.POSITIVE_INFINITY,
  isRight: false,
  opacity: 1,
  invisible: false,
  size: 12,
  page: 12,
  isExact: false,
  scale: 1,
  color: UNSAID,
  fill: null,
  ink: UNSAID,
  ground: null,
  wall: null,
  isLifted: false,
  inked: null,
  isEdged: false,
  pushed: 0,
  dotted: 0,
  shrunk: 0,
  isFlat: false,
  cuts: false,
  breaks: false,
  isApart: false,
  display: '',
};

/** Browsers show nothing of what stands in them. */
const NEVER_SHOWN = new Set(
  (
    'noscript noembed noframes iframe audio video canvas datalist rp annotation annotation-xml ' +
    'progress meter'
  ).split(' '),
);
/** They do not take over the colour and the size of the text around them. */
const OWN_LETTERS = new Set(['button', 'select', 'textarea', 'input']);
const HAS_GROUND = new Set(['body', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th']);
/** Their height grows with what stands in them, as long as they are parts of a table. */
const GROWS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption']);
/** How a browser makes the letters of some elements larger or smaller than those around them. */
const FACTORS: ReadonlyMap<string, number> = new Map([
  ...([
    ['h1', 2],
    ['h2', 1.5],
    ['h3', 1.17],
    ['h5', 0.83],
    ['h6', 0.67],
    ['big', 1.2],
  ] as const),
  ...([
    ['small', 1 / 1.2],
    ['sub', 1 / 1.2],
    ['sup', 1 / 1.2],
  ] as const),
]);
const YELLOW: Color = { red: 255, green: 255, blue: 0, alpha: 1 };
export const LINK: Color = { red: 0, green: 0, blue: 238, alpha: 1 };
const TAKES_AWAY = [
  ...(['moved', 'translate', 'clip-path', 'content-visibility', 'filter', 'mask'] as const),
  ...(['mix-blend-mode', 'content', 'contain', 'turned', 'mask-border', 'offset-path'] as const),
];
/** They do nothing to an element that is a part of a line of text. */
const FOR_BOXES = new Set<string>([
  ...['moved', 'turned', 'translate', 'content-visibility', 'contain'],
]);
/** Of the letters, in points, unless a page says their size in points or pixels itself. */
const LEAST_LETTERS = 4.5;
/** What a width can be a part of, in points: that of a wide screen. */
const WIDE = 1_440;

/** Whether the attributes of a part of a formula may make its letters too small or too pale. */
export function isPaleFormula({
  mathcolor,
  mathbackground,
  mathsize,
  scriptlevel,
}: Asked['attributes']) {
  const isLike = (said: string | undefined, other: Color) => {
    const color = said === undefined ? undefined : colorOf(said.trim().toLowerCase());
    return color !== undefined && isPale(color, other);
  };
  const size = mathsize === undefined ? undefined : lengthIn(mathsize.trim().toLowerCase());
  return (
    isLike(mathcolor, WHITE) ||
    isLike(mathbackground, BLACK) ||
    (size !== undefined && size.by({ ...USUAL, whole: USUAL.em }) < LEAST_LETTERS) ||
    Number(scriptlevel ?? 0) > 3
  );
}

/** `isBlock`: it is a block unless its style says other. */
export function worldOf(
  around: World,
  { name, attributes, isDoubted }: Asked,
  said: Declared,
  setting: Setting,
  isBlock: boolean,
): World {
  const display = said.display?.value ?? '';
  // It has no box, so that only what it hands on counts.
  const own: Declared =
    display === 'contents'
      ? Object.fromEntries(Object.entries(said).filter(([key]) => INHERITED.has(key as Name)))
      : said;
  const isPlaced = own.position?.value === true;
  const isCell = GROWS.has(name) && !isPlaced && /^(?:table|)(?:-|$)/.test(display);
  const isBox =
    !isCell &&
    (isBlock ? display !== 'inline' : !/^(?:inline|contents|)$/.test(display) || isPlaced);
  let { color, size, isLifted } = around;
  let ground = isBox || isCell ? around.wall : around.ground;
  const behind = ground;
  let gone = around.gone;

  // What the browser and the attributes say.
  let backColor: Color | 'text' | undefined;
  let picture: Color | 'picture' | null = null;
  if (OWN_LETTERS.has(name)) {
    color = UNSAID;
    size = 10;
    backColor = name === 'button' ? BUTTON : WHITE;
  } else if (name === 'a' && attributes.href !== undefined) color = setting.link;
  else if (name === 'mark') {
    color = UNSAID;
    backColor = YELLOW;
  } else if (name === 'font') {
    color = attributeColor(attributes.color ?? '') ?? color;
    if (/^\s*[-+]?\d/.test(attributes.size ?? '')) size = 12;
  } else if (name === 'body') color = attributeColor(attributes.text ?? '') ?? color;
  else if (name === 'dialog' || attributes.popover !== undefined) {
    color = UNSAID;
    backColor = WHITE;
  } else if (name === 'table' && setting.isLoose) {
    // It takes over the letters of the page, not those around it.
    color = around.ink;
    size = Math.max(size, 12);
  }
  size *= FACTORS.get(name) ?? 1;
  if (HAS_GROUND.has(name)) {
    backColor = attributeColor(attributes.bgcolor ?? '');
    picture = attributes.background?.trim() ? 'picture' : null;
  }

  // What the style says.
  const saidSize = own['font-size']?.value;
  if (saidSize === 'inherit') size = around.size;
  else if (saidSize) size = saidSize({ em: around.size, rem: around.page, whole: around.size });
  const isOwnSize = typeof saidSize === 'function' && isExact(saidSize);
  const saidColor = own.color?.value;
  if (saidColor === 'inherit') color = around.color;
  else if (saidColor !== undefined) color = saidColor;
  backColor = own['background-color']?.value ?? backColor;
  if (own['background-image']) picture = own['background-image'].value;
  if (backColor === 'text') {
    // Black on black that both follow from each other: here the colour of the ground is said.
    color = color === null || color === UNSAID ? { ...BLACK } : color;
    backColor = color;
  }
  if (backColor && backColor.alpha > 0) {
    // A colour under a picture is what shows when there is no picture.
    if (backColor.alpha === 1 || ground !== 'picture') {
      ground = mix(backColor, ground === 'picture' ? WHITE : (ground ?? WHITE));
    }
  } else if (picture === 'picture') ground = 'picture';
  if (picture && picture !== 'picture' && picture.alpha > 0) {
    ground = mix(picture, ground === 'picture' || !ground ? WHITE : ground);
  }
  let inked = around.inked;
  let fill = own.fill?.value === undefined ? around.fill : own.fill.value;
  if (fill === 'inherit') fill = around.fill;
  if (own['background-clip']?.value) {
    // Letters cut out of a picture are seen, those cut out of a colour are of that colour; what is
    // behind them is that of the element around.
    const letters = fill === FILLED ? null : (fill ?? color);
    if (picture === 'picture') {
      color = null;
      inked = 'line';
    } else color = letters && ground && ground !== 'picture' ? mix(letters, ground) : letters;
    fill = null;
    ground = behind;
    isLifted = around.isLifted;
  }

  // A shape cut out of a line can leave nothing of the blocks in it, and of what comes after them.
  if (own['clip-path'] && !isBox && !isCell) gone = greater(gone, 1);
  // What stands in a line has no ground behind the blocks in it.
  if (around.inked === 'line' && (isBox || isPlaced)) gone = greater(gone, 1);
  if (inked === 'line' && isBox) inked = around.inked === 'line' ? 'line' : 'box';
  const sizes = { em: size, rem: around.page, whole: WIDE };
  const lengthOf = (key: 'left' | 'margin-left' | 'padding-left'): number =>
    own[key]?.value?.by(sizes) ?? 0;

  let short = greater(own.height?.value ?? 0, own['max-height']?.value ?? 0);
  // What does not fit is cut off under the padding, which begins above the text.
  if (own['padding-top']?.value) short = lesser(short, 1);
  if (own['min-height']?.value || own['padding-bottom']?.value) short = 0;
  let narrow = greater(own.width?.value ?? 0, own['max-width']?.value ?? 0);
  if (own['min-width']?.value) narrow = 0;
  let cut = isPlaced ? lesser(around.cut, 1) : around.cut;
  if (isBox && own.overflow?.value) {
    // Beside others a box can grow.
    // That of the page itself is one of the window.
    const isPage = name === 'body' || name === 'html';
    cut = greater(cut, lesser(greater(short, narrow), around.isApart || isPage ? 1 : 2));
  }
  for (const key of TAKES_AWAY) {
    const level = own[key]?.value;
    if (level) gone = greater(gone, isBox || !FOR_BOXES.has(key) ? level : 1);
  }
  if (own.clip?.value) gone = greater(gone, lesser(own.clip.value, isPlaced ? 2 : 1));
  if (own['grid-template-rows']?.value && own.overflow?.value) gone = greater(gone, 1);
  const isOut = own.placed?.value === true;
  if (isOut) {
    for (const key of ['left', 'top', 'right', 'bottom'] as const) {
      const move = own[key]?.value;
      if (!move) continue;
      const other = key === 'left' ? lengthOf('margin-left') : 0;
      const by =
        other > 0 ? { by: (all: typeof sizes) => move.by(all) + other, isPart: move.isPart } : move;
      const isBack = key === 'right' || key === 'bottom';
      // Between two that are both said the first one holds, or the other for a page from the right.
      const isOver = own[key === 'right' ? 'left' : 'top']?.value != null;
      gone = greater(gone, isBack ? backAt(by, sizes, isPlaced || isOver) : awayAt(by, sizes));
      isLifted = true;
    }
  }
  if (isPlaced) isLifted = true;
  // Rows and cells have no margins.
  const hasMargins = !isCell || name === 'table' || name === 'caption';
  const margin = hasMargins && own['margin-left']?.value;
  if (margin) {
    // A box in the middle is often placed at half of the width, and moved back by half of its own.
    const other = (isOut ? lengthOf('left') : 0) + lengthOf('padding-left');
    const by = { by: (all: typeof sizes) => margin.by(all) + other, isPart: margin.isPart };
    gone = greater(gone, lesser(awayAt(by, sizes), isBox || isCell ? 2 : 1));
  }
  // Its lines end, or begin, far to the right of the page.
  const beside = (hasMargins && own['margin-right']?.value?.by(sizes)) || 0;
  if (beside <= -FAR_OFF || beside > FAR_ON || lengthOf('padding-left') > FAR_ON) {
    gone = greater(gone, 1);
  }
  const above = hasMargins && own['margin-top']?.value;
  if (above && !(isOut && own.top?.value)) {
    const level = awayAt(above, sizes);
    if (level > 0) isLifted = true;
    gone = greater(gone, lesser(level, isBox ? 2 : 1));
  }
  // Its own ground goes where it goes.
  if (backColor?.alpha === 1 && !own['background-clip']?.value) isLifted = false;
  // White comes out as grey, or as black.
  if (own.filter?.value === 1 || own['mix-blend-mode']?.value) isLifted = true;
  const indent = own['text-indent'];
  let { away, room } = around;
  // The lines of a table begin anew.
  if (name === 'table') away = 0;
  if (indent && indent.value !== 'inherit') {
    // Set on what stands inside of a line it changes nothing for that line.
    const isWhole = isBox && !display.startsWith('inline');
    const level = indent.value ? awayAt(indent.value, sizes) : 0;
    if (isWhole || isCell || level > 0) {
      // To the right only the first word stands off the page, and the next ones in a new line.
      const by = indent.value?.by(sizes) ?? 0;
      if (level > 0) isLifted = true;
      away = isBox && by < 0 ? level : lesser(level, 1);
      room = by < 0 ? -by / size : Number.POSITIVE_INFINITY;
    }
  }
  const spacing = own['letter-spacing']?.value ?? 'inherit';
  const adjusted = own['font-size-adjust']?.value ?? 'inherit';
  const security = own['-webkit-text-security']?.value ?? 'inherit';
  const align = own['text-align']?.value;
  const opacity = around.opacity * (own.opacity?.value ?? 1);
  // Turned around it shows its back.
  if (own['backface-visibility']?.value && (own.flipped?.value || (own.rotate?.value ?? 1) < 0)) {
    gone = greater(gone, 1);
  }
  const isChanged = own.transform ?? own.scale ?? own.rotate;
  const isFar = isChanged && own['transform-origin']?.value;
  if (isFar || own.stretched?.value || own.larger?.value) gone = greater(gone, 1);
  const factor =
    (own.transform?.value ?? 1) * (own.scale?.value ?? 1) * Math.abs(own.rotate?.value ?? 1);
  if (!isBox && factor * around.scale * size < MIN_POINTS && factor < 1) gone = greater(gone, 1);
  const visibility = own.visibility?.value ?? 'inherit';
  const saidHeight = own['line-height']?.value ?? 'inherit';
  const isPopover =
    attributes.popover !== undefined && !(name === 'dialog' && attributes.open !== undefined);
  let none = around.none;
  if (/^(?:none|table-column|table-column-group)$/.test(display) || NEVER_SHOWN.has(name)) none = 2;
  // It stands there when what it is for cannot be shown.
  else if (name === 'object' || isDoubted) none = greater(none, 1);
  else if (display !== '') {
    // A style wins over them; a program for mail may think otherwise.
    if (attributes.hidden !== undefined) none = greater(none, 1);
  } else if (
    attributes.hidden !== undefined ||
    (name === 'dialog' && attributes.open === undefined) ||
    isPopover
  ) {
    none = 2;
  }
  if (opacity <= MIN_OPACITY) gone = 2;
  // The letters are drawn with the ground of the other element, whatever becomes of this one.
  if (around.inked) gone = lesser(gone, greater(around.gone, 1));
  return {
    ...{ none, gone, cut, away, room, inked },
    isRight:
      align === undefined || align === 'inherit' ? around.isRight && name !== 'table' : align,
    opacity,
    invisible: visibility === 'inherit' ? around.invisible : visibility === 'hidden',
    size,
    page: name === 'html' ? size : around.page,
    isExact: typeof saidSize === 'function' ? isOwnSize || around.isExact : around.isExact,
    scale: around.scale * (isBox ? factor : 1) * (own.zoom?.value ?? 1),
    color,
    ink: name === 'body' ? color : around.ink,
    fill,
    ground,
    wall: isBox || isCell ? ground : around.wall,
    isLifted,
    isEdged: (own['-webkit-text-stroke']?.value || own['text-shadow']?.value) ?? around.isEdged,
    pushed: spacing === 'inherit' ? around.pushed : spacing,
    shrunk: adjusted === 'inherit' ? around.shrunk : adjusted,
    dotted: security === 'inherit' ? around.dotted : security,
    isFlat: saidHeight === 'inherit' ? around.isFlat : saidHeight,
    cuts: around.cuts || own.overflow?.value === true,
    breaks: own['white-space']?.value ?? (around.breaks || name === 'pre' || name === 'textarea'),
    isApart: /flex|grid|box/.test(display),
    display,
  };
}

/** What `right` or `bottom` does: a text is moved back by it, or on by one under 0. `isPlaced`: from
 * the other edge of a page whose size is not known, or perhaps not at all. */
function backAt({ by, isPart }: Move, sizes: Sizes, isPlaced: boolean): Level {
  const back = by(sizes);
  const own = awayAt({ by: (all) => -by(all), isPart }, sizes);
  if (isPart) return lesser(greater(own, awayAt({ by, isPart }, sizes)), 1);
  if (Math.abs(back) > FAR_ON) return own;
  const isCertain = back > 0 && !isPlaced;
  if (isCertain) return own;
  return back > 0 ? (own === 2 ? 1 : 0) : lesser(awayAt({ by, isPart }, sizes), 1);
}

/** 2: a person does not see a text that stands in it. 1: perhaps not. */
export function hiddenIn(world: World, { hasUnread }: Setting): Level {
  const { none, gone, cut, away, isRight, invisible, size, scale } = world;
  if (none === 2 || gone === 2 || cut === 2 || invisible) return 2;
  // One that is said only as a part of the usual size some browsers do not make so small.
  const least = !world.isExact && size > 0 ? Math.max(size, LEAST_LETTERS) : size;
  if (least * scale < MIN_POINTS) return 2;
  let level: Level = size * scale < MIN_POINTS ? 1 : 0;
  level = greater(level, greater(none, gone));
  level = greater(level, greater(cut, isRight ? lesser(away, 1) : away));
  level = greater(level, greater(world.shrunk, greater(world.pushed, world.dotted)));
  if (world.isFlat && world.cuts) level = greater(level, 1);
  if (level === 2) return 2;
  const letters = world.fill ?? world.color;
  if (!isPale(letters, world.ground)) return level;
  // Of glass they are seen on no ground.
  if (letters && letters.alpha <= MIN_OPACITY) return world.isEdged ? 1 : 2;
  const isUnsaid = letters === UNSAID || letters === LINK;
  const isDoubted =
    isUnsaid ||
    world.isEdged ||
    world.inked !== null ||
    world.isLifted ||
    (world.ground === null && hasUnread);
  return isDoubted ? 1 : 2;
}

/** Text in `color` cannot be told from what is behind it. */
function isPale(color: Color | null, ground: World['ground']): boolean {
  if (color === null || color === FILLED) return false;
  if (color.alpha <= MIN_OPACITY) return true;
  if (ground === 'picture') return false;
  const behind = ground ?? WHITE;
  return isAlike(mix(color, behind), behind);
}

const colorKey = (color: Color | 'picture' | null): string =>
  color === null || color === 'picture'
    ? `${color}`
    : `${color === UNSAID ? 'u' : color === FILLED ? 'f' : ''}${color.red | 0},${color.green | 0},${color.blue | 0},${color.alpha}`;

/** Two ways an element can look with the same key are the same for all that stands in it. */
export const keyOf = (world: World): string =>
  [
    ...[world.none, world.gone, world.cut, world.away, world.isRight, world.opacity],
    ...[world.room, world.isExact, world.inked],
    ...[world.invisible, Math.round(world.size * 100), Math.round(world.scale * 1000), world.page],
    ...[colorKey(world.color), colorKey(world.fill), colorKey(world.ground), world.isLifted],
    ...[colorKey(world.ink), colorKey(world.wall)],
    ...[
      world.isEdged,
      world.pushed,
      world.dotted,
      world.shrunk,
      world.isFlat,
      world.cuts,
      world.breaks,
    ],
    ...[world.isApart, world.display === 'none', world.display === 'inline'],
  ].join(' ');
