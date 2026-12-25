// Paging of the SCIM server (docs/design/part-12.md 2.21; RFC 7644 section 3.4.2.4; step T12ES12a):
// `startIndex` counts from 1, `count` is at most `MAX_PAGE`.
import { invalidValue } from './errors.ts';

export const LIST_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
/** The most resources of one answer, and how many a request without `count` gets. */
export const MAX_PAGE = 100;

export interface Page {
  startIndex: number;
  count: number;
}

/** A whole number of the query, or `fallback` when it is absent. */
function wholeNumber(name: string, text: string | undefined, fallback: number): number {
  if (text === undefined) return fallback;
  const value = Number(text);
  if (!/^-?\d+$/.test(text) || !Number.isSafeInteger(value)) {
    throw invalidValue(`${name} must be a whole number`);
  }
  return value;
}

/**
 * The page a request asks for. As the RFC has it, a `startIndex` below 1 is 1 and a negative `count`
 * is 0 (the total only); a larger `count` than `MAX_PAGE` gets `MAX_PAGE`.
 */
export function pageOf(query: {
  startIndex?: string | undefined;
  count?: string | undefined;
}): Page {
  return {
    startIndex: Math.max(1, wholeNumber('startIndex', query.startIndex, 1)),
    count: Math.min(MAX_PAGE, Math.max(0, wholeNumber('count', query.count, MAX_PAGE))),
  };
}

/** One page of `total` resources. */
export function listResponse(resources: readonly unknown[], total: number, startIndex = 1) {
  return {
    schemas: [LIST_SCHEMA],
    totalResults: total,
    itemsPerPage: resources.length,
    startIndex,
    Resources: resources,
  };
}
