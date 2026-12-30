// How many signs a pattern reads in a text: the search of the language's own definition of `RegExp`,
// step by step, with a count at each sign that is compared. It knows only what the patterns counted in
// the tests are written with, and throws on the rest, so that none it does not understand is counted wrong.

/** Goes on from `at`; true when the rest of the pattern was found. */
type Next = (at: number) => boolean;
type Step = (at: number, next: Next) => boolean;

/** What stands for one sign: `\p{M}`, `\s`, a sign as `\u200B` that is no half of a pair, a class. */
const SIGN = String.raw`\\[pP]\{M\}|\\s|\\u(?![dD][89a-fA-F])[0-9a-fA-F]{4}|\[(?:[^\]\\]|\\.)*\]`;
/** One piece of a pattern: a group, `^`, `$`, `(?<!` before one sign, or a sign; and how often it stands. */
const PIECE = new RegExp(String.raw`(\(\?:)|(\^)|(\$)|\(\?<!(${SIGN})\)|(${SIGN})`, 'y');
const TIMES = /\{(\d+)\}|([*+])/y;

/** Searches `pattern` in `text` and says whether it was found and how many signs were read for it. */
export function readsOf(pattern: RegExp, text: string): { found: boolean; reads: number } {
  const { source, flags } = pattern;
  if (flags !== 'u' && flags !== '') throw new Error(`not counted: the flags ${flags}`);
  // Without `u` a pattern reads units, and with it code points.
  const signs = flags === 'u' ? [...text] : text.split('');
  let reads = 0;
  let place = 0;

  const take = (sticky: RegExp): RegExpExecArray | null => {
    sticky.lastIndex = place;
    const got = sticky.exec(source);
    if (got !== null) place = sticky.lastIndex;
    return got;
  };
  const isSign = (sign: string): ((at: number) => boolean) => {
    // Without `u` it is a `p` and the signs in the braces.
    if (/^\\p/i.test(sign) && flags !== 'u') throw new Error(`not counted: ${sign} without u`);
    const alone = new RegExp(`^(?:${sign})$`, flags);
    return (at) => {
      if (at < 0 || at >= signs.length) return false;
      reads += 1;
      return alone.test(signs[at] as string);
    };
  };
  const times = (step: Step, count: number): Step => {
    const from = (done: number, at: number, next: Next): boolean =>
      done === count ? next(at) : step(at, (to) => from(done + 1, to, next));
    return (at, next) => from(0, at, next);
  };
  /** As often as it goes, then once less each time; a turn that reads nothing is none. */
  const anyTimes = (step: Step): Step => {
    const more: Step = (at, next) => step(at, (to) => to > at && more(to, next)) || next(at);
    return more;
  };
  const piece = (): Step => {
    const got = take(PIECE);
    if (got === null) throw new Error(`not counted: ${source.slice(place)}`);
    if (got[2] !== undefined) return (at, next) => at === 0 && next(at);
    if (got[3] !== undefined) return (at, next) => at === signs.length && next(at);
    if (got[4] !== undefined) {
      const before = isSign(got[4]);
      return (at, next) => !before(at - 1) && next(at);
    }
    if (got[5] !== undefined) {
      const here = isSign(got[5]);
      return (at, next) => here(at) && next(at + 1);
    }
    const inside = choice();
    if (source[place] !== ')') throw new Error(`not counted: ${source.slice(place)}`);
    place += 1;
    return inside;
  };
  const row = (): Step => {
    let whole: Step = (at, next) => next(at);
    while (place < source.length && source[place] !== '|' && source[place] !== ')') {
      const before = whole;
      const one = piece();
      const count = take(TIMES);
      let step = one;
      if (count?.[1] !== undefined) step = times(one, Number(count[1]));
      else if (count?.[2] === '*') step = anyTimes(one);
      else if (count?.[2] === '+') step = (at, next) => one(at, (to) => anyTimes(one)(to, next));
      whole = (at, next) => before(at, (to) => step(to, next));
    }
    return whole;
  };
  const choice = (): Step => {
    const ways = [row()];
    while (source[place] === '|') {
      place += 1;
      ways.push(row());
    }
    return (at, next) => ways.some((way) => way(at, next));
  };

  const whole = choice();
  if (place < source.length) throw new Error(`not counted: ${source.slice(place)}`);
  let found = false;
  for (let at = 0; at <= signs.length && !found; at += 1) found = whole(at, () => true);
  return { found, reads };
}
