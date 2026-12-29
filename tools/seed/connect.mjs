// A platform connection for the seed scripts, with the JSON encoding of every connection of the
// product: a string given for a json parameter is the JSON text already.
import postgres from 'postgres';
import { JSON_TYPES } from '../../packages/db/src/json-types.ts';
import { assertDirectUrl } from '../../packages/db/src/migrate.ts';

export function connectSeed(url) {
  assertDirectUrl(url);
  return postgres(url, { max: 1, max_lifetime: null, onnotice: () => {}, types: JSON_TYPES });
}
