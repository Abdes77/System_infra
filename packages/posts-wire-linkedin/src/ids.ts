// The ids of LinkedIn. An account is the bare number of an organisation; everything else is known by its
// whole URN. What is read is taken in the forms written here only: anything else is null, never a guess.

const ORGANIZATION = /^urn:li:organization:(\d{1,25})$/;
const POST = /^urn:li:(?:share|ugcPost):\d{1,25}$/;
/** With `urn:li:` before the thread or, as a notice has it, without; a notice has a blank behind the comma. */
const COMMENT =
  /^urn:li:comment:\((?:urn:li:)?((?:activity|share|ugcPost):\d{1,25}), ?(\d{1,25})\)$/;
const IMAGE = /^urn:li:image:[\w-]{1,100}$/;
const VIDEO = /^urn:li:video:[\w-]{1,100}$/;
const PERSON = /^urn:li:person:([\w-]{1,100})$/;

const found = (form: RegExp, x: unknown): RegExpExecArray | null =>
  typeof x === 'string' ? form.exec(x) : null;

/** The URN of the organisation with this number; a TypeError when `id` is not digits alone. */
export function organizationUrn(id: string): string {
  const urn = `urn:li:organization:${id}`;
  if (typeof id !== 'string' || !ORGANIZATION.test(urn)) {
    throw new TypeError('an organisation must be named by its number');
  }
  return urn;
}

export const organizationIdOf = (urn: unknown): string | null =>
  found(ORGANIZATION, urn)?.[1] ?? null;

/** Whether `x` is the id of a post: the URN of a `share` or a `ugcPost`. */
export const isPostUrn = (x: unknown): x is string => found(POST, x) !== null;

export interface CommentId {
  /** The long form without a blank: `urn:li:comment:(urn:li:activity:<digits>,<digits>)`. */
  urn: string;
  /** The URN of what the comment stands under. */
  thread: string;
  /** The bare number, unique under its thread only. */
  id: string;
}

/** A comment's URN taken apart, in whichever of its forms it came. */
export function commentOf(x: unknown): CommentId | null {
  const parts = found(COMMENT, x);
  if (parts === null) return null;
  const thread = `urn:li:${parts[1]}`;
  const id = parts[2] as string;
  return { urn: `urn:li:comment:(${thread},${id})`, thread, id };
}

/** `x` when it is the URN of a picture. */
export const imageUrn = (x: unknown): string | null => found(IMAGE, x)?.[0] ?? null;

/** `x` when it is the URN of a video. */
export const videoUrn = (x: unknown): string | null => found(VIDEO, x)?.[0] ?? null;

/** The bare id in the URN of a person, as the address of the names asks for it. */
export const personIdOf = (urn: unknown): string | null => found(PERSON, urn)?.[1] ?? null;
