// The filters of the SCIM server (docs/design/part-12.md 2.21; RFC 7644 section 3.4.2.2; step
// T12ES12a): one comparison `<attribute> eq "<text>"`, for the attributes a resource names. Nothing
// else of the filter language is offered, so anything else is `400 invalidFilter`.
import { isText } from '../sso/connections.ts';
import { invalidFilter } from './errors.ts';

export interface EqFilter {
  /** The attribute as `attributes` of the caller spells it. */
  attribute: string;
  value: string;
}

// The value is a JSON string; attribute names and operators ignore case.
const COMPARISON = /^\s*([a-z][\w.$-]*)\s+eq\s+("(?:[^"\\]|\\.)*")\s*$/i;

/** The text of a JSON string literal, or null when it is none or cannot be stored. */
function textOf(literal: string): string | null {
  try {
    const value: unknown = JSON.parse(literal);
    return typeof value === 'string' && isText(value) ? value : null;
  } catch {
    return null;
  }
}

/** The comparison `text` is, on one of `attributes`; throws `invalidFilter`. */
export function parseFilter(text: string, attributes: readonly string[]): EqFilter {
  const [, name = '', literal = ''] = COMPARISON.exec(text) ?? [];
  const attribute = attributes.find((a) => a.toLowerCase() === name.toLowerCase());
  const value = textOf(literal);
  if (attribute === undefined || value === null) {
    const offered = attributes.map((a) => `${a} eq "..."`).join(' and ');
    throw invalidFilter(`The only filters supported here are ${offered}`);
  }
  return { attribute, value };
}
