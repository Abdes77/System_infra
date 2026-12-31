// How the place of an issue is written: `unit.classes[0].icon`, `name["sv-FI"]`, `[1].currency`.
// The path of the value itself is `''`. A
// name of any length goes through `cutName` first, so that the path of an issue stays short.
import { PACK_LIMITS } from './lists.ts';

/** A name that stands behind a dot; every other one stands in brackets. */
const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;

/** The name of a member as an issue shows it: a long one is cut and ends in `\u2026`. */
export function cutName(member: string): string {
  return member.length > PACK_LIMITS.pathName
    ? `${member.slice(0, PACK_LIMITS.pathName)}\u2026`
    : member;
}

/** The path of a member of the value at `path`, or of an entry of the list there. */
export function memberPath(path: string, member: string | number): string {
  if (typeof member === 'number') return `${path}[${member}]`;
  if (!PLAIN_NAME.test(member)) return `${path}[${JSON.stringify(member)}]`;
  return path === '' ? member : `${path}.${member}`;
}

/** The path `inner`, which begins at the value at `path`, seen from where `path` begins. */
export function joinPath(path: string, inner: string): string {
  return path === '' || inner === '' || inner.startsWith('[') ? path + inner : `${path}.${inner}`;
}
