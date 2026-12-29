// The connection the registry form of the copy tools reads the platform database with. In a file of
// its own because the product's JSON types are TypeScript, which plain node cannot load:
// databases.mjs loads it through tsx for the registry form only, and the list form never asks for it.
import postgres from 'postgres';
import { JSON_TYPES } from '../../packages/db/src/json-types.ts';

export const openRegistry = (url: string) =>
  postgres(url, {
    types: JSON_TYPES,
    max: 1,
    connect_timeout: 15,
    prepare: false,
    onnotice: () => {},
    connection: { application_name: 'erp-backup' },
  });
