// Integers of JSON that a double cannot hold, such as an id of 19 digits. They go through `JSON.parse`
// as strings with a mark before the digits. A reviver could give the digits too, but it is called for
// every value of the file: with one such integer beside 5 million `{}` that took 13 s in one stretch
// and 1.5 GB.
import { Pieces } from './pieces.ts';

const isDigit = (c: number) => c >= 0x30 && c <= 0x39;

/** Whether a string in JSON could give `mark`, of 0 to 9 and a to f, written plainly or escaped. */
function holds(text: string, mark: string): boolean {
  if (text.includes(mark)) return true;
  // The only escape that gives such a character.
  if (!text.includes('\\u00')) return false;
  const either = Array.from(mark, (c) => `(?:${c}|\\\\u00${c.charCodeAt(0).toString(16)})`);
  return new RegExp(either.join('')).test(text);
}

/** The mark before the integers of one text, which no string and no key of that text holds. */
export class IntegerMark {
  readonly #mark: string;

  /** `next` gives a mark to try: one that no file can foresee, so that few are tried. */
  constructor(text: string, next: () => string = () => crypto.randomUUID().slice(0, 8)) {
    let mark = next();
    while (holds(text, mark)) mark = next();
    this.#mark = mark;
  }

  /** The text with the integers that begin at `starts`, in ascending order, as marked strings. */
  put(text: string, starts: readonly number[]): string {
    const opening = `"${this.#mark}`;
    const pieces = new Pieces();
    let from = 0;
    for (const start of starts) {
      let end = start + 1;
      while (isDigit(text.charCodeAt(end))) end++;
      pieces.push(text.slice(from, start));
      pieces.push(opening);
      pieces.push(text.slice(start, end));
      pieces.push('"');
      from = end;
    }
    pieces.push(text.slice(from));
    return pieces.text();
  }

  /** The digits of a marked string; any other string as it is. */
  offText(value: string): string {
    return value.startsWith(this.#mark) ? value.slice(this.#mark.length) : value;
  }

  /** JSON made of parsed values, its marked strings as the numbers they were. */
  offJson(json: string): string {
    const opening = `"${this.#mark}`;
    const pieces = new Pieces();
    let from = 0;
    // Not by one `replace`: for 3 million integers that held 460 MB.
    for (let at = json.indexOf(opening); at >= 0; at = json.indexOf(opening, from)) {
      const start = at + opening.length;
      const end = json.indexOf('"', start);
      pieces.push(json.slice(from, at));
      pieces.push(json.slice(start, end));
      from = end + 1;
    }
    if (!from) return json;
    pieces.push(json.slice(from));
    return pieces.text();
  }
}
