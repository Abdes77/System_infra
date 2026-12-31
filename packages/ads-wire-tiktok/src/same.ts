// Whether an answer speaks of what was asked for. TikTok answers `code` 0 also when it did something
// else, and gives back much of what it was sent: whatever it states must be what we asked, or the
// answer is no success. A field that it leaves out says nothing.
import { at, idAt, sameAsSent, textAt } from './answer.ts';
import { errorOf } from './errors.ts';
import { holds } from './marker.ts';
import type { WireError } from './wire.ts';

type Fields = Readonly<Record<string, unknown>>;

/** Whether `data` states another id under `key` than `id`. */
export function isOther(data: unknown, key: string, id: string): boolean {
  const stated = at(data, key) ?? null;
  return stated !== null && idAt(data, key) !== id;
}

/** Whether the list under `key`, when it is stated, holds just what was sent, in any order. */
export function sameList(sent: Fields, data: unknown, key: string): boolean {
  const stated = at(data, key);
  if (stated === undefined) return true;
  const [got, wanted] = [stated ?? [], sent[key] ?? []];
  if (!Array.isArray(got) || !Array.isArray(wanted)) return false;
  const texts = new Set(got.map(String));
  return texts.size === new Set(wanted).size && wanted.every((entry) => texts.has(String(entry)));
}

interface Asked {
  sent: Fields;
  /** The fields of `sent` that hold an id. */
  ids: readonly string[];
  /** Those that hold one value. One that was not sent is not compared: it is TikTok's default. */
  values: readonly string[];
  /** The field of the name, which must hold our marker. */
  name: string;
  marker: string;
}

/** The first field in which TikTok made another object than the one asked for. */
export function strangeField(data: unknown, asked: Asked): string | undefined {
  const { sent, ids, values, name, marker } = asked;
  const other = ids.find((key) => isOther(data, key, String(sent[key])));
  if (other !== undefined) return other;
  // The name can come back tidied up; by the marker we find the object again.
  const stated = textAt(data, name);
  if (stated !== undefined && !holds(stated, marker)) return name;
  return values.find((key) => sent[key] !== undefined && !sameAsSent(sent, data, [key]));
}

/** Class and outcome `unknown`: something was made or changed, and it is not what was asked. */
export function differs(what: string, field: string): { ok: false; error: WireError } {
  const message = `TikTok answers for ${what} with another ${field} than asked`;
  return { ok: false, error: errorOf('answer_differs', message, field) };
}
