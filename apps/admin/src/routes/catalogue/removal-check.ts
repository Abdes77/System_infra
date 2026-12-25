// What the form of a removed business holds, and what is wrong with it before anything is sent: the
// rules of `finder.removals.add` (packages/api-contract-admin/src/finder.ts), and two that the
// contract cannot know, because it never sees what was typed: a position that is only half there and
// a number that is none. Nothing that was typed is left out silently. No React and no API here.
import { lengthOf, REASON } from './words';

export interface RemovalValues {
  placeId: string;
  country: string;
  latitude: string;
  longitude: string;
  source: string;
  recordId: string;
  reason: string;
}
export type RemovalField = keyof RemovalValues;
/** A code by field; `position` is about the three fields together, as the server names it. */
export type RemovalErrors = Partial<Record<RemovalField | 'position', string>>;

export const NOTHING_TYPED: RemovalValues = {
  placeId: '',
  country: '',
  latitude: '',
  longitude: '',
  source: '',
  recordId: '',
  reason: '',
};

/** What `finder.removals.add` takes: a member that was not typed is absent. */
export interface RemovalInput {
  placeId?: string;
  source?: string;
  recordId?: string;
  position?: { country: string; latitude: number; longitude: number };
  reason: string;
}

const PLACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const MOST = { source: 100, recordId: 500 } as const;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const HIDDEN_OR_SPACE = /[\s\p{Cc}\p{Cf}\p{Cs}]/u;

/** A code when the text is no number of degrees within `limit`. */
function degrees(text: string, limit: number): string | null {
  if (!/^-?\d+(\.\d+)?$/.test(text)) return 'not_degrees';
  return Math.abs(Number(text)) <= limit ? null : 'out_of_range';
}

export function checkRemoval(
  typed: RemovalValues,
): { input: RemovalInput } | { errors: RemovalErrors } {
  const values = Object.fromEntries(
    Object.entries(typed).map(([field, text]) => [field, text.trim()]),
  ) as unknown as RemovalValues;
  const { placeId, country, latitude, longitude, source, recordId, reason } = values;
  const errors: RemovalErrors = {};
  const refuse = (field: RemovalField, code: string | null) => {
    if (code !== null) errors[field] ??= code;
  };

  if (placeId === '' && source === '' && recordId === '') refuse('placeId', 'required');
  else if (placeId !== '' && !PLACE_ID.test(placeId)) refuse('placeId', 'invalid_id');

  const isPlaced = country !== '' || latitude !== '' || longitude !== '';
  if (isPlaced) {
    for (const field of ['country', 'latitude', 'longitude'] as const) {
      if (values[field] === '') refuse(field, 'half_position');
    }
    if (!/^[A-Z]{2}$/.test(country)) refuse('country', 'not_a_country');
    refuse('latitude', degrees(latitude, 90));
    refuse('longitude', degrees(longitude, 180));
  }

  if (source === '' && recordId !== '') refuse('source', 'required');
  if (source !== '' && recordId === '') refuse('recordId', 'required');
  if (lengthOf(source) > MOST.source) refuse('source', 'too_long');
  if (lengthOf(recordId) > MOST.recordId) refuse('recordId', 'too_long');
  if (HIDDEN.test(source)) refuse('source', 'invalid_id');
  if (HIDDEN_OR_SPACE.test(recordId)) refuse('recordId', 'invalid_id');

  if (reason === '') refuse('reason', 'required');
  else if (lengthOf(reason) < REASON.min) refuse('reason', 'too_short');
  else if (lengthOf(reason) > REASON.max) refuse('reason', 'too_long');

  if (Object.keys(errors).length > 0) return { errors };
  return {
    input: {
      ...(placeId === '' ? {} : { placeId }),
      ...(source === '' ? {} : { source, recordId }),
      ...(isPlaced
        ? { position: { country, latitude: Number(latitude), longitude: Number(longitude) } }
        : {}),
      reason,
    },
  };
}

/** What is said after it, as keys of `catalogue.add.done`: it follows the server's `inUse` alone. */
export function doneKeys(
  { placeId, position }: Pick<RemovalInput, 'placeId' | 'position'>,
  inUse: boolean | null,
): string[] {
  if (inUse === true) return ['hidden'];
  if (inUse === false) return ['notHidden'];
  if (placeId === undefined) return ['noPlaceId', 'nextImport'];
  return [position === undefined ? 'noPosition' : 'notRead'];
}
