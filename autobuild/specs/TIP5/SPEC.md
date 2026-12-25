# Spec of track TIP5: signup links

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections D4, 3.1, 4.4, 5 (case 8) and 12.2 (screens 15 and 16) of it.** 

Step ids are `TIP5S01` and so on. Migrations: platform `4830` to `4839`. Branch `claude/final-build-tip5`.
Needs: TIP4, TOF1 (it changes the same signup pages). **Not TOF3**: offers exist (`trials.*` in main) and a link picks one.

## Where the track starts

- Signup: `packages/api-contract/src/contract/signup.ts`, `apps/client/src/views/signup`, `platform.signups`, `signup_create`, `signup_set_offer` (0642), `signup_mark_trial` (0643).
- `packages/server/src/provision.ts` pins the newest `crm` and gives the founder its role `admin`; the version it writes last is the mark that the workspace is made.
- `packages/server-admin/src/procedures/trials.ts` lists offers.

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a case in K1; every job has its K1 case.
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys start off and are in no plan. Every procedure and block names one, has its row in K2 and, when part 46 is merged, its class of design 4.4 in the assistant's list. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.
- **Screens**: from design section 12 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard and screen reader (WCAG 2.2 AA), with `start` and `end`, texts from the catalog in English and `ar-XB`, one browser test per screen and a scan in both directions. Rights come from the server's `can`; the screen works out none. The shell, the menu's code and the tokens are not changed here (design 12.3). Everyday screens are blocks, settings and staff pages are routes. A picture of each finished screen goes on the owner's page (`docs/REQUIREMENTS.md` section 23).

## Requirements

- **Q48.501 The link.** `4830_signup_links.sql`: table, `signups.link_id`, `signup_link_resolve`, `signup_set_link`; codes made by us, 12 characters.
- **Q48.502 What it carries.** Base, pack or none, modules, plan, offer or none, language, headline, until when, how often. Saving checks that the layers fit together (`planLayers` on an empty company) and that the offer is of the plan. It never carries a key, an override or a role.
- **Q48.503 Provisioning.** `provision.ts` calls `installLayers` with `by: { system: "signup" }` and writes no role of a layer itself: first version with all pins, the founder with the base's `admin` and every module's role for admins (which name only the module's own types, design D5), no role set, the entity, language; newest published versions of that moment. A run cut short ends as today, once. Without a link everything is as before.
- **Q48.504 Counting.** A use is counted when the workspace is made, under a lock; a link that ran out in between: the signup is told before it pays, never after.
- **Q48.505 The public page.** `/start/<code>`: only headline, industry, what the company gets, plan and offer; unknown, stopped, over and used up look the same; limited per address; not indexed by search engines.
- **Q48.506 For staff.** Screen 15; *Stop* works at once; *Try it* counts nothing; per link: visits, signups, workspaces, paying (the funnel events that exist, with the link's id).
- **Q48.507 From link to work.** A browser test from the link to a unit taken in, with the pack's words on the first page.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP9: workspaces of a link with 50 uses and 100 at once; time to a ready app, p95 | exactly 50; at most 60 s | `node tools/kpi/industry.mjs --only KIP9 --gate` |

## What changes for people using the app

Whoever comes through a link finds the app ready. Others notice nothing.

## Frozen clauses changed

None.

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/signup-link.spec.ts` | 45 s |
| `e2e/a11y/signup-link.spec.ts` | 10 s |
| Together | 55 s |

## Owns, and shared files

`packages/server-admin/src/procedures/signup-links.ts`, `apps/admin/src/routes/signup-links/**`, `apps/client/src/views/start/**`; one branch in `provision.ts`.

## Out of scope

Prices and plans (TOF2), pages of a campaign (part 45, 56), tests of links (part 43: a link's id is in the signup, which is all it needs).

## Decisions taken by default

- A link with a pack and no modules takes the pack's.
- The code can be sent on; it is no secret and gives no more than its offer.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP5S01 | Tables and functions | build | `4830`; definer rules | Opus, high | Opus, high | 501 |
| TIP5S02 | Procedures for staff | build | checks of 502, audit | Opus, high | Opus, high | 502 506 |
| TIP5S03 | Provisioning with layers | build | kill at every step, repeated runs | Opus, high | Opus, high | 503 |
| TIP5S04 | Counting | build | 100 at once | Opus, high | Opus, high | 504 |
| TIP5S05 | Public page and its limit | build | `signup.link`, route limiter | Opus, high | Opus, high | 505 |
| TIP5S06 | Screen of links | ui | screen 15 | Sonnet, medium | Opus, high | 506 |
| TIP5S07 | Page of a link and the signup | ui | screen 16, with TOF1's pages | Opus, high | Opus, high | 505 507 |
| TIP5S08 | Independent review: sign-up and what a link can give | review | design section 5, "TIP5" | - | Fable, high | 502 503 505 |
| TIP5S09 | From link to work, measuring | test | `e2e/signup-link.spec.ts`, KIP9 | Sonnet, medium | Opus, high | 504 507 |
| TIP5S10 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, decisions | Sonnet, medium | Opus, high | all |
