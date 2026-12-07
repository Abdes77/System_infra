// The words of the search index (step S099): the index, the query and the second test of a match
// split text in the same way.
import { describe, expect, it } from 'vitest';
import {
  matchesQuery,
  QUERY_WORDS_MAX,
  queryWords,
  searchText,
  searchWords,
  tsQueryText,
} from '../src/index.ts';

const type = {
  id: 't',
  key: 't',
  storage: 'json',
  fields: [
    { id: 'a', key: 'a', type: 'text' },
    { id: 'b', key: 'b', type: 'number' },
    { id: 'c', key: 'c', type: 'longText' },
    { id: 'd', key: 'd', type: 'choice' },
    { id: 'e', key: 'e', type: 'email' },
  ],
} as never;

describe('search words', () => {
  it('cuts text into lower-case runs of letters and digits', () => {
    expect(searchWords("Zoë's e-mail: A.B@Example.COM, +49 30 555")).toEqual([
      'zoë',
      's',
      'e',
      'mail',
      'a',
      'b',
      'example',
      'com',
      '49',
      '30',
      '555',
    ]);
    expect(searchWords('')).toEqual([]);
    expect(searchWords('x'.repeat(100))[0]).toHaveLength(64);
  });

  it('indexes only text, long text, email, phone and URL fields', () => {
    expect(searchText(type, { a: 'Alpha', b: 5 as never, c: 'Beta', d: 'won', e: 'x@y.z' })).toBe(
      'Alpha Beta x@y.z',
    );
    expect(searchText(type, undefined)).toBe('');
  });

  it('takes at most eight different words of a query and quotes each as a prefix', () => {
    const words = queryWords('a a b c d e f g h i j');
    expect(words).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']);
    expect(words).toHaveLength(QUERY_WORDS_MAX);
    expect(tsQueryText(['ab', 'c'])).toBe("'ab':* & 'c':*");
    expect(queryWords("'; drop table x; --")).toEqual(['drop', 'table', 'x']);
  });

  it('matches when every query word starts a word of the text', () => {
    expect(matchesQuery(['zeb', 'cor'], 'Zebra Corp')).toBe(true);
    expect(matchesQuery(['zeb', 'xyz'], 'Zebra Corp')).toBe(false);
    expect(matchesQuery(['ebra'], 'Zebra Corp')).toBe(false);
    expect(matchesQuery([], 'Zebra Corp')).toBe(false);
  });
});
