// A platform connection for the seed scripts. A string given for a json parameter is the JSON
// text already, so it is sent as it is; the driver's default would encode it a second time and
// store a JSON string instead of the document.
import postgres from 'postgres';
import { assertDirectUrl } from '../../packages/db/src/migrate.ts';

const asJsonText = (x) => (typeof x === 'string' ? x : JSON.stringify(x));

export function connectSeed(url) {
  assertDirectUrl(url);
  return postgres(url, {
    max: 1,
    max_lifetime: null,
    onnotice: () => {},
    types: {
      json: { to: 114, from: [114, 3802], serialize: asJsonText, parse: JSON.parse },
      jsonb: { to: 3802, from: [], serialize: asJsonText, parse: JSON.parse },
    },
  });
}
