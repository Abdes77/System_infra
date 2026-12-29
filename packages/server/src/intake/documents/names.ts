// The comparison and the length of the names of tables and columns (TIMPU2). The model sees a name
// as `neutral` of knowledge/model.ts wrote it, so `Weight ‹5 kg` must hit the column `Weight <5 kg`.
import { cut, neutral } from '../../knowledge/model.ts';
import { LIMITS } from './types.ts';

/** Trimmed, every run of white space one space. */
export function joinSpaces(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** Two names are the same when these are equal: for a comparison of many names at once. */
export const comparable = (name: string): string =>
  joinSpaces(neutral(name)).normalize('NFC').toLowerCase();

export function sameName(a: string, b: string): boolean {
  return comparable(a) === comparable(b);
}

/** The index of the first name equal to `name`, or -1. */
export function findName(names: readonly string[], name: string): number {
  const wanted = comparable(name);
  return names.findIndex((candidate) => comparable(candidate) === wanted);
}

/** A name as it is kept: spaces joined, at most `LIMITS.nameChars` characters. */
export function cutName(name: string): string {
  return cut(joinSpaces(name), LIMITS.nameChars);
}
