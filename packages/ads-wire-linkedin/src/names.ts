// Names of objects: at most 200 bytes, and always with their marker at the end (Q41.1022).

const MAX_NAME = 200;
const bytes = (text: string) => new TextEncoder().encode(text).length;
const ending = (marker: string) => ` [${marker}]`;

export function hasMarker(name: string, marker: string): boolean {
  return marker !== '' && name.endsWith(ending(marker));
}

/** A text with more in it than white space. `problem` is the text of the exception. */
export function filled(text: unknown, problem: string): string {
  if (typeof text !== 'string' || text.trim() === '') throw new TypeError(problem);
  return text;
}

/** The name, cut before ` [<marker>]` when it is too long, never inside a character as a reader sees it. */
export function fitName(name: string, marker: string): string {
  if (!hasMarker(name, marker)) throw new TypeError('The name does not end with its marker');
  if (bytes(name) <= MAX_NAME) return name;
  const end = ending(marker);
  let room = MAX_NAME - bytes(end);
  if (room < 0) throw new TypeError('The marker is longer than a name may be');
  let kept = '';
  const characters = new Intl.Segmenter('en', { granularity: 'grapheme' });
  for (const { segment } of characters.segment(name.slice(0, -end.length))) {
    room -= bytes(segment);
    if (room < 0) break;
    kept += segment;
  }
  return kept + end;
}
