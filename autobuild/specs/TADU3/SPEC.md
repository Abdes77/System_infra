# Spec of track TADU3: Advertising screens for the customer, second part

Part 41, advertising (the owner, 21 December 2026, `docs/REQUIREMENTS.md` section 16; screens are
built now: section 23 and builder rule 16 of `autobuild/RULES.md`). This track builds the three
customer screens that need the leads (TADI) and the Google Business Profile (TADQ). Step ids:
`TADU3S01` to `TADU3S09`. Requirements: Q41.2601 to Q41.2605. No migration, no new feature key, no
new permission, no procedure. Branch: `claude/final-build-tadu3`. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_E.md`; `autobuild/COORDINATION.md`
wins over both, and `docs/REQUIREMENTS.md` over every document.

**The tracks TADU1 to TADU5 are the one home of every advertising screen.** No other track of part
41 builds one, and no row goes into `autobuild/UI_DEFERRED.md`. These screens stood in TADU1 as late
steps; a merged track cannot be opened again, so they are a track of their own (chain session, 25
December 2026).

**Needs:** TADU1, TADI and TADQ in `main`. The step marked **[free]** needs `main` alone.

## Words

- **Form**: a form at a platform that a person fills in and that becomes a lead. **Origin**: from
  which ad a lead came. **Profile**: the customer's free entry on Google Maps and Search.
- **Admin**: holds `config.edit.workflows` and is in `tenantAdmins`. **Holder**: has the grant only.
- **[main]**: in `main` on 25 December 2026. **[plan X]**: in that track's spec or on its branch
  only. **Planned name**: asked of the owning track, in no code yet. The merged code is the truth: a
  name that differs is used as merged and recorded in `docs/DECISIONS.md` ("TADU3: names that differ
  from the specs").

## Where the track starts

| What | Where | State |
| --- | --- | --- |
| The hook `useAdvertising`, `/advertising` and `/advertising/needs`, the stand-in, the one browser file and the one scan file | `packages/blocks/src/blocks/advertising/`, `packages/runtime/src/data/advertising.ts`, `apps/client/src/screens/`, `e2e/advertising.spec.ts`, `e2e/a11y/advertising.spec.ts` | [plan TADU1] |
| `advertising.leads.*` | TADI Q41.1650 | [plan TADI] |
| `advertising.businessProfile.*` | TADQ Q41.2306 | [plan TADQ] |
| Feature keys | `advertising.leads` with TADI, `advertising.business_profile` with TADQ | [plan] |
| `connections.create`, `.oauth.start`, `.oauth.status`, `.remove` | `packages/server/src/procedures/connections.ts` | [main] |
| A block that reads the record of its page: `usePageScope` | `packages/blocks/src/hooks.ts` | [main] |

## Screens and procedures

"In main" is 25 December 2026.

| Screen | Procedure | Right | Owning track | In main |
| --- | --- | --- | --- | --- |
| Are these forms yours? | `advertising.leads.forms` | grant | TADI | no |
| Are these forms yours? | `advertising.leads.setForm` `{ formId, reading }` | admin | TADI | no |
| Where a lead came from | `advertising.leads.origin` `{ typeId, recordId }` | the right to read the record; no grant | TADI | no |
| Business Profile | `advertising.businessProfile.get` | grant | TADQ | no |
| Business Profile | `.refresh` `{ connectionId }`, `.choose` `{ locationId }` | admin | TADQ | no |
| Business Profile | `.remove` (lock-exempt) | grant | TADQ | no |
| Business Profile: sign in, remove the sign-in | `connections.*` | as today | part of `main` | yes |

**Asked of the server:** nothing. Every procedure has its spec.

## Requirements

**Q41.2601 What holds on every screen.** As in TADU1 (`autobuild/specs/TADU1/SPEC.md`, after its
merge `autobuild/archive/TADU1/`), Q41.2401 to Q41.2405: data only through the hooks of
`@erp/blocks`; loading, empty, error, no-permission; null is "not known yet", never 0; the parts and
tokens of `autobuild/designs/vanyre/`; texts from the catalog, namespace `advertising`; logical
directions; 360 pixels, keyboard, screen reader, `ar-XB`, light and dark. Nothing about another
customer, a staff note or what the AI did.

**Q41.2602 Are these forms yours?** Behind the feature `advertising.leads`, a section of
`/advertising/needs`, shown when a form has no answer yet: "People fill in these forms at Facebook.
Which belong to you?" Each with name and platform, yes or no. Forms we made are not asked. A holder
sees the list and who can answer. The page says what each answer does: yes, its leads come into the
workspace; no, they stay at the platform. A form that vanished meanwhile (`NOT_FOUND`): the list is
read again and the rest of the answers stay.

**Q41.2603 Where a lead came from.** A block `advertisingLeadOrigin`, feature `advertising.leads`:
source, platform, campaign, ad, day, and the answers that have no field. Settings: a title (language
map) and the record type; the record is the one of the page (`usePageScope`). **Who sees it:**
whoever may read the record, without the grant; the server decides, and shows the answers only to a
person who may see every bound field. `NOT_FOUND` and `origin: null` draw nothing but, in the
builder, one line that says why. No list, no count and no other record. No template is changed here:
a company adds the block in the builder, and a line for `templates/crm` goes to its owner by the
chain session.

**Q41.2604 Google Business Profile.** `/advertising/profile`, feature
`advertising.business_profile`, in the section's navigation: what it is for in one sentence (we
read, we change nothing at Google); sign in with Google and the return; one location out of the
candidates, with "there are more than we can list" when `more` says so (`not_listed` reads the list
again); then what was read and when, each fact as text; what happens after 28 days without a read;
read again; remove, which deletes what we keep, with the second step of taking the app away at
Google. Another sign-in clears location and facts: the question says so before. Every `state` of
`get` has a sentence; null is "not connected". A text from the profile is shown as plain text.

**Q41.2605 Without the key.** Without `advertising.leads` or `advertising.business_profile` the
section, block and page are absent. By address the page gives "Page not found", or the module page
when `advertising` is locked. The files export `entry` with the key of the entry, else they open for
nobody. `remove` stays reachable where the server keeps it.

## KPIs of this track

None of its own. KAD50 (TADU1: every code has a text and a case) grows by the codes of these
procedures: `pnpm test packages/blocks/test/advertising`.

## What changes for people using the app

Admins can say which forms are theirs and connect their Business Profile; members see on a lead's
page where it came from, once the company puts the block there.

## Frozen clauses changed

None expected.

## Files

| File | What | Shared with |
| --- | --- | --- |
| `packages/blocks/src/blocks/advertising/{forms,profile}.tsx` and pure helpers | the two views | TADU1 (merged) |
| `packages/blocks/src/blocks/advertisingLeadOrigin/{settings,definition}.ts`, `Component.tsx` | the block | none |
| `packages/blocks/src/{standard,hooks}.ts` | added lines, both sides kept | every block track, TUI02 |
| `packages/runtime/src/data/advertising.ts` | added members | none |
| `apps/client/src/screens/advertising.profile.tsx` | thin page | none |
| `packages/i18n/locales/en.json`, `ar-XB.json`, `packages/server/src/ai/block-catalogue.json` | by their commands | every block track |
| `packages/blocks/test/{advertising,advertisingLeadOrigin}/`, `e2e/fixtures/gallery/advertisingLeadOrigin.json` | tests | none |
| `e2e/advertising.spec.ts`, `e2e/a11y/advertising.spec.ts` | added cases | none |

Every address and file name says `advertising`, never `ads`.

## Out of scope

- Staff's view of leads (TADU5) and their "read the profile again" (TADU4); changing anything at
  Google; making forms; a change to `templates/crm`; any procedure.
- For `docs/HUMAN_TODO.md`: nothing new (Google's access for the profile is TADQ's line).

## Decisions taken by default

1. **The three screens stay one track.** TADI and TADQ both follow TADS and are under way; two
   tracks would double review, acceptance and browser runs for three small screens. If TADI is late,
   S05 and S06 need only TADU1 and TADQ and can be built in an early start.
2. **The question about forms stands among the needs,** not in a page of its own: it is one more
   thing we wait for.
3. **The block draws nothing for a lead without an origin:** an empty box on every record would be
   noise.

**Screens for later:** none.

## Rules for the steps

- **Read:** `CLAUDE.md`, this spec, rule 16 of `autobuild/RULES.md`,
  `autobuild/designs/vanyre/BRIEF.md` with the mock-ups named, and `docs/BLOCKS.md`.
- **Models** (`autobuild/COORDINATION.md` section 13). *Sonnet, medium*: one package, tests named.
  *Opus, high*: across packages, over money, or failed once. *Every review: Opus, high, by an agent
  that did not see the work.* No Fable step: nothing here changes a right or money, and the server
  decides who sees a lead (COORDINATION section 13).
- **Gates.** Its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
  check`; the report has `Verify: exit 0`. One full `pnpm verify` at acceptance. Database first:
  `pg_ctlcluster 16 main start`. Never `playwright install`; stop every server you start.
- A step has at most about 770 lines of code and tests. The report of a step with a screen has the
  lines `Rule 14:`, `Provides:`, `Pictures:` (each state, desktop and phone, light and dark) and
  `Browser seconds:` before and after.
- **Browser time.** `test:e2e` took 2,089.5 s of its limit of 2,400 s on 23 December 2026 and runs
  the scan files too; no limit is raised (`autobuild/CHAIN.md`, "Browser suite at its limit"). So
  this track makes no browser file of its own: it adds cases to `e2e/advertising.spec.ts` and
  `e2e/a11y/advertising.spec.ts`, one flow per screen, and proves states in component tests. Aim: at
  most 15 s for the flows and 10 s for the scans. If the whole does not fit the limit, the step says
  "does not fit" with the seconds, and the chain session decides.
- The stand-in's fixtures are parsed with the contract's schemas. No test calls a platform.
- A screen that lacks a procedure says so in its report and stops; it never adds server logic. A
  step that waits for the server is marked blocked, never passed by a stand-in.
- No weaker test or check. A new browser case raises the floor: `node tools/accept/run.mjs --floor
  --raise`.

## Step outline

`B` is `pnpm test packages/blocks/test/advertising packages/blocks/test/advertisingLeadOrigin
packages/blocks/test/standard.test.ts`; `E "x"` is `pnpm test:e2e e2e/advertising.spec.ts -g "x"`;
`A` is `pnpm test:e2e e2e/a11y/advertising.spec.ts`.

| Step | Title | Kind | Produces (files), cases, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TADU3S01 | [free] Cases and texts | test | `test/advertising/fixtures/{forms,origin,profile}.json` with what each must read: forms open, answered, ours, gone; origin with and without answers, null, refused; every state of the profile, 0, 1, 10 and "more" candidates, hostile names; catalog texts. `B`, `pnpm i18n:test-language` | Opus high | Opus high | Q41.2602 to 2604 |
| TADU3S02 | Check what was merged | docs | Names, states and codes of TADI, TADQ and TADU1; `docs/DECISIONS.md`. `node tools/verify.mjs --only check` | Sonnet medium | Opus high | Where the track starts |
| TADU3S03 | Are these forms yours? | build | `forms.tsx`, runtime members, the section in `needs`. Cases: admin answers, holder reads only, a form gone, twice at once. `B`, `E "forms"`, `A` | Opus high | Opus high (who may act) | Q41.2602 |
| TADU3S04 | Where a lead came from | build | The block's three files, catalogue, gallery page. Cases: may read the record without the grant; may not; one bound field hidden: no answers; no origin; another customer's id. `B`, `pnpm ai:catalogue`, `E "origin"`, `A` | Opus high | Opus high (who sees what) | Q41.2603 |
| TADU3S05 | Profile: sign in and choose | build | `profile.tsx` first half, the page, return from Google by the stand-in. Cases: refused sign-in, no candidate, one, many, `not_listed`, another account. `B`, `pnpm test apps/client/test`, `E "profile"`, `A` | Opus high | Opus high | Q41.2604, 2605 |
| TADU3S06 | Profile: what was read, remove | build | Second half. Cases: each state, a read older than 28 days, read again, remove by a holder, without the key. `B`, `E "profile"`, `A` | Sonnet medium | Opus high | Q41.2604, 2605 |
| TADU3S07 | The whole; reach | test | Real server with TADI's simulated leads; every view in `en` and `ar-XB`, 360 pixels, keyboard alone; the seconds. `E "forms"`, whole `pnpm test:a11y`, `pnpm bundle:report` | Opus high | Opus high | Q41.2601 |
| TADU3S08 | Break it | harden | By an agent that did not see the work: a right taken away meanwhile, another customer's form, lead and location, hostile texts, two tabs; faults fixed at the cause with a test. `B`, whole `e2e/advertising.spec.ts` | Opus high | Opus high | all |
| TADU3S09 | Documents, licences, acceptance | accept | `docs/ARCHITECTURE.md`, `docs/BLOCKS.md`, `docs/BUILD_REPORT.md`; `pnpm check:licences`; full `pnpm verify`; `pnpm accept:run --only verify,check:selftest --strict`; `pnpm test:e2e`, `pnpm test:a11y` with the added seconds | Opus high | Opus high | all |

**Order and needs.** S01; S02 when the needs are in `main`; S03 and S05 after it, side by side with
S04 as far as they own different files; S06 after S05; S07 to S09 in order. At most two agents at a
time.

**Free steps, with `main` alone:** S01. **Number of steps:** 9.

**Deploy:** nothing to run, no variable. The screens appear with the two feature keys.
