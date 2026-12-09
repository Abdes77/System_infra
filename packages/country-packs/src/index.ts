// @erp/country-packs: the country-pack format, validator, registry, lookups and tax-report
// arithmetic (design part 14). Plain `node` loads this file by type stripping, so use only
// erasable TypeScript: no `enum`, no `namespace`, no constructor parameter properties;
// `import type` / `export type` for types; relative imports name the file with its extension.
// A file under `src` imports only: a relative path inside `src`; a `.json` file under `../data/`
// or `../packs/` written with `with { type: 'json' }` (`../fixtures/` from `src/testing.ts` only);
// and exactly `@erp/money` or `@erp/tax`. Packs are data: JSON files under `packs/<id>/`.
// Add each new name here by name, never as a star export.

export type { UsRegion } from './vocabulary.ts';
export { US_REGIONS } from './vocabulary.ts';
