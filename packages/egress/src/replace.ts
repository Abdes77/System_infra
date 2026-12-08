// Replaces every occurrence of any of a set of strings in one pass over a text, in time that
// grows with the length of the text plus the length of the strings, never with their product
// (the automaton of Aho and Corasick, "Efficient string matching", 1975, written here because the
// gate takes no dependency). Both sides come from outside: a secret value such as 'aa...abaa...a'
// against a response body of 'aa...a' keeps `indexOf`, `split` and a RegExp of alternatives busy
// for seconds, in the one thread every tenant shares.

/**
 * What happens where occurrences overlap. 'merge': the whole stretch they cover is replaced once,
 * with the answer for the occurrence that starts it, so nothing of a key is left standing.
 * 'exact': only whole occurrences are replaced, a longer one before the ones inside it, so each
 * replaced stretch is exactly one key.
 */
export type Overlap = 'merge' | 'exact';

/**
 * A function that replaces every occurrence of one of `keys` in a text with what `to` answers for
 * that key. Empty keys are ignored; what was put in is never searched again.
 */
export function replacer(
  keys: Iterable<string>,
  to: (key: string) => string,
  overlap: Overlap = 'merge',
): (text: string) => string {
  const list = [...new Set(keys)].filter((key) => typeof key === 'string' && key !== '');
  if (list.length === 0) return (text) => text;
  const lengths = list.map((key) => key.length);

  // The trie of the keys. A node's first edge sits in two arrays (most nodes of a few long keys
  // have one edge only); any further edge is in `more`, by node and character.
  const size = 1 + lengths.reduce((sum, length) => sum + length, 0);
  const firstCode = new Int32Array(size).fill(-1);
  const firstChild = new Int32Array(size);
  const more = new Map<number, number>();
  const child = (node: number, code: number): number | undefined => {
    if (firstCode[node] === code) return firstChild[node];
    return more.size === 0 ? undefined : more.get(node * 0x10000 + code);
  };
  const parent = new Int32Array(size);
  const codeOf = new Int32Array(size);
  /** The node to go on from when no edge fits: the longest shorter end of what was read. */
  const fail = new Int32Array(size);
  /** The longest key that ends where a node ends; -1 when none does. */
  const ends = new Int32Array(size).fill(-1);
  const terminal = new Int32Array(list.length);
  const levels: number[][] = [];
  let nodes = 1;
  list.forEach((key, index) => {
    let node = 0;
    for (let i = 0; i < key.length; i++) {
      const code = key.charCodeAt(i);
      let next = child(node, code);
      if (next === undefined) {
        next = nodes++;
        if (firstCode[node] === -1) {
          firstCode[node] = code;
          firstChild[node] = next;
        } else more.set(node * 0x10000 + code, next);
        parent[next] = node;
        codeOf[next] = code;
        let level = levels[i];
        if (level === undefined) {
          level = [];
          levels[i] = level;
        }
        level.push(next);
      }
      node = next;
    }
    ends[node] = index;
    terminal[index] = node;
  });
  // Level by level, so the node a `fail` points to (a shorter one) is finished before it is read.
  for (const level of levels) {
    for (const node of level) {
      const up = parent[node] as number;
      if (up !== 0) {
        const code = codeOf[node] as number;
        let from = fail[up] as number;
        let target = child(from, code);
        while (target === undefined && from !== 0) {
          from = fail[from] as number;
          target = child(from, code);
        }
        fail[node] = target ?? 0;
      }
      if (ends[node] === -1) ends[node] = ends[fail[node] as number] as number;
    }
  }
  /** For a key, the longest other key it ends with; -1 when none. */
  const shorter = list.map(
    (_key, index) => ends[fail[terminal[index] as number] as number] as number,
  );
  // Most of a text cannot start a key: those characters are passed without a look into the trie.
  const opens = new Uint8Array(256);
  let wide = false;
  for (const key of list) {
    const code = key.charCodeAt(0);
    if (code < 256) opens[code] = 1;
    else wide = true;
  }
  const exact = overlap === 'exact';

  return (text) => {
    // The stretches to replace, in order and apart: start, end, and the key that answers.
    const starts: number[] = [];
    const stops: number[] = [];
    const which: number[] = [];
    let count = 0;
    let node = 0;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      if (node === 0 && (code < 256 ? opens[code] === 0 : !wide)) continue;
      let next = child(node, code);
      while (next === undefined && node !== 0) {
        node = fail[node] as number;
        next = child(node, code);
      }
      node = next ?? 0;
      // The longest key that ends here; in 'exact', a shorter one when that one cannot stand.
      for (
        let key = ends[node] as number;
        key !== -1;
        key = exact ? (shorter[key] as number) : -1
      ) {
        let start = i + 1 - (lengths[key] as number);
        let answers = key;
        // Earlier stretches that lie inside this one give way to it.
        let keep = count;
        while (keep > 0 && (starts[keep - 1] as number) >= start) keep--;
        if (keep > 0 && (stops[keep - 1] as number) > start) {
          // It reaches into an earlier stretch that started before it.
          if (exact) continue;
          keep--;
          start = starts[keep] as number;
          answers = which[keep] as number;
        }
        starts[keep] = start;
        stops[keep] = i + 1;
        which[keep] = answers;
        count = keep + 1;
        break;
      }
    }
    if (count === 0) return text;
    const parts: string[] = [];
    let at = 0;
    for (let r = 0; r < count; r++) {
      parts.push(text.slice(at, starts[r]), to(list[which[r] as number] as string));
      at = stops[r] as number;
    }
    parts.push(text.slice(at));
    return parts.join('');
  };
}
