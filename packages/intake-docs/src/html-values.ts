// What the value of a property says about whether a person can see a text (docs/design/
// part-40-documents.md, D8): lengths, colours, movements. A value that asks for something this file
// cannot work out, such as `var()` of a name that has no one value, is told as `UNTOLD`; one that no
// browser understands is none, and the one before it holds.

import { COLOR_NAMES } from './html-colors.ts';
import { lettered, partsOf, type Said, wordsOf } from './html-css.ts';
import type { Level } from './html-select.ts';
import { isSound } from './html-sound.ts';

/** Text smaller than this, in points, is not seen. */
export const MIN_POINTS = 2;
/** Colours that differ by no more in each channel look the same: 240 on white is not seen. */
export const SAME_COLOR = 15;
/** So is black on white that is no more solid than this. */
export const MIN_OPACITY = SAME_COLOR / 255;

export interface Color {
  red: number;
  green: number;
  blue: number;
  alpha: number;
}
export const WHITE: Color = { red: 255, green: 255, blue: 255, alpha: 1 };
export const BLACK: Color = { red: 0, green: 0, blue: 0, alpha: 1 };
/** The black a browser writes in when nobody says a colour, told from a black that was said. */
export const UNSAID: Color = { ...BLACK };
/** Letters filled with a colour that is not worked out: perhaps one that is seen. */
export const FILLED: Color = { ...BLACK };
export const CLEAR: Color = { red: 0, green: 0, blue: 0, alpha: 0 };

/** What a length hangs on, in points. */
export interface Sizes {
  /** Of the letters of the element, or for `font-size` of those around it. */
  em: number;
  /** Of the letters of the page. */
  rem: number;
  /** The whole of a percentage. */
  whole: number;
}
/** A length that is worked out where it stands. */
export type Length = (sizes: Sizes) => number;
/** How far something is moved. `isPart`: a part of a width or height that is not known here. */
export interface Move {
  by: Length;
  isPart: boolean;
}

export interface Values {
  display: string;
  visibility: 'visible' | 'hidden' | 'inherit';
  opacity: number;
  'font-size': Length | 'inherit';
  /** Null: one that is not known, taken as one that can be read. */
  color: Color | null | 'inherit';
  /** `text`: that of its own text. */
  'background-color': Color | 'text';
  /** A colour for a gradient of one; null for none. */
  'background-image': Color | 'picture' | null;
  /** True when what does not fit is cut off, or behind a bar that has no room either. */
  overflow: boolean;
  /** Whether nothing fits in it. A part of a height that nobody said is as much as is needed. */
  width: Level;
  height: Level;
  'max-width': Level;
  'max-height': Level;
  /** True when it gives room. */
  'min-width': boolean;
  'min-height': boolean;
  'padding-top': boolean;
  'padding-bottom': boolean;
  'padding-left': Move | null;
  /** True when it takes the element out of the line of text. */
  position: boolean;
  /** True when line ends of the source are line ends of the page. */
  'white-space': boolean;
  /** Over `color`: the colour the letters are filled with. */
  fill: Color | null | 'inherit';
  /** True when the letters are filled with the ground. */
  'background-clip': boolean;
  /** True when `left` and the others move it: not for `static`, nor for `sticky`, which stays. */
  placed: boolean;
  /** How far its lines begin off their place; the blocks in it can say otherwise. */
  'text-indent': Move | null | 'inherit';
  left: Move | null;
  top: Move | null;
  right: Move | null;
  bottom: Move | null;
  'margin-left': Move | null;
  'margin-right': Move | null;
  'margin-top': Move | null;
  /** True when a line ends at the right edge. */
  'text-align': boolean | 'inherit';
  /** How much smaller or larger it makes the text. */
  transform: number;
  scale: number;
  /** True when `transform`, or `scale`, makes it so much larger that it reaches off the page. */
  stretched: boolean;
  larger: boolean;
  rotate: number;
  /** Turned on its side: of a wide line most is off the page. */
  turned: Level;
  zoom: number;
  /** Whether they take the text away from the page, whatever is said of the text in it. */
  moved: Level;
  translate: Level;
  clip: Level;
  'clip-path': Level;
  'content-visibility': Level;
  filter: Level;
  mask: Level;
  'mix-blend-mode': Level;
  content: Level;
  contain: Level;
  'grid-template-rows': Level;
  /** Handed on to the text in it: pushed together, or shown as dots. */
  'letter-spacing': Level | 'inherit';
  '-webkit-text-security': Level | 'inherit';
  'font-size-adjust': Level | 'inherit';
  'mask-border': Level;
  'offset-path': Level;
  /** True when it is far off. */
  'transform-origin': boolean;
  /** True when the back of it is not shown, and when a movement turns that to the front. */
  'backface-visibility': boolean;
  flipped: boolean;
  /** True for lines without a height. */
  'line-height': boolean | 'inherit';
  /** True when the letters have a line around them, or a shadow, that can be seen where they are
   * not. */
  '-webkit-text-stroke': boolean;
  'text-shadow': boolean;
  /** The names in it, in small letters, and whether it stops, waits or never ends. */
  animation: string[];
  held: boolean;
  /** Its last picture stays. */
  kept: boolean;
}
export type Name = keyof Values;
/** A value nobody can tell here. */
export const UNTOLD = Symbol('untold');
export type Declaration = {
  [K in Name]: {
    name: K;
    value: Values[K] | typeof UNTOLD;
    important: boolean;
    /** Perhaps no browser takes it: then the one before it holds. */
    isDoubted?: true;
  };
}[Name];

/** Other names of the same, for text that runs from left to right and down. */
const SAME_AS: ReadonlyMap<string, string> = new Map(
  ['inset-inline-start left', 'inset-inline-end right', 'inset-block-start top']
    .concat(['inset-block-end bottom', 'margin-inline-start margin-left'])
    .concat([
      'margin-inline-end margin-right',
      'margin-block-start margin-top',
      'padding-inline-start padding-left',
    ])
    .concat(['inline-size width', 'block-size height'])
    .concat(['max-inline-size max-width', 'max-block-size max-height'])
    .concat(['min-inline-size min-width', 'min-block-size min-height'])
    .concat(['padding-block-start padding-top', 'padding-block-end padding-bottom'])
    .concat(['overflow-x overflow', 'overflow-y overflow', '-webkit-mask mask'])
    .concat(['overflow-inline overflow', 'overflow-block overflow'])
    .concat(['mask-image mask', '-webkit-mask-image mask', '-webkit-clip-path clip-path'])
    .concat(['-webkit-transform transform', '-webkit-filter filter'])
    .concat(['-webkit-background-clip background-clip', '-webkit-opacity opacity'])
    .concat(['-webkit-text-stroke-width -webkit-text-stroke', 'white-space-collapse white-space'])
    .concat(['-webkit-mask-box-image mask-border', 'offset offset-path'])
    .concat(['-webkit-mask-box-image-source mask-border', 'mask-border-source mask-border'])
    .concat(['-webkit-transform-origin transform-origin'])
    .concat(['-webkit-backface-visibility backface-visibility'])
    .concat(['-webkit-animation animation', '-webkit-animation-name animation-name'])
    .map((pair) => pair.split(' ') as [string, string]),
);
/** The names under which a property of several values is kept. */
const KEPT_AS: Readonly<Record<string, readonly Name[]>> = {
  '-webkit-text-fill-color': ['fill'],
  transform: ['transform', 'moved', 'turned', 'flipped', 'stretched'],
  scale: ['scale', 'larger'],
  rotate: ['rotate', 'turned'],
  position: ['position', 'placed'],
  inset: ['left', 'top'],
  'inset-inline': ['left'],
  'inset-block': ['top'],
  margin: ['margin-left', 'margin-right', 'margin-top'],
  'margin-inline': ['margin-left', 'margin-right'],
  'margin-block': ['margin-top'],
  background: ['background-color'],
  font: ['font-size'],
  padding: ['padding-top', 'padding-bottom', 'padding-left'],
  animation: ['animation', 'held', 'kept'],
  'animation-name': ['animation'],
  'animation-fill-mode': ['kept'],
};
/** These say nothing by themselves that hides, but by what a movement leaves. */
const OF_MOVEMENTS = new Set<string>(['animation', 'held', 'kept']);
/** What the element around has of these is not known here. */
const OF_PLACE =
  /^(?:left|top|right|bottom|(?:margin|padding|inset)(?:-.*)?|position|clip|overflow|(?:min-|max-)?(?:width|height))$/;

/** So many parts of a movement are read. */
const MAX_CALLS = 1_000;
/** From its middle a wide line made larger than this reaches off the page. */
const MAX_SCALE = 1.2;
const DISPLAYS = new Set(
  (
    'none contents block inline flow flow-root inline-block flex inline-flex grid inline-grid ' +
    'table inline-table table-row-group table-header-group table-footer-group table-row ' +
    'table-cell table-column-group table-column table-caption list-item run-in ruby math ' +
    'ruby-text -webkit-box -webkit-inline-box -webkit-flex -webkit-inline-flex'
  ).split(' '),
);
/** Names that not all browsers know. */
const FEW_KNOW = new Set(['overflow-inline', 'overflow-block', '-webkit-animation-name']);
const FOR_ALL = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
/** The words of `background` that name no colour and no picture. */
const PLACING =
  /^(?:none|(?:no-)?repeat(?:-[xy])?|space|round|scroll|fixed|local|top|bottom|left|right|center|cover|contain|auto|(?:border|padding|content)-box|text|[-+.\d]+(?:%|[a-z]+)?|(?:calc|min|max|clamp)\(.*\)|\/)$/;
const PICTURE =
  /^(?:url|image|image-set|cross-fade|element|paint|[a-z-]+-gradient|[a-z-]+-image-set)\(/;

/** Adds the declarations that `said` makes. One that no browser understands makes none, as there:
 * then the one before it holds. One of which that is not certain is doubted. */
export function understand(said: Said, into: Declaration[]): void {
  const { important } = said;
  const name = SAME_AS.get(said.name) ?? said.name;
  const value = said.value.toLowerCase();
  const before = into.length;
  const add = <K extends Name>(key: K, of: Values[K] | undefined) => {
    if (of !== undefined) into.push({ name: key, value: of, important } as Declaration);
  };
  // `revert-layer` asks for what the layers before this one say.
  const isElsewhere =
    value === 'revert-layer' ||
    (name === 'font-size' && value === 'math') ||
    (value === 'inherit' && (name === 'all' || OF_PLACE.test(name)));
  if (!isElsewhere) {
    tell(name, value, add);
    const isSure =
      FOR_ALL.has(value) ||
      (!FEW_KNOW.has(said.name) && isSound(isAxis(said.name) ? said.name : name, value));
    if (!isSure) for (const one of into.slice(before)) one.isDoubted = true;
    // A call that is not known here can come out as anything.
    if (into.length > before || !/[a-z\d]\(/.test(value)) return;
  }
  const keys = name === 'all' ? NAMES : (KEPT_AS[name] ?? [name]);
  for (const key of keys) {
    if (NAMES.has(key) || OF_MOVEMENTS.has(key)) {
      into.push({ name: key, value: UNTOLD, important } as Declaration);
    }
  }
}
const isAxis = (name: string): boolean => /^overflow-[xy]$/.test(name);

type Add = <K extends Name>(key: K, of: Values[K] | undefined) => void;

function tell(name: string, value: string, add: Add): void {
  const forAll = FOR_ALL.has(value);
  switch (name) {
    case 'all':
      if (!forAll || value === 'inherit') break;
      for (const [key, own] of Object.entries(SHOWS) as [Name, never][]) {
        if (value === 'initial' || !INHERITED.has(key)) add(key, own);
      }
      add('display', value === 'revert' ? '' : 'inline');
      add('color', value === 'initial' ? UNSAID : 'inherit');
      add('font-size', value === 'initial' ? usual : 'inherit');
      for (const key of ['visibility', 'fill', 'text-align', 'line-height'] as const) {
        if (value !== 'initial') add(key, 'inherit');
      }
      break;
    case '-webkit-text-fill-color':
      if (forAll) add('fill', value === 'initial' ? null : 'inherit');
      else add('fill', value === 'currentcolor' ? null : colorOf(value));
      break;
    case 'background-clip':
      add('background-clip', value === 'text');
      break;
    case 'left':
    case 'padding-left':
    case 'margin-left':
    case 'margin-right':
    case 'text-indent':
    case 'top':
    case 'right':
    case 'bottom':
    case 'margin-top':
      // Other than the others it is handed on.
      if (name === 'text-indent' && forAll && value !== 'initial') add(name, 'inherit');
      else add(name, moveOf(value));
      break;
    case 'inset':
    case 'margin': {
      const [top = '', right = top, bottom = top, left = right] = wordsOf(value);
      const isInside = name === 'inset';
      add(isInside ? 'top' : 'margin-top', moveOf(top));
      add(isInside ? 'left' : 'margin-left', moveOf(left));
      add(isInside ? 'right' : 'margin-right', moveOf(right));
      if (isInside) add('bottom', moveOf(bottom));
      break;
    }
    case 'inset-inline':
    case 'inset-block':
    case 'margin-inline':
    case 'margin-block': {
      const [start = '', end = start] = wordsOf(value);
      const isInside = name.startsWith('inset');
      if (name.endsWith('block')) add(isInside ? 'top' : 'margin-top', moveOf(start));
      else add(isInside ? 'left' : 'margin-left', moveOf(start));
      if (name === 'margin-inline') add('margin-right', moveOf(end));
      break;
    }
    case 'text-align':
      if (forAll) add(name, value === 'initial' ? false : 'inherit');
      else if (/^[a-z-]+$/.test(value)) add(name, /^(?:-webkit-)?right$|^end$/.test(value));
      break;
    case 'transform': {
      const calls = callsOf(value);
      if (calls.length === 0 && value !== 'none' && !forAll) break;
      if (calls.length > MAX_CALLS) break;
      const factors = calls.map(factorOf);
      const moves = calls.map(movedBy);
      if (factors.includes(undefined) || moves.includes(undefined)) break;
      add(
        name,
        (factors as number[]).reduce((all, one) => all * one, 1),
      );
      add('moved', Math.max(0, ...(moves as Level[])) as Level);
      add('turned', calls.some(isTurn) ? 1 : 0);
      add('flipped', calls.some(isFlip));
      add(
        'stretched',
        calls.some(
          ({ called, given }) =>
            /^(?:scale|matrix)/.test(called) &&
            given.slice(0, 4).some((one) => Math.abs(plainNumber(one) ?? 0) > MAX_SCALE),
        ),
      );
      break;
    }
    case 'translate': {
      const moves = wordsOf(value).slice(0, 3).map(awayOf);
      if (moves.length > 0 && !moves.includes(undefined)) {
        add(name, Math.max(...(moves as Level[])) as Level);
      } else if (!value.includes('(')) add(name, 0);
      break;
    }
    case 'scale': {
      const parts = wordsOf(value).slice(0, 2).map(plainNumber);
      if (value === 'none' || forAll) add(name, 1);
      if (value === 'none' || forAll) add('larger', false);
      else if (!parts.includes(undefined) && parts.length > 0) {
        const all = parts.map((one) => Math.abs(one as number));
        add(name, Math.min(...all));
        add('larger', Math.max(...all) > MAX_SCALE);
      }
      break;
    }
    case 'rotate': {
      const [first = '', ...others] = wordsOf(value);
      const isEdge = first === 'x' || first === 'y' || others.length > 1;
      const angle = angleOf(others.at(-1) ?? first);
      if (!isEdge) add(name, /\(/.test(value) ? undefined : 1);
      // Under 0 its back is in front.
      else if (angle !== undefined) add(name, Math.cos(angle));
      add('turned', !isEdge && Math.abs(Math.sin(angle ?? 0)) > 0.5 ? 1 : 0);
      break;
    }
    case 'zoom': {
      const factor = forAll || value === 'normal' ? 1 : plainNumber(value);
      // Browsers take 0 for a page that wants no zoom.
      add(name, factor === 0 ? 1 : factor);
      break;
    }
    case 'clip':
      if (!/(?:var|attr|if|env)\(/.test(value)) add(name, isShut(value) ? 2 : 0);
      break;
    case 'clip-path':
      add(name, isShut(value) ? 2 : cutAwayBy(value));
      break;
    case 'content-visibility':
      add(name, value === 'hidden' ? 2 : value.includes('(') ? undefined : 0);
      break;
    case 'filter':
      add(name, value.includes('var(') ? undefined : filteredBy(value));
      break;
    case 'mask':
      add(name, maskedBy(value));
      break;
    case 'mix-blend-mode':
      // Black in "screen" on white is white.
      add(name, value.includes('(') ? undefined : value === 'normal' || forAll ? 0 : 1);
      break;
    case 'content':
      // A picture in place of what stands in an element; words do nothing there.
      add(name, /^(?:url|image|image-set|[a-z-]+-gradient)\(/.test(value) ? 1 : 0);
      break;
    case 'contain':
      add(name, /\b(?:strict|size|block-size)\b/.test(value) ? 1 : 0);
      break;
    case 'grid-template-rows':
      add(name, /^0(?:fr|px|%)?(?:\s|$)/.test(value) ? 1 : 0);
      break;
    case 'font-size-adjust': {
      const [last = ''] = wordsOf(value).slice(-1);
      if (forAll && value !== 'initial') add(name, 'inherit');
      else add(name, (plainNumber(last) ?? 1) < 0.1 ? 1 : value.includes('(') ? undefined : 0);
      break;
    }
    case 'mask-border':
    case 'offset-path':
      add(name, value === 'none' || forAll ? 0 : 1);
      break;
    case 'transform-origin':
      add(
        name,
        wordsOf(value).some((word) => {
          const move = lengthOf(word);
          return move ? Math.abs(move.by({ ...USUAL, whole: 100 })) > OFF : word.includes('(');
        }),
      );
      break;
    case 'backface-visibility':
      add(name, value === 'hidden');
      break;
    case 'letter-spacing': {
      const own = lengthOf(value);
      if (forAll && value !== 'initial') add(name, 'inherit');
      else if (own) add(name, own.by(USUAL) <= -MIN_ROOM * USUAL.em ? 1 : 0);
      else if (!value.includes('(')) add(name, 0);
      break;
    }
    case '-webkit-text-security':
      if (forAll && value !== 'initial') add(name, 'inherit');
      else add(name, value === 'none' || forAll ? 0 : 1);
      break;
    case 'line-height': {
      if (forAll) add(name, value === 'initial' ? false : 'inherit');
      else if (value === 'normal') add(name, false);
      else {
        // A number alone is a part of the size of the letters.
        const times = value.includes('%') ? undefined : plainNumber(value);
        const size = times === undefined ? lengthOf(value)?.by(USUAL) : times * USUAL.em;
        add(name, size === undefined ? undefined : size < MIN_POINTS);
      }
      break;
    }
    case '-webkit-text-stroke':
      add(
        name,
        wordsOf(value).some((word) => (lengthOf(word)?.by(USUAL) ?? 0) > 0),
      );
      break;
    case 'text-shadow':
      add(name, value !== '' && value !== 'none' && !forAll);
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
      else add(name, part(value, 1) ?? part(`${plainNumber(value)}`, 1));
      break;
    case 'font-size':
      if (forAll) add(name, value === 'initial' ? usual : 'inherit');
      else add(name, fontSizeOf(value));
      break;
    case 'font':
      if (forAll) add('font-size', value === 'initial' ? usual : 'inherit');
      else if (/^(?:caption|icon|menu|message-box|small-caption|status-bar)$/.test(value)) {
        add('font-size', usual);
      } else {
        // The size stands before the line height and the name of the font; `700` is a weight.
        const sizes = wordsOf(value).filter((word) => !/^[1-9]\d*$/.test(word));
        const at = sizes.findIndex((word) => fontSizeOf(word) !== undefined);
        const calls = sizes.findIndex((word) => word.includes('('));
        // What comes before a size that is known can be anything, one of a height after it not.
        if (at >= 0 && (calls < 0 || calls >= at)) add('font-size', fontSizeOf(sizes[at] ?? ''));
      }
      break;
    case 'color':
      if (forAll) add(name, value === 'initial' ? UNSAID : 'inherit');
      else if (value === 'currentcolor') add(name, 'inherit');
      else add(name, colorOf(value) ?? bareColor(value));
      break;
    case 'background-color':
      add(name, forAll ? CLEAR : (groundOf(value) ?? bareColor(value)));
      break;
    case 'background-image':
      if (/(?:^|[\s,(])(?:var|attr|if)\(/.test(value) || !isDrawn(value)) break;
      add(name, flatGradient(value) ?? (value.includes('(') ? 'picture' : null));
      break;
    case 'background': {
      let color: Color | 'text' | undefined;
      let picture: Color | 'picture' | null = null;
      let clip = false;
      if (!forAll) {
        for (const word of wordsOf(value)) {
          const named = groundOf(word);
          if (named) color = named;
          else if (PICTURE.test(word)) {
            if (!isDrawn(word)) return;
            // The first lies over the others, but one of glass shows nothing.
            const one = flatGradient(word) ?? 'picture';
            if (one === 'picture' || one.alpha > 0) picture ??= one;
          } else if (!PLACING.test(word)) return;
          clip ||= word === 'text';
        }
      }
      add('background-color', color ?? CLEAR);
      add('background-image', picture);
      add('background-clip', clip);
      break;
    }
    case 'overflow':
      add(name, value.includes('(') ? undefined : /^(?:hidden|clip|auto|scroll)\b/.test(value));
      break;
    case 'width':
    case 'max-width':
    case 'height':
    case 'max-height': {
      const size = lengthOf(value);
      if (!size && value.includes('(')) break;
      const { by, isPart } = size ?? { by: usual, isPart: false };
      const isNothing = isPart ? by({ ...USUAL, whole: 1 }) < 1e-9 : by(USUAL) < MIN_POINTS;
      add(name, !isNothing ? 0 : isPart && name.endsWith('height') ? 1 : 2);
      break;
    }
    case 'min-width':
    case 'min-height': {
      const size = lengthOf(value);
      if (!size && value.includes('(')) break;
      const { by, isPart } = size ?? { by: () => 0, isPart: false };
      // A part of a height that nobody said is nothing.
      if (isPart) add(name, name === 'min-width' && by({ ...USUAL, whole: 1 }) >= 0.1);
      else add(name, by(USUAL) >= MIN_POINTS);
      break;
    }
    case 'padding': {
      const [top = '', right = top, bottom = top, left = right] = wordsOf(value);
      if (/(?:var|attr|if)\(/.test(value)) break;
      add('padding-top', !/^0\D*$/.test(top));
      add('padding-bottom', !/^0\D*$/.test(bottom));
      add('padding-left', lengthOf(left));
      break;
    }
    case 'padding-top':
    case 'padding-bottom':
      add(name, /(?:var|attr|if)\(/.test(value) ? undefined : !/^0\D*$/.test(value));
      break;
    case 'position':
      if (value.includes('(')) break;
      add(name, value === 'absolute' || value === 'fixed');
      add('placed', /^(?:relative|absolute|fixed)$/.test(value));
      break;
    case 'white-space':
      if (value === 'inherit' || value === 'unset') break;
      add(name, /^(?:pre|pre-wrap|pre-line|break-spaces|preserve|preserve-breaks)$/.test(value));
      break;
    case 'animation':
    case 'animation-name': {
      if (value.includes('var(')) break;
      const words = wordsOf(value);
      add('animation', words);
      if (name === 'animation') {
        add('held', isHeld(value, words));
        add('kept', words.includes('forwards') || words.includes('both'));
      }
      break;
    }
    case 'animation-fill-mode':
      add('kept', /\b(?:forwards|both)\b/.test(value));
      break;
    case 'animation-play-state':
    case 'animation-iteration-count':
    case 'animation-duration':
    case 'animation-delay':
    case 'animation-timeline':
    case 'animation-range':
      if (isHeld(value, wordsOf(value)) || /^animation-(?:timeline|range)$/.test(name)) {
        add('held', true);
      }
  }
}

/** It stands still, never ends, or takes longer than a person waits. */
const isHeld = (value: string, words: string[]): boolean =>
  /\b(?:paused|infinite)\b|\(/.test(value.replace(/\b(?:cubic-bezier|steps|linear)\(/g, '')) ||
  words.some((word) => {
    const [, number, unit] = /^([\d.]+(?:e\d+)?)(m?s)?$/.exec(word) ?? [];
    return Number(number) * (unit === 'ms' ? 1 / 1_000 : 1) > 10;
  });

/** What each value is when it hides a text, and when it does not. Of one nobody can tell, both. */
export const HIDES: { readonly [K in Name]?: Values[K] } = {
  display: 'none',
  visibility: 'hidden',
  opacity: 0,
  'font-size': () => 0,
  color: CLEAR,
  'background-color': 'text',
  'background-image': CLEAR,
  overflow: true,
  width: 2,
  height: 2,
  'max-width': 2,
  'max-height': 2,
  'min-width': false,
  'min-height': false,
  'padding-top': false,
  'padding-bottom': false,
  'padding-left': null,
  position: true,
  fill: CLEAR,
  'background-clip': true,
  placed: true,
  'text-indent': { by: () => -FAR_OFF, isPart: false },
  left: { by: () => -FAR_OFF, isPart: false },
  top: { by: () => -FAR_OFF, isPart: false },
  right: { by: () => -FAR_OFF, isPart: false },
  bottom: { by: () => -FAR_OFF, isPart: false },
  'margin-left': { by: () => -FAR_OFF, isPart: false },
  'margin-right': null,
  'margin-top': { by: () => -FAR_OFF, isPart: false },
  transform: 0,
  scale: 0,
  rotate: 0,
  turned: 1,
  zoom: 1e-9,
  ...({ moved: 1, translate: 1, clip: 1, 'clip-path': 1, 'content-visibility': 1 } as const),
  ...({ filter: 1, mask: 1, 'mix-blend-mode': 1, content: 1, contain: 1 } as const),
  ...({ 'grid-template-rows': 1, 'letter-spacing': 1, '-webkit-text-security': 1 } as const),
  'line-height': true,
  ...({ 'font-size-adjust': 1, 'mask-border': 1, 'offset-path': 1 } as const),
};
export const SHOWS: { readonly [K in Name]?: Values[K] } = {
  display: '',
  visibility: 'visible',
  opacity: 1,
  'font-size': () => 12,
  color: null,
  'background-color': CLEAR,
  'background-image': null,
  overflow: false,
  width: 0,
  height: 0,
  'max-width': 0,
  'max-height': 0,
  'min-width': true,
  'min-height': true,
  'padding-top': true,
  'padding-bottom': true,
  'padding-left': null,
  position: false,
  fill: FILLED,
  'background-clip': false,
  placed: false,
  ...({ 'text-indent': null, left: null, top: null, right: null, bottom: null } as const),
  ...({ 'margin-left': null, 'margin-right': null, 'margin-top': null } as const),
  ...({
    transform: 1,
    scale: 1,
    rotate: 1,
    zoom: 1,
    turned: 0,
    moved: 0,
    translate: 0,
    clip: 0,
  } as const),
  ...({ 'clip-path': 0, 'content-visibility': 0, filter: 0, mask: 0, content: 0 } as const),
  ...({ 'mix-blend-mode': 0, contain: 0, 'grid-template-rows': 0, 'letter-spacing': 0 } as const),
  ...({ '-webkit-text-security': 0, 'line-height': false } as const),
  ...({ 'font-size-adjust': 0, 'mask-border': 0, 'offset-path': 0 } as const),
  ...({ 'transform-origin': false, 'backface-visibility': false, flipped: false } as const),
  ...({ stretched: false, larger: false } as const),
};
/** Handed on by the element around, so that what nobody said is not the usual. */
export const INHERITED: ReadonlySet<Name> = new Set<Name>([
  ...(['visibility', 'font-size', 'color', 'fill', 'white-space', 'text-indent'] as const),
  ...(['text-align', 'letter-spacing', '-webkit-text-security', 'line-height'] as const),
  ...(['-webkit-text-stroke', 'text-shadow', 'font-size-adjust'] as const),
]);
const NAMES = new Set(Object.keys(HIDES)) as ReadonlySet<string>;
/** For `@supports`: whether a browser is known to understand `name: value`. */
export function isUnderstood(name: string, value: string): boolean {
  const found: Declaration[] = [];
  understand({ name, value, important: false }, found);
  return found.some((one) => one.value !== UNTOLD);
}

// ---------- lengths ----------

/** They are no sizes in points: what is smaller by a part than these is made larger by a browser. */
const NAMED = new WeakSet<Length>();
const named = (points: number): Length => {
  const length = () => points;
  NAMED.add(length);
  return length;
};
/** Letters of this size are as small as the page says, and those in them too. */
export const isExact = (size: Length): boolean =>
  !NAMED.has(size) && size({ ...USUAL, em: 0 }) === size(USUAL);
const usual = named(12);
/** Where nothing else is known: letters of 12 points, on a page of 800 pixels. */
export const USUAL: Sizes = { em: 12, rem: 12, whole: 600 };

/** Points of a unit; a percent of the window is taken as that of a window of 800 pixels. */
const UNITS: ReadonlyMap<string, number> = new Map([
  ...([
    ['', 0.75],
    ['px', 0.75],
    ['pt', 1],
    ['pc', 12],
    ['in', 72],
    ['cm', 72 / 2.54],
  ] as const),
  ...([
    ['mm', 72 / 25.4],
    ['q', 72 / 101.6],
  ] as const),
  ...['', 's', 'l', 'd'].flatMap((kind) =>
    ['vw', 'vh', 'vmin', 'vmax', 'vi', 'vb'].map((unit) => [kind + unit, 6] as const),
  ),
  ...['cqw', 'cqh', 'cqi', 'cqb', 'cqmin', 'cqmax'].map((unit) => [unit, 6] as const),
]);
const LETTERS: Readonly<Record<string, (sizes: Sizes) => number>> = {
  em: ({ em }) => em,
  ...{ ex: ({ em }) => em / 2, ch: ({ em }) => em / 2, cap: ({ em }) => em * 0.7 },
  ...{ ic: ({ em }) => em, lh: ({ em }) => em * 1.2 },
  rem: ({ rem }) => rem,
  ...{ rex: ({ rem }) => rem / 2, rch: ({ rem }) => rem / 2, rlh: ({ rem }) => rem * 1.2 },
  '%': ({ whole }) => whole / 100,
};
const NUMBER = /^([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)([a-z]*|%)$/;
/** Farther than any page is wide, in points, to the side or up. */
export const FAR_OFF = 500;
/** So far most texts of a line are gone, and none that stands at the edge of the page is whole. */
export const OFF = 100;
/** Farther to the right than any screen is wide. */
export const FAR_ON = 3_000;
/** Of the size of the letters: nearer to each other they are one spot. */
const MIN_ROOM = 0.4;

/** A length, also one worked out from others: `calc(1em - 2px)`, `max(1px, 2vw)`. */
export function lengthOf(value: string): Move | undefined {
  const { by, kind } =
    (value.includes('(') ? worked(value, false) : plainLength(value, false)) ?? {};
  return by && kind !== 'number' ? { by, isPart: value.includes('%') } : undefined;
}
/** What comes out of a sum; `mixed` is a length and a part of one. */
type Kind = 'number' | 'length' | 'part' | 'mixed';
interface Worked {
  by: Length;
  kind: Kind;
}
/** Of what can stand beside each other in a sum; undefined for what cannot. */
function kindOf(all: readonly Worked[]): Kind | undefined {
  const kinds = new Set(all.map(({ kind }) => kind));
  if (kinds.size === 1) return all[0]?.kind;
  return kinds.size === 0 || kinds.has('number') ? undefined : 'mixed';
}
const moveOf = (value: string): Move | null | undefined =>
  lengthOf(value) ?? (value.includes('(') ? undefined : null);

function plainLength(value: string, isWorked: boolean): Worked | undefined {
  const [, digits = '', unit = ''] = NUMBER.exec(value) ?? [];
  if (digits === '') return undefined;
  const number = Number(digits);
  if (unit === '' && isWorked) return { by: () => number, kind: 'number' };
  const points = UNITS.get(unit);
  if (points !== undefined) return { by: () => number * points, kind: 'length' };
  const letters = Object.hasOwn(LETTERS, unit) ? LETTERS[unit] : undefined;
  const kind = unit === '%' ? 'part' : 'length';
  return letters && { by: (sizes) => number * letters(sizes), kind };
}

/** Reads `calc()` and its like. What it does not know makes it nothing. */
function worked(value: string, isWorked: boolean, depth = 0): Worked | undefined {
  const text = value.trim();
  if (depth > 10 || text.length > 500) return undefined;
  const call = /^([a-z-]*)\(([\s\S]*)\)$/.exec(text);
  if (call && isOneBracket(text)) {
    const [, name = '', inside = ''] = call;
    const parts = commaParts(inside).map((part) => worked(part, true, depth + 1));
    const known = parts.filter((part) => part !== undefined);
    const kind = kindOf(known);
    if (known.length < parts.length || !kind) return undefined;
    if ((name === 'calc' || name === '' || name === '-webkit-calc') && parts.length === 1) {
      return known[0];
    }
    const all = known.map(({ by }) => by);
    const [first, second, third] = all as [Length, Length, Length];
    if (name === 'min') return { by: (sizes) => Math.min(...all.map((one) => one(sizes))), kind };
    if (name === 'max') return { by: (sizes) => Math.max(...all.map((one) => one(sizes))), kind };
    if (name === 'abs' && parts.length === 1) {
      return { by: (sizes) => Math.abs(first(sizes)), kind };
    }
    if (name !== 'clamp' || parts.length !== 3) return undefined;
    const by: Length = (sizes) => Math.max(first(sizes), Math.min(second(sizes), third(sizes)));
    return { by, kind };
  }
  if (!isWorked) return undefined;
  // The last sign that stands in no bracket, a sum before a product. A sum has spaces around it.
  let level = 0;
  let at = -1;
  let isSum = false;
  for (let i = text.length - 1; i > 0; i--) {
    const sign = text[i] as string;
    if (sign === ')') level++;
    else if (sign === '(') level--;
    if (level !== 0) continue;
    const isOne =
      /[+-]/.test(sign) && /\s/.test(text[i - 1] ?? '') && /[\s(]/.test(text[i + 1] ?? '');
    if (isOne) {
      at = i;
      isSum = true;
      break;
    }
    if (at < 0 && /[*/]/.test(sign)) at = i;
  }
  if (at < 0) return plainLength(text, true);
  const left = worked(text.slice(0, at), true, depth + 1);
  const right = worked(text.slice(at + 1), true, depth + 1);
  if (!left || !right) return undefined;
  const sign = text[at];
  if (isSum) {
    const kind = kindOf([left, right]);
    const by: Length = (sizes) => left.by(sizes) + (sign === '+' ? 1 : -1) * right.by(sizes);
    return kind && { by, kind };
  }
  if (right.kind === 'number') {
    const by: Length = (sizes) =>
      sign === '*' ? left.by(sizes) * right.by(sizes) : left.by(sizes) / right.by(sizes);
    return { by, kind: left.kind };
  }
  if (sign !== '*' || left.kind !== 'number') return undefined;
  return { by: (sizes) => left.by(sizes) * right.by(sizes), kind: right.kind };
}

const commaParts = (text: string): string[] => partsOf(text, ',');

/** Its first bracket ends with it. */
function isOneBracket(text: string): boolean {
  let level = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') level++;
    else if (text[i] === ')' && --level === 0) return i === text.length - 1;
  }
  return false;
}

/** A number, or a percentage as a part of one. */
export function plainNumber(value: string): number | undefined {
  const { by: own, kind } =
    (value.includes('(') ? worked(value, false) : plainLength(value, true)) ?? {};
  if (kind !== 'number' && kind !== 'part') return undefined;
  if (!own || (!value.includes('(') && !/^[-+.\de]+%?$/.test(value))) return undefined;
  const number = own({ em: 0, rem: 0, whole: 1 });
  return Number.isFinite(number) ? number : undefined;
}

const FONT_SIZES: ReadonlyMap<string, number> = new Map([
  ...([
    ['xx-small', 6.75],
    ['x-small', 7.5],
    ['small', 9.75],
    ['medium', 12],
    ['large', 13.5],
  ] as const),
  ...([
    ['x-large', 18],
    ['xx-large', 24],
    ['xxx-large', 36],
    ['-webkit-xxx-large', 36],
  ] as const),
  ...([['math', 12]] as const),
]);

/** Of the size of the letters around it a percentage is a part. */
function fontSizeOf(value: string): Length | undefined {
  const points = FONT_SIZES.get(value);
  if (points !== undefined) return named(points);
  if (value === 'smaller') return ({ em }) => em / 1.2;
  if (value === 'larger') return ({ em }) => em * 1.2;
  if (value.startsWith('-')) return undefined;
  const length = lengthOf(value)?.by;
  return length && ((sizes) => Math.max(0, length({ ...sizes, whole: sizes.em })));
}

export function angleOf(value: string): number | undefined {
  const [, number = '', unit = ''] =
    /^([-+]?[\d.]+(?:e[-+]?\d+)?)(deg|rad|grad|turn)?$/.exec(value) ?? [];
  if (number === '') return undefined;
  const whole = { deg: 360, rad: 2 * Math.PI, grad: 400, turn: 1 }[unit || 'deg'] as number;
  return (Number(number) / whole) * 2 * Math.PI;
}

/** A number or a percentage as a number from 0 to `whole`. */
function part(value: string, whole: number): number | undefined {
  if (!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?%?$/.test(value)) return undefined;
  const number = Number.parseFloat(value) * (value.endsWith('%') ? whole / 100 : 1);
  return Math.min(whole, Math.max(0, number));
}

// ---------- movements and cuts ----------

interface Call {
  called: string;
  given: string[];
}
/** `translate(-9999px, 0) scale(0)` by its parts. */
function callsOf(value: string): Call[] {
  return wordsAt(value).flatMap((word) => {
    const open = word.indexOf('(');
    if (open <= 0) return [];
    const inside = word.slice(open + 1, word.endsWith(')') ? -1 : undefined);
    return [{ called: word.slice(0, open), given: commaParts(inside).map((one) => one.trim()) }];
  });
}
/** Calls can follow each other without a space. */
function wordsAt(value: string): string[] {
  const words: string[] = [];
  let level = 0;
  let from = 0;
  for (let i = 0; i < value.length; i++) {
    const letter = value[i] as string;
    if (letter === '(') level++;
    else if (letter === ')' && level > 0) level--;
    if (level > 0 || !/[\s)]/.test(letter)) continue;
    const word = value.slice(from, i + 1).trim();
    if (word !== '') words.push(word);
    from = i + 1;
  }
  const last = value.slice(from).trim();
  return last === '' ? words : [...words, last];
}

/** How much smaller a part of `transform` makes the text. */
function factorOf({ called, given }: Call): number | undefined {
  const numbers = given.map(plainNumber);
  const least = (...of: number[]) => Math.min(...of.map(Math.abs));
  switch (called) {
    case 'scale':
    case 'scale3d':
    case 'scalex':
    case 'scaley': {
      const parts = given.slice(0, 2).map(plainNumber);
      return parts.includes(undefined) ? undefined : least(...(parts as number[]));
    }
    case 'rotatex':
    case 'rotatey':
    case 'rotate3d': {
      const angle = angleOf(given.at(-1) ?? '');
      if (angle === undefined) return undefined;
      const isFlat = called === 'rotate3d' && !numbers[0] && !numbers[1];
      return isFlat ? 1 : Math.abs(Math.cos(angle));
    }
    case 'matrix': {
      const [a, b, c, d] = numbers;
      if (a === undefined || b === undefined || c === undefined || d === undefined)
        return undefined;
      // Also of one that lies the two ways of the page on each other.
      const longest = Math.max(Math.hypot(a, b), Math.hypot(c, d));
      return longest === 0 ? 0 : Math.min(least(longest), Math.abs(a * d - b * c) / longest);
    }
    case 'rotate':
    case 'rotatez':
    case 'perspective':
    case 'scalez':
      return 1;
    case 'skew':
    case 'skewx':
    case 'skewy':
      return given.some((one) => angleOf(one) === undefined) ? undefined : 1;
  }
  return called.startsWith('translate') ? 1 : undefined;
}

const isTurn = ({ called, given: [first = ''] }: Call): boolean =>
  /^rotatez?$/.test(called) && Math.abs(Math.sin(angleOf(first) ?? 0)) > 0.5;

const isFlip = ({ called, given }: Call): boolean =>
  /^rotate(?:x|y|3d)$/.test(called) && Math.cos(angleOf(given.at(-1) ?? '') ?? 0) < 0;

function movedBy({ called, given }: Call): Level | undefined {
  if (called === 'matrix') {
    const [x, y] = given.slice(4).map((one) => plainNumber(one));
    return x === undefined || y === undefined ? undefined : awayBy(Math.min(x, y) * 0.75, x * 0.75);
  }
  if (!called.startsWith('translate')) return 0;
  // Before or behind the page: what is seen of it hangs on how far away the eye is.
  const [deep = ''] = called === 'translatez' ? given : given.slice(2);
  if (Math.abs(lengthOf(deep)?.by(USUAL) ?? 0) > OFF) return 1;
  const moves = called === 'translatez' ? [] : given.slice(0, 2).map(awayOf);
  return moves.includes(undefined) ? undefined : (Math.max(0, ...(moves as Level[])) as Level);
}

const awayBy = (back: number, on: number): Level =>
  back <= -FAR_OFF || on > FAR_ON ? 2 : back <= -OFF ? 1 : 0;
/** What a movement of `value` does to a text. */
function awayOf(value: string): Level | undefined {
  const move = lengthOf(value);
  return move && awayAt(move, USUAL);
}
/** By its own width or more a text at the edge of the page is moved off it. */
export function awayAt({ by, isPart }: Move, sizes: Sizes): Level {
  if (!isPart) return awayBy(by(sizes), by(sizes));
  const own = by({ ...sizes, whole: 1 }) - by({ ...sizes, whole: 0 });
  return Math.abs(own) >= 1 || awayBy(by(sizes), by(sizes)) > 0 ? 1 : 0;
}

/** `rect(top, right, bottom, left)` with nothing between two of its sides. */
function isShut(value: string): boolean {
  const sides =
    /^rect\(([^()]*)\)$/
      .exec(value)?.[1]
      ?.split(/[\s,]+/)
      .filter(Boolean) ?? [];
  const [top, right, bottom, left] = sides.map(
    (side) => lengthOf(side)?.by({ ...USUAL, whole: 0 }) ?? Number.NaN,
  );
  if (sides.length !== 4) return false;
  const isLess = (to: number | undefined, from: number | undefined) =>
    (to as number) - (from as number) < MIN_POINTS;
  return isLess(bottom, top) || isLess(right, left);
}

/** What a `clip-path` leaves of a text; the size of the element is not known. */
function cutAwayBy(value: string): Level | undefined {
  const [{ called = '', given = [] } = {}] = callsOf(value);
  if (called === '') return 0;
  const words = wordsOf(given[0] ?? '');
  if (called === 'polygon') {
    const points = given
      .filter((point) => !/^(?:nonzero|evenodd)$/.test(point))
      .map((point) => wordsOf(point).map((one) => lengthOf(one)?.by({ em: 0, rem: 0, whole: 1 })));
    if (points.some((point) => point.length !== 2 || point.includes(undefined))) return undefined;
    // Twice its area, of an element of one point: a length that is no part of it counts as that.
    const area = Math.abs(
      points.reduce((sum, [x = 0, y = 0], i) => {
        const [nextX = 0, nextY = 0] = points[(i + 1) % points.length] ?? [];
        return sum + x * nextY - nextX * y;
      }, 0),
    );
    return area < 0.02 ? 2 : area < 1 || (area < 400 && !value.includes('%')) ? 1 : 0;
  }
  if (called === 'circle' || called === 'ellipse') {
    // Of a wide line it leaves only the middle.
    const [first = ''] = words;
    const size = first === '' || first === 'at' ? undefined : lengthOf(first);
    return size && size.by({ ...USUAL, whole: 100 }) <= 0.5 ? 2 : 1;
  }
  if (called !== 'inset') return undefined;
  const sides = words.slice(0, words.includes('round') ? words.indexOf('round') : undefined);
  const lengths = sides.map((side) => lengthOf(side)?.by);
  if (lengths.includes(undefined)) return undefined;
  const by = (whole: number) => {
    const [top = 0, right = top, bottom = top, left = right] = (lengths as Length[]).map((one) =>
      one({ ...USUAL, whole }),
    );
    return [top + bottom, right + left];
  };
  // Of the element, and beside that so many points: of a text of one line nothing is left.
  const cut = by(0);
  const parts = by(1).map((all, i) => all - (cut[i] as number));
  if (parts.some((one) => one >= 1)) return cut.some((one) => one < 0) ? 1 : 2;
  return cut.some((one) => one >= USUAL.em) ? 1 : 0;
}

/** What a `filter` leaves. */
function filteredBy(value: string): Level {
  return callsOf(value).reduce<Level>((most, { called, given: [first = ''] }) => {
    const amount = plainNumber(first) ?? 1;
    let own: Level = 0;
    if (called === 'opacity') own = amount <= MIN_OPACITY ? 2 : 0;
    else if (called === 'blur') own = (lengthOf(first)?.by(USUAL) ?? 0) >= MIN_POINTS ? 1 : 0;
    else if (called === 'brightness') own = amount < 0.1 || amount > 5 ? 1 : 0;
    else if (called === 'contrast') own = amount < 0.1 ? 1 : 0;
    else if (called === 'url' || called === 'invert') own = 1;
    return own > most ? own : most;
  }, 0);
}

function maskedBy(value: string): Level | undefined {
  if (!value.includes('(')) return 0;
  const [first = ''] = commaParts(value);
  const gradient = /^\s*([a-z-]*gradient\([\s\S]*\))/.exec(first)?.[1];
  // One of a picture lets through what the picture says; one that is not there lets nothing through.
  if (gradient === undefined) return PICTURE.test(first.trim()) ? 1 : undefined;
  const colors = colorsIn(gradient);
  if (colors === undefined) return undefined;
  // Of a picture that covers it nobody can tell where it lies, or how large it is.
  return colors.length > 0 && colors.every(({ alpha }) => alpha <= MIN_OPACITY) ? 2 : 1;
}

// ---------- colours ----------

function hexColor(digits: string): Color | undefined {
  if (!/^(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/.test(digits)) return undefined;
  const long = digits.length > 4 ? digits : digits.replace(/./g, '$&$&');
  const channel = (at: number) => Number.parseInt(long.slice(at, at + 2) || 'ff', 16);
  return { red: channel(0), green: channel(2), blue: channel(4), alpha: channel(6) / 255 };
}

const channelsOf = (color: Color): number[] => [color.red, color.green, color.blue];
export const isAlike = (one: Color, two: Color): boolean =>
  channelsOf(one).every(
    (value, i) => Math.abs(value - (channelsOf(two)[i] as number)) <= SAME_COLOR,
  );

export function mix(over: Color, under: Color): Color {
  const { alpha } = over;
  const channel = (a: number, b: number) => a * alpha + b * (1 - alpha);
  return {
    red: channel(over.red, under.red),
    green: channel(over.green, under.green),
    blue: channel(over.blue, under.blue),
    alpha: 1,
  };
}

/** The colours of a gradient; undefined when one of them cannot be told. */
function colorsIn(gradient: string): Color[] | undefined {
  const inside = gradient.slice(gradient.indexOf('(') + 1, -1);
  const colors: Color[] = [];
  for (const word of wordsOf(inside)) {
    // The old way to write a stop.
    const own = /^(?:from|to|color-stop)\((?:[\d.%]+,)?(.*)\)$/.exec(word)?.[1]?.trim() ?? word;
    const color = colorOf(own);
    if (color) colors.push(color);
    else if (/^(?!calc|min|max|clamp)[a-z-]+\(/.test(own)) return undefined;
  }
  return colors;
}

/** A gradient has colours, lengths and places in it; one with anything else is none. */
const isDrawn = (value: string): boolean =>
  !/gradient\(/.test(value) ||
  !/[\s,(](?:initial|inherit|unset|revert|revert-layer)[\s,)]/.test(value);

/** The colour of a gradient from one colour to the same. */
function flatGradient(value: string): Color | undefined {
  if (!/^[a-z-]*gradient\(.*\)$/s.test(value) || !isOneBracket(value)) return undefined;
  const [first, ...others] = colorsIn(value) ?? [];
  return first && others.every((one) => one.alpha === first.alpha && isAlike(one, first))
    ? first
    : undefined;
}

const CHANNEL = /^(?:none|[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?%?)$/;
const HUE = /^(?:none|[-+]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[-+]?\d+)?(?:deg)?)$/;

/** The three or four numbers of a colour: with commas between all of them, as in old styles, or with
 * spaces and a stroke before the last. */
function channelsIn(inside: string, isOld: boolean): string[] | undefined {
  if (inside.includes(',')) {
    const parts = inside.split(',').map((one) => one.trim());
    const isRight = parts.length === 3 || parts.length === 4;
    return isOld && isRight && !parts.some((one) => /[\s/]|none|^$/.test(one)) ? parts : undefined;
  }
  const [main = '', alpha, ...none] = inside.split('/').map((one) => one.trim());
  const parts = main.split(/\s+/);
  if (parts.length !== 3 || none.length > 0 || alpha === '') return undefined;
  return alpha === undefined ? parts : [...parts, alpha];
}

/** Without a doctype a colour needs no `#`; only `color` and `background-color` take it. Then it is
 * not certain, as anywhere: `isSound` does not know it. */
const bareColor = (value: string): Color | undefined => {
  // One that begins as a number does is filled up with zeros.
  if (/^\d[\da-f]{0,5}$/.test(value)) return hexColor(value.padStart(6, '0'));
  return /^(?:[\da-f]{3}|[\da-f]{6})$/.test(value) ? hexColor(value) : undefined;
};

/** The ways to write a colour that later browsers know
 * (https://www.w3.org/TR/css-color-4/#color-conversion-code). */
function laterColor(value: string): Color | undefined {
  const [, kind = '', inside = ''] =
    /^(hwb|(?:ok)?lab|(?:ok)?lch|color)\(([^()]*)\)$/.exec(value) ?? [];
  const [, space = '', rest = ''] =
    kind === 'color' ? (/^\s*([a-z][a-z\d-]*)\s([\s\S]*)$/.exec(inside) ?? []) : ['', '', inside];
  const words = channelsIn(rest, false);
  const isAngled = (at: number) => at === (kind === 'hwb' ? 0 : kind.endsWith('lch') ? 2 : -1);
  if (!words?.every((word, at) => (isAngled(at) ? HUE : CHANNEL).test(word))) return undefined;
  const alpha = part(words[3] ?? '1', 1);
  if (alpha === undefined) return undefined;
  const all = (...channels: number[]): Color => {
    const [red = 0, green = red, blue = red] = channels.map(
      (channel) => 255 * Math.min(1, Math.max(0, channel)),
    );
    return { red, green, blue, alpha };
  };
  const shown = (linear: number): number =>
    linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
  if (kind === 'color') {
    const [red, green, blue] = words.map((word) => part(word, 1));
    if (red === undefined || green === undefined || blue === undefined) return undefined;
    if (space === 'srgb' || space === 'display-p3') return all(red, green, blue);
    return space === 'srgb-linear' ? all(shown(red), shown(green), shown(blue)) : undefined;
  }
  const [first = Number.NaN, second = Number.NaN, third = Number.NaN] = words.map((word) =>
    word === 'none' ? 0 : Number.parseFloat(word),
  );
  if (Number.isNaN(first + second + third)) return undefined;
  if (kind === 'hwb') {
    const [white, black] = [second / 100, third / 100];
    if (white + black >= 1) return all(white / (white + black));
    const pure = colorOf(`hsl(${first} 100% 50%)`);
    if (!pure) return undefined;
    return all(...channelsOf(pure).map((one) => (one / 255) * (1 - white - black) + white));
  }
  // Of 1 or of 100 %; the others of 100 either way.
  const isOk = kind.startsWith('ok');
  const isPart = (at: number) => words[at]?.endsWith('%') === true;
  const light = first / (isOk && !isPart(0) ? 1 : 100);
  if (light >= 1) return all(1);
  if (light <= 0) return all(0);
  const whole = isOk ? 0.4 : kind === 'lab' ? 125 : 150;
  const from = (number: number, at: number) => (isPart(at) ? (number / 100) * whole : number);
  const isRound = kind.endsWith('lch');
  const chroma = from(second, 1);
  const angle = (third * Math.PI) / 180;
  const a = isRound ? chroma * Math.cos(angle) : chroma;
  const b = isRound ? chroma * Math.sin(angle) : from(third, 2);
  const times = (rows: number[][], by: number[]): number[] =>
    rows.map((row) => row.reduce((sum, one, i) => sum + one * (by[i] as number), 0));
  if (isOk) {
    const lms = [
      light + 0.3963377774 * a + 0.2158037573 * b,
      light - 0.1055613458 * a - 0.0638541728 * b,
      light - 0.0894841775 * a - 1.291485548 * b,
    ].map((one) => one ** 3);
    const linear = times(
      [
        [4.0767416621, -3.3077115913, 0.2309699292],
        [-1.2684380046, 2.6097574011, -0.3413193965],
        [-0.0041960863, -0.7034186147, 1.707614701],
      ],
      lms,
    );
    return all(...linear.map(shown));
  }
  const y = (100 * light + 16) / 116;
  const cube = (one: number) =>
    one ** 3 > 216 / 24_389 ? one ** 3 : (116 * one - 16) / (24_389 / 27);
  const xyz = [0.9642956764 * cube(y + a / 500), cube(y), 0.8251046025 * cube(y - b / 200)];
  // From the white of paper (D50) to that of a screen, and to its colours.
  const linear = times(
    [
      [3.1341358529, -1.6173863321, -0.490661946],
      [-0.9787954765, 1.9162543774, 0.0334427342],
      [0.0719553958, -0.2289767598, 1.4053860359],
    ],
    xyz,
  );
  return all(...linear.map(shown));
}

/** The browser's own page and what is written on it
 * (https://www.w3.org/TR/css-color-4/#css-system-colors, and the old names of the same). */
const CANVAS = new Set(
  (
    'canvas field window activecaption appworkspace background inactivecaption infobackground ' +
    'menu scrollbar'
  ).split(' '),
);
const CANVAS_TEXT = new Set(
  'canvastext fieldtext buttontext windowtext captiontext infotext menutext'.split(' '),
);
export const BUTTON: Color = { red: 239, green: 239, blue: 239, alpha: 1 };

/** A colour as CSS writes it, in small letters. */
export function colorOf(value: string): Color | undefined {
  if (value === 'transparent') return CLEAR;
  if (value.startsWith('#')) return hexColor(value.slice(1));
  const named = COLOR_NAMES.get(value);
  if (named) return hexColor(named);
  if (CANVAS.has(value)) return WHITE;
  if (CANVAS_TEXT.has(value)) return BLACK;
  if (/^(?:buttonface|threedface|buttonhighlight|buttonshadow)$/.test(value)) return BUTTON;
  if (value.startsWith('color-mix(')) return mixedColor(value);
  if (value.startsWith('light-dark(')) {
    // The dark one is for a part of the readers, and only when the page asks for it.
    const [light, dark, ...none] = commaParts(value.slice(11, -1)).map((one) =>
      colorOf(one.trim()),
    );
    return dark && none.length === 0 ? light : undefined;
  }
  const [, kind, inside = ''] = /^(rgb|hsl)a?\(([^()]*)\)$/.exec(value) ?? [];
  if (!kind) return laterColor(value);
  const given = channelsIn(inside, true);
  if (!given) return undefined;
  // The old way takes parts for all three colours or for none, and always for the last two of `hsl`.
  const ofParts = given.slice(kind === 'hsl' ? 1 : 0, 3).filter((one) => one.endsWith('%')).length;
  if (
    inside.includes(',') &&
    ofParts !== (kind === 'hsl' ? 2 : 3) &&
    (kind === 'hsl' || ofParts > 0)
  ) {
    return undefined;
  }
  const parts = given.map((word) => (word === 'none' ? '0' : word));
  const alpha = part(parts[3] ?? '1', 1);
  if (alpha === undefined) return undefined;
  if (kind === 'rgb') {
    const [red, green, blue] = parts.map((word) => part(word, 255));
    if (red === undefined || green === undefined || blue === undefined) return undefined;
    return { red, green, blue, alpha };
  }
  const hue = ((angleOf(parts[0] as string) ?? Number.NaN) * 180) / Math.PI;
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

const MIXED_IN =
  /^in\s+(?:srgb|srgb-linear|display-p3|lab|oklab|xyz|xyz-d50|xyz-d65|(?:hsl|hwb|lch|oklch)(?:\s+(?:shorter|longer|increasing|decreasing)\s+hue)?)$/;
/** `color-mix(in srgb, red 20%, white)`. In other spaces the mixture is a little darker or lighter
 * than here. */
function mixedColor(value: string): Color | undefined {
  const [space = '', ...given] = commaParts(value.slice(value.indexOf('(') + 1, -1));
  if (!MIXED_IN.test(space.trim())) return undefined;
  const parts = given.map((one) => {
    const words = wordsOf(one);
    const share = words.find((word) => /^[\d.]+%$/.test(word));
    const color = colorOf(words.find((word) => word !== share) ?? '');
    const isRight = words.length === (share === undefined ? 1 : 2);
    const part = share === undefined ? undefined : Number.parseFloat(share) / 100;
    return { color: isRight && (part ?? 0) <= 1 ? color : undefined, share: part };
  });
  const [one, two] = parts;
  if (!one?.color || !two?.color || parts.length !== 2) return undefined;
  const first = one.share ?? (two.share === undefined ? 0.5 : 1 - two.share);
  const second = two.share ?? 1 - first;
  const sum = first + second;
  if (sum <= 0) return undefined;
  const [a, b] = [first / sum, second / sum];
  const alpha = one.color.alpha * a + two.color.alpha * b;
  const channel = (key: 'red' | 'green' | 'blue') =>
    alpha === 0
      ? 0
      : ((one.color as Color)[key] * (one.color as Color).alpha * a +
          (two.color as Color)[key] * (two.color as Color).alpha * b) /
        alpha;
  const [red, green, blue] = [channel('red'), channel('green'), channel('blue')];
  return { red, green, blue, alpha: alpha * Math.min(1, sum) };
}

const groundOf = (value: string): Color | 'text' | undefined =>
  value === 'currentcolor' ? 'text' : colorOf(value);

/** A colour of `<font color>` or `bgcolor`, where any text names one: `ffffff` is white
 * (https://html.spec.whatwg.org/multipage/common-microsyntaxes.html#rules-for-parsing-a-legacy-colour-value). */
export function attributeColor(given: string): Color | undefined {
  const value = lettered(given).trim().toLowerCase();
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
