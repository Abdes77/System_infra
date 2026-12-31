# TWS11S10f · Screen: the profile, where each value came from, and its pictures

**Ruling** of the chain session, 24 December 2026 (board order 79): a screen is built with its feature. Exception to "this track builds no screen" in `TWS11-common.md`.
**Needs** TUI18 in `main`, `main` merged here, S06b and S10c. The page is TUI18's `apps/client/src/views/settings/inbox-setup/knowledge/knowledge-page.tsx` with its `parts/` (`page-frame`, `form-drawer`, `field`, `use-send`, `error-text`, `query-state`, `conflict`): use them, make no second page and no copy. **Check again at the merge**: these names are those of 24 December 2026. Not there: `STATUS: BLOCKED`.

## Outcome

1. **No new procedure**: S06b made `knowledge.images.list|hide|remove`. `url` is null without a store: the pictures without an address, and the screen says why.
2. **The profile** on the knowledge page over `knowledge.profile.get|update`: each field with its value in words and **where it came from**: "from your website" or "from a public page" with the page's address, "your answer", "entered by you", and when. A field without a value says so.
3. **Changing** a field sends only that field, with `expectedVersion`; "Clear" sends null after a confirmation that says that no reading fills it again. The screen says before saving that a value entered here is not replaced by later readings. Untouched fields are never sent, so none becomes "entered by you" by saving another.
4. The profile may still name the logo of a website that was removed (`logoId` of a hidden picture, finding TWS11-S06-4): a logo is shown and marked only when `knowledge.images.list` holds its id.
5. **Pictures**: a grid with their alternative text; the logo marked; "Use as logo" sets `logoId`; "Hide" and "Show again" (hidden ones stand in a part of their own), "Remove" after a confirmation that says that it is final and that no reading brings the picture back. Refused for want of a place (`knowledge_picture_limit`): the screen says that one has to be hidden or removed first. Colours as swatches with their code. Addresses live 60 seconds (`LINK_SECONDS` in `pictures.ts`): a picture that does not load asks `knowledge.images.list` once more; if it fails again, its alternative text stands in its place. No loop.

## For every screen of this step

- Only with the feature `knowledge.profile`: without it no part, no text and no call of it. Only for who holds the grant the procedures ask for (`customize`).
- Loading, empty, error with "Try again", a workspace that may only read; 1280 and 390 px; by keyboard and with a screen reader; the focus goes back to its opener.
- Texts from the catalog (`en.json`, then the test language), a refusal in our words chosen by code and path, an unknown code with the general sentence. Logical directions, design tokens.
- **What was read from the web is drawn as text, never as markup.** An address is opened only when it is `https:`, by `httpsAddress` of `FactList.tsx`, moved into `parts/` (if no step before did) and used from both places, in a new tab without opener and referrer.
- What was typed survives a refusal; a double press sends once; `expectedVersion` always goes with a change, and a `CONFLICT` shows what is stored now.

## Read

- `autobuild/steps/TWS11-common.md`; TUI18's knowledge page, its `parts/` and tests, `e2e/channels.spec.ts`, `e2e/a11y/channels.spec.ts`; `packages/api-contract/src/contract/knowledge.ts`; `packages/server/src/knowledge/profile.ts` and `packages/knowledge/src/profile/fields.ts`; how a picture gets its signed address (`listPictures` in `packages/server/src/knowledge/pictures.ts`, `signDownload` in `packages/server/src/adapters/object-store.ts`); the existing picture with a short-lived address, `packages/blocks/src/blocks/inboxConversation/AttachmentImage.tsx`, as the example of what to do when it runs out; the reports of TWS11S05b and S06b

## Owns

- a new part in the folder of the knowledge page and its place in the page; catalog texts; component tests; one browser case

## Do not change

- anything else of TUI18's page (but the move of `httpsAddress`); `packages/ui`, `packages/runtime`; everything under `packages/server` and `packages/api-contract`; frozen contract tests; any time limit

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- the report has the line `Browser seconds: <n>`: what the browser cases of this step add, scan included; **at most 10**
- component tests: each field in each origin; one field changed: exactly that one in the call; clear; a refused value; `CONFLICT`; no pictures, a logo whose picture is hidden, no store, a picture whose address has run out; hide, show again, no place left, remove
- one browser case in the spec file that covers the page (no new file: the time of `test:e2e` is nearly full) (acme has `knowledge.crawl` and `knowledge.profile` in the browser tests since S10c: `tools/e2e/reset.mjs`), data made through the API and removed again (the profile through the API; the answer of `knowledge.images.list` by `page.route`, as `e2e/a11y/channels.spec.ts` does with `me.get`: pictures cannot be made through the API, they come only from a reading, and the file fake gives no picture bytes), no request to the internet (the file fake of `e2e/egress.ts`), every Playwright statement awaited; three passes in a row, its seconds in the report; the page's accessibility scan with the new part open
- the report has the line `NOT FROM BLOCKS: knowledge page, <this part>: <reason>`. The reason today: it is a part of TUI18's hand-coded page (part 60, section 11, row TUI18: R-B, converted by TBLK12), and no block in main shows a module's own data. Look first whether that still holds: `ls packages/blocks/src/blocks`. No new block and no settings form is made here.

## For the reviewer

Run, do not only read. (1) Opened and saved untouched: nothing is written. (2) Does the server read a missing or empty value as "no limit" or as "yes" anywhere? (3) Does the picture's address open for another tenant, or after its time? Does saving one field change the origin of another? (4) Put `<img src=x onerror=…>`, `javascript:` and a right-to-left override character into every value that comes from the web: drawn as text, no link that runs. Plant faults and see a test fail.

## Out of scope

- Uploading pictures, choosing pictures for a site (TWS4), files (TWS16).
