# TWS11S10f · Screen: the profile, where each value came from, and its pictures

**Ruling** of the chain session, 24 December 2026 (board order 79): a screen is built with its feature. Exception to "this track builds no screen" in `TWS11-common.md`.
**Needs** TUI18 in `main`, `main` merged here, and S10c. The page is TUI18's `apps/client/src/views/settings/inbox-setup/knowledge/knowledge-page.tsx` with its `parts/` (`page-frame`, `form-drawer`, `field`, `use-send`, `error-text`, `query-state`, `conflict`): use them, make no second page and no copy. **Check again at the merge**: these names are those of 24 December 2026. Not there: `STATUS: BLOCKED`.

## Outcome

1. **A procedure for the pictures** (none gives them today): `knowledge.images.list`, effect `read`, feature `knowledge.profile`, scope `tenant`, grant `customize`: the workspace's pictures that are not hidden, at most 60: id, role, alternative text, width, height, the page it was found on, and a short-lived address signed by the object store as other files of a tenant get theirs. Never the object's key. In the contract, handler, isolation inputs and the billing-stage matrix; another tenant's picture is in no answer. No store configured: the pictures without an address, and the screen says why.
2. **The profile** on the knowledge page over `knowledge.profile.get|update`: each field with its value in words and **where it came from**: "from your website" or "from a public page" with the page's address, "your answer", "entered by you", and when. A field without a value says so.
3. **Changing** a field sends only that field, with `expectedVersion`; "Clear" sends null after a confirmation that says that no reading fills it again. The screen says before saving that a value entered here is not replaced by later readings. Untouched fields are never sent, so none becomes "entered by you" by saving another.
4. The profile may still name the logo of a website that was removed (`logoId` of a hidden picture, finding TWS11-S06-4): a logo is shown and marked only when `knowledge.images.list` holds its id.
5. **Pictures**: a grid with their alternative text; the logo marked; "Use as logo" sets `logoId`. Colours as swatches with their code.

## For every screen of this step

- Only with the feature `knowledge.profile`: without it no part, no text and no call of it. Only for who holds the grant the procedures ask for (`customize`).
- Loading, empty, error with "Try again", a workspace that may only read; 1280 and 390 px; by keyboard and with a screen reader; the focus goes back to its opener.
- Texts from the catalog (`en.json`, then the test language), a refusal in our words chosen by code and path, an unknown code with the general sentence. Logical directions, design tokens.
- **What was read from the web is drawn as text, never as markup.** An address is opened only through the existing safe link (`isSafeHref` of `packages/blocks/src/blocks/text/markdown.ts`, or the shared part that stands on it at the merge), in a new tab without opener and referrer.
- What was typed survives a refusal; a double press sends once; `expectedVersion` always goes with a change, and a `CONFLICT` shows what is stored now.

## Read

- `autobuild/steps/TWS11-common.md`; TUI18's knowledge page, its `parts/` and tests, `e2e/channels.spec.ts`, `e2e/a11y/channels.spec.ts`; `packages/api-contract/src/contract/knowledge.ts`; `profile.ts` and `packages/knowledge/src/profile/fields.ts`; how a tenant's files get their signed address (`packages/server/src/adapters/objects*`, the files procedures); the reports of TWS11S05b and S06

## Owns

- the procedure (contract, handler, inputs, matrix) and its tests; a new part in the folder of the knowledge page and its place in the page; catalog texts; component tests; one browser case

## Do not change

- anything else of TUI18's page; `packages/ui`, `packages/runtime`; `profile.ts`, `packages/server/src/images`, `brand-pictures.ts` (S06); frozen contract tests; any time limit

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- the report has the line `Browser seconds: <n>`: what the browser cases of this step add, scan included; **at most 10**
- `pnpm test packages/server/test/procedures packages/server/test/isolation packages/api-contract/test` and `pnpm check:contract` pass
- component tests: each field in each origin; one field changed: exactly that one in the call; clear; a refused value; `CONFLICT`; no pictures, a logo whose picture is hidden, no store, a picture whose address has run out
- one browser case in the spec file that covers the page (no new file: the time of `test:e2e` is nearly full), data made through the API and removed again, no request to the internet, every Playwright statement awaited; three passes in a row, its seconds in the report; the page's accessibility scan with the new part open

## For the reviewer

Run, do not only read. (1) Opened and saved untouched: nothing is written. (2) Does the server read a missing or empty value as "no limit" or as "yes" anywhere? (3) Does the picture's address open for another tenant, or after its time? Does saving one field change the origin of another? (4) Put `<img src=x onerror=…>`, `javascript:` and a right-to-left override character into every value that comes from the web: drawn as text, no link that runs. Plant faults and see a test fail.

## Out of scope

- Uploading pictures, choosing pictures for a site (TWS4), files (TWS16).
