# TWS5S03 · The business profile and its pictures: tables and `saveProfile`

## Outcome

One row per tenant holds what is always asked about a business (names, legal details, address, phone, e-mail, hours, languages, colours,
logo, social addresses), each field with where it came from; a second table holds pictures (Q45.502). `saveProfile` is the only writer, and
what a person wrote is never overwritten by a reading of the web. Nothing fills them yet (track TWS11 does).

1. **`4541_knowledge_profile.sql`**: `tenant.knowledge_profile (tenant_id uuid primary key, fields jsonb not null default '{}', version int not
   null default 1, updated_at, updated_by)`; checks: `fields` is an object of at most 65,536 octets, `version >= 1`; `tenant_fn.protect`.
2. **`4542_knowledge_images.sql`**: `tenant.knowledge_images (tenant_id, id, source, page_url, object_key, sha256, width, height, role, alt, hidden
   boolean not null default false, version, created_at, updated_at, created_by, updated_by, primary key (tenant_id, id))`; checks: `source in
   ('website', 'file')`, `sha256` 64 lower-case hex, sizes 1 to 20,000, `role ~ '^[a-z][a-z_]{0,31}$'` (TWS11 chooses the words; `logo` is the one
   known here), lengths (`page_url` 300, `object_key` 300, `alt` 300); unique `(tenant_id, sha256)`; `tenant_fn.protect`.
3. **Every list a new tenant table needs** ("Add a tenant table"): `TENANT_TABLES` both `restore` (design section 4), the counts in
   `packages/db/test/tenant-tables.test.ts` (53 `restore` become 55, with a comment line naming TWS5), Drizzle definitions, row factories in
   `packages/db/test/tenant-rows.ts`, one line each in `packages/db/test/client-role.extras.json`. In each of these files put your lines directly
   after those of `knowledge_items` and before those of `knowledge_crawl_pages` (TKNW2 adds behind the latter).
4. **Types**, new `packages/knowledge/src/profile/fields.ts` (pure, only `zod`), exported by name at the end of `packages/knowledge/src/index.ts`:

```ts
export type ProfileFrom = 'website' | 'public' | 'answer' | 'person';
export interface ProfileField<T> { value: T; from: ProfileFrom; url: string | null; at: string }   // `at`: ISO, UTC
export interface ProfileValues { names: string[]; legalName: string; registerNumber: string; vatNumber: string;
  address: { lines: string[]; postalCode: string | null; city: string | null; region: string | null; country: string | null };
  phone: string; email: string; hours: Record<Weekday, { open: string; close: string }[]>; languages: string[]; colors: string[];
  logoId: string; social: string[] }
export type BusinessProfile = { [K in keyof ProfileValues]?: ProfileField<ProfileValues[K]> };
export const PROFILE_FIELDS; export function parseProfileValue(name, value): { ok: true; value } | { ok: false; code }
```
   Limits: 5 names of 200 characters, legal name 200, numbers 60, 3 address lines of 200, `country` two capital letters, phone 40, e-mail
   254, hours `HH:MM` with open before close, at most 3 intervals a day, 20 BCP 47 languages, 8 colours `#rrggbb`, 20 `https:` addresses.
   Text through `cleanLine`. `hours` has the shape of `WeeklyHours` in `@erp/scheduling` (this package may not import it).
5. **`packages/server/src/knowledge/profile.ts`**: `saveProfile(db: TenantDb, actor: Actor, fields: { [name]?: { value | null, from, url?, at? } },
   options?: { expectedVersion?: number | null })` → `{ version, profile }`, and `readProfile(db)` → `{ version: number | null, profile }`.
   - One `commitChange` (action `knowledge.profile.update`, object `{ kind: 'knowledge_profile', id: tenantId }`, event `knowledge.profile.changed
     { version }`); the row is locked before it is merged, a first write is an insert that a second one at the same moment cannot double.
   - **The order of origins, in this one place:** `person` may replace anything; `answer` anything but `person`; `website` and `public` only
     `website`, `public` or nothing. A refused field is left as it is and named in the result (`kept: string[]`), no error.
   - `value: null` from a person clears the field and stays cleared for a crawl: it is stored as `{ value: null, from: 'person', … }` and
     never given out. From any other origin null is ignored.
   - An invalid value is a `ValidationError` (`path` the field, `code` `knowledge_profile_invalid`), an unknown field too, nothing written. A
     stored field that no longer parses is left out when read. Nothing changed: no write, no audit row. A stale `expectedVersion`:
     `KnowledgeConflictError`. Audit detail: names of the changed and kept fields and `from`, never a value.
   - A picture is read here only as far as `readImages(tx)` needs it: `KnowledgeImage { id, source, pageUrl, objectKey, sha256, width, height, role, alt }`.

## Read

- `autobuild/steps/TWS5-common.md`; `docs/HOWTO.md` "Add a tenant table"
- `packages/db/src/tenant-tables.ts` lines 60 to 70; `packages/db/test/tenant-rows.ts` lines 575 to 610; `packages/db/test/tenant-tables.test.ts` lines 70 to 130; `packages/db/src/schema/tenant.ts` lines 1652 to 1740
- `packages/server/src/settings-module/store.ts` (first write, version, nothing to write); `packages/server/src/knowledge/{items,errors}.ts`
- `packages/knowledge/src/{index,text}.ts`, `packages/knowledge/test/imports.test.ts`

## Owns

- the two migrations, the lists of item 3, `packages/knowledge/src/profile/fields.ts`, `packages/server/src/knowledge/profile.ts`, one text in the catalog
- new tests `packages/knowledge/test/profile/fields.test.ts`, `packages/server/test/knowledge/profile.test.ts`, `packages/db/test/knowledge-profile-tables.test.ts`

## Do not change

- Migrations 4540 and 4543, the recorded answers, every frozen file.

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm db:migrate && pnpm db:migrate`, `pnpm check:migrations` and `pnpm check:db-access` pass
- `pnpm test packages/knowledge/test packages/server/test/knowledge/profile.test.ts packages/db/test` passes: every pair of origins (4 by 4, and null), two first writes at once, a stale version, another tenant's row never read or written, no value in the audit row or the event
- the report states `Rule 14:` what was looked for: a language tag check (`Intl.getCanonicalLocales`) and an e-mail check (`zod`) exist, so nothing is written or added for them

## Rule 14 (`autobuild/RULES.md`)

The checks of values (language tags, e-mail, addresses) are generic: use `Intl`, `zod` and what the package has before writing any; no new package.

## Out of scope

- Reading a website into the profile, storing picture files (TWS11); procedures (TWS5S08).
