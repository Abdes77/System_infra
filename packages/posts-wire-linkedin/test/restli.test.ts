// @vitest-environment node
// @erp/linkedin-restli hands on the encoding of advertising's wire and is no second copy of it.
import * as handedOn from '@erp/linkedin-restli';
import { describe, expect, it } from 'vitest';
// By its path: this package does not name advertising's as a dependency.
import * as restli from '../../ads-wire-linkedin/src/restli.ts';
import * as request from '../src/request.ts';

/** The functions of each by their names. */
const [given, own]: Record<string, unknown>[] = [{ ...handedOn }, { ...restli }];
const COMMENT = 'urn:li:comment:(urn:li:activity:7000000000000000002,7000000000000000003)';
const ENCODED =
  'urn%3Ali%3Acomment%3A%28urn%3Ali%3Aactivity%3A7000000000000000002%2C7000000000000000003%29';

describe('@erp/linkedin-restli', () => {
  it('hands on five functions and nothing else', () => {
    expect(Object.keys(given ?? {}).sort()).toEqual([
      'fields',
      'list',
      'literal',
      'record',
      'value',
    ]);
  });

  it.each(['fields', 'list', 'literal', 'record', 'value'] as const)(
    '%s is the same one',
    (name) => {
      expect(given?.[name]).toBeTypeOf('function');
      expect(given?.[name]).toBe(own?.[name]);
    },
  );

  it('src/request.ts hands three of them on to the package', () => {
    expect(request.list).toBe(restli.list);
    expect(request.record).toBe(restli.record);
    expect(request.value).toBe(restli.value);
  });

  it('the URN of a comment is encoded whole, brackets and comma too', () => {
    expect(handedOn.value(COMMENT).written).toBe(ENCODED);
    expect(handedOn.list([handedOn.value(COMMENT)]).written).toBe(`List(${ENCODED})`);
  });
});
