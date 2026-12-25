# Spec of track TSHO4: offers accepted or declined by the signed-in customer

Part 56 (`docs/design/part-56.md`; read D14, 4.4 (TSHO4), 5 (case 13), 9, 12 and 13 (L1)) and part 52 (5.3, 5.4 "A56-52-6", 6.3, 6.4, 7). A customer signed in to the portal sees the offers made to it, reads one, takes its file, accepts it, declines it, or asks for a change. The link without sign-in, its page and the evidence belong to part 52. Needs: TSAL17 (the link, following up, questions of customers; brings TSAL2 with `offerForCustomer`, `answerOffer` and the table `offer_answers`), TUI23 (the portal's pages; only step S03 waits for it). No migration, no table, no link action. Feature key `sales.online_answer`, off. Branch `claude/final-build-tsho4`.

Rules that bind every step: `CLAUDE.md`; sections 10 (the bar), 13 (models) and 14 (context) of `autobuild/COORDINATION.md`. A step runs its own checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; its report has the line `Verify: exit 0`. The acceptance step runs one full `pnpm verify`. Built-in texts come from the catalog in every language file, with neutral words only (unit, seller, buyer, maker). Screens are part of the track. Nothing may stop a hosted app from starting when a variable is missing. **An account that does not pay** (`restricted`, `shut`): a job writes, sends and ends nothing and takes it up when the account is open again (`account: 'waits'`, TBUY6, Q49.99; whichever of it, TSAL0 and this track comes first makes it); only a job that writes down what has already happened outside, or stands among the exceptions, is `'records'`: the table in design section 5 classes each job.

## Where the track starts

- `packages/server/src/portal/access.ts` (`withPortalAccess`) builds the policy from the portal user's roles and ties `user.portalRecord` to `portal_users.record_id`. The check before the commit reads user, session, roles and linked record again `for share`.
- `packages/server/src/portal/data.ts` gives records by role (`portal.records.*`) and `portal.files.{info,download}`. There is nothing for offers. Procedures are joined in `portal/procedures.ts`; the contract is `packages/api-contract/src/portal/contract.ts` with `meta.ts`.
- `packages/config/src/portal.ts`: `PORTAL_BLOCK_FEATURES` is `['core']`. A block or page of another feature is no portal page until its key stands there.
- The portal bundle may not hold `auth/`, `billing/` or `procedures/` (`packages/server/test/portal/app.test.ts`).
- `packages/server/src/files/held.ts`: `heldFileDownload` signs an address for 60 seconds (`DOWNLOAD_LINK_SECONDS`).
- Part 52 (not built): an offer record is **one version**. It has no customer of its own; the customer is `customer` (a company) or `contact` (a person) of its `sale`. A sale has at most one open offer. `answerOffer` locks the sale, then the offer, compares version and `termsHash`, writes `offer_answers` in the same change, and takes the units on a yes.
- The layer `templates/modules/sales/` gives no role for the portal: this track makes it (part 52, section 7).

## Reuse

`offerForCustomer`, `answerOffer` and the evidence of part 52; its message for a question (6.4); the portal's session, policy and gate; `heldFileDownload`; `claimCommand` (`packages/db/src/command-log.ts`); the list and detail parts of TUI23. No new package.

## Requirements

- **Q56.401 Feature.** `sales.online_answer` in `packages/config/src/features.ts` and `PORTAL_BLOCK_FEATURES`. Every procedure here names it, with access `session`. It works only while `sales.offers` is on too. Off: `portal.offers.*` is refused by the feature gate, and page and menu item are gone. Answers already given stay.
- **Q56.402 Roles.** Two roles `for: 'portal'` in `templates/modules/sales/objects/`: `offer_company` (may read a `sale` when its `customer` equals `user.portalRecord`) and `offer_person` (the same with `contact`). They are two because a portal rule may not hold an `or` (`portal_rule_open`, part 48). In both, every field of `sale` is hidden but `number`, `customer` and `contact`. **Neither has a rule for `offer` or `offer_line`**, since a rule through the sale would also open drafts through `portal.records.list`. No create, update, delete or named action.
- **Q56.403 Which offers.** An offer is the portal user's when its own store reads the sale. Every procedure does this first; else `not_found`, the same as for an unknown id. A `draft` never appears and is never named. The id of a `replaced` version leads to the current one.
- **Q56.404 The list.** `portal.offers.list({ cursor? })` → at most 50 a page, newest first: `offerId`, `number`, `version`, `state` (`open`, `accepted`, `declined`, `over`), `validUntil`, `total` with currency. One row per sale: its latest version that was sent. `over` stands for withdrawn, expired and lost, and does not say which. The heads come from one function `offerHeads(ctx, { saleIds })` in `packages/server/src/sales/`, with one query per page.
- **Q56.405 One offer.** `portal.offers.get({ offerId })` → the answer of `offerForCustomer` through a strict schema of our own: number, version, `termsHash`, state, valid until, lines (text, quantity, unit, price, total), net, tax, total, what is given in part payment, the seller's name and contact, `hasFile`, `answer` (decision, name, time), `can` (`accept`, `decline`, `ask`) and `replacedFrom` when a newer version is shown than the one asked for. Never a cost, a margin, a discount limit, an approval, a check of the customer, a note, or that another buyer exists. A new field in part 52 does not appear by itself.
- **Q56.406 The file.** `portal.offers.file({ offerId, version })` → a signed address, made on the press. Only the file of the current version that was sent; the input takes no file id. `file_not_ready` while the job of part 52 still makes it; `offer_replaced` for an older version.
- **Q56.407 Answering.** `portal.offers.answer({ offerId, version, termsHash, decision, name, agreed?, reason?, comment?, commandId })`, strict; `decision` is `accepted` or `declined`; `name` 1 to 120 characters; `comment` at most 2,000. `accepted` needs `agreed: true` (`not_agreed`). `declined` needs a `reason` (`reason_missing`).
- **Q56.408 Order of events**, in one change: the command is claimed; the sale is read with the user's own store; `answerOffer(c, { …, how: 'portal', portalUserId, language })`; with the sale locked, its customer or contact is compared once more with the linked record, since it may change until a sale is won (`not_found`, nothing stored); audit row and events as part 52 writes them; the portal's check before the commit. `portalUserId` and `language` come from the session, never from the input.
- **Q56.409 Refusals**, each with a sentence and whom to call: `offer_replaced` (nothing is stored; the page loads the current version, says that it is a newer one, and the tick is empty again), `offer_over`, `offer_answered` (the page shows the answer that stands), `unit_taken` ("please speak to us, this is no longer free"; the offer stays open), `terms_changed` (part payment; as `offer_replaced`). An unknown code of part 52 shows the general sentence, never the code.
- **Q56.410 Reasons** for a no: `price`, `bought_elsewhere`, `not_needed`, `other`, mapped to the same keys of part 52's reasons for a loss. Reasons a company added are its own words about customers and are not shown. `other` needs a comment.
- **Q56.411 Asking for a change.** `portal.offers.ask({ offerId, version, text, commandId })`, 3 to 2,000 characters. It becomes the same message on the sale as a question on the link's page. The offer stays open and no row of `offer_answers` is written. An older version is refused as `offer_replaced`. At most 5 for one version and 20 a day for one portal user (`too_many_questions`). The text is data from outside and is shown as plain text.
- **Q56.412 Repeats and races.** The same `commandId` gives the same answer and does nothing twice; with another content it is refused as `key_reused`. Two people of one company, or the portal and the link, answer at once: one answer is stored, the other gets `offer_answered`.
- **Q56.413 After the answer.** Following up, reminders and the open link end by part 52's own follower. The seller is told once for each answer and each question. S02 checks that part 52 tells for `how: 'portal'`; where it does not, the step adds the call of `notify` for the sale's seller there. With `sales.wonWhen` = `signed` the page says that the seller sends a document to sign.
- **Q56.414 Words.** Beside the tick stand the number, the version and the total. The page says that the answer is given with the customer's account and that it is no signature. Whether the words are enough for a private buyer at a distance: a lawyer confirms it (12.TSHO-1).
- **Q56.415 Stops.** While `sales` is stopped for all (TBUY6) or the workspace is `restricted`, the list, the offer and its file stay open; answering and asking are refused with one sentence, and `can` is false.
- **Q56.416 Limits of calls.** Reads: the portal's own limit. `answer` and `ask` together: 20 an hour for one portal user.
- **Q56.417 The screen L1**: see "Screens".

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KSHO13: 2,000 answers through the portal and part 52's link, with new versions in between, repeats, two people at once, a stop after each write | 0 old versions accepted; 0 answers without evidence; 0 rows of evidence without an answer | `node tools/kpi/showroom.mjs --only KSHO13 --gate` |
| `portal.offers.list` with 2,000 sales of one customer; `portal.offers.get` with 200 lines | p95 at most 300 ms each | `pnpm test packages/server/test/portal/offers.test.ts` |
| K1 isolation | 0 leaks; the five procedures covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, with both portal roles | `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing: the key is off.

## Independent review

S05, on **Fable at high effort** (`COORDINATION.md` section 13: outsiders who write, and permissions). It looks at: the two roles and what they open through `portal.records.*`; the fields that go out; the customer compared under the lock; one portal user reading another customer's offer; version and hash.

## Frozen clauses changed

- `packages/config/test/portal-audience.test.ts` and `packages/blocks/test/audiences.test.ts` compare `PORTAL_BLOCK_FEATURES`: one key more.
- The portal contract gets five procedures.

Clause and reason go to `docs/DECISIONS.md`; both are reviewed in S05.

## Owns, and shared files

Owns: `packages/server/src/portal/offers.ts`, `packages/api-contract/src/portal/offers.ts`, `packages/server/src/sales/offer-heads.ts`, the two role files in `templates/modules/sales/objects/`, the block `portal.offers` and its page object there, `tools/kpi/showroom/ksho13.ts`.

Shared, one line or one group each: `packages/config/src/{features,portal}.ts`, `packages/api-contract/src/portal/{contract,meta}.ts`, `packages/server/src/portal/procedures.ts`, `packages/blocks/src/standard.ts`, `packages/i18n/locales/*.json`, `tools/kpi/showroom.mjs` (the first track of part 56 that needs it makes it), the K1 and K2 lists.

## Browser time

At most 20 seconds for the one file. Every state but the one flow is a component test.

## Out of scope

The link, its page and following up (TSAL17); making, versioning and pricing offers and the evidence (TSAL2); a panel with answers on the offer (part 52's offer record holds who answered, when and how, and TSAL17's screen 9 shows what happened); signatures (TSAL4); paying (TFIN10, TSHO5); an offer changed by the customer; accepting single lines.

## Decisions taken by default

- Whoever is signed in for a company answers for that company. The name typed is kept beside the account.
- A person who is the contact of a company's sale may read and answer its offer, when the company gave the role `offer_person`.
- After an answer the customer cannot take it back online.
- Asking for a change is a message, not an answer.

## Screens

Look: `autobuild/designs/vanyre/`. The rules of design section 13 bind: every state, 360 points and desk, both text directions, WCAG 2.2 AA, catalog texts, the server's `can`, a case in `pnpm test:a11y`, nothing into `autobuild/UI_DEFERRED.md`.

| Screen | Procedures | Step | Test file |
| --- | --- | --- | --- |
| **L1 Offers in the portal** (`LeadsMobile`, `BlockDetail`): the list with state, total and valid until; one offer with its lines, total, valid until, file; *Accept* with name and tick, *Decline* with a reason, *I want something changed*. States: loading; no offers yet; error with *Try again*; open; a newer version, said above the lines; answered, by whom and when; too late; no longer free; a document to sign follows; the file is being made; reading only | `portal.offers.list`, `.get`, `.file`, `.answer`, `.ask` | S03 | `e2e/portal-offers.spec.ts` |

## Step outline

Models by section 13 of `COORDINATION.md`; every review by an agent that did not see the work. Order: S01, S02, S03 (when TUI23 is in), S04, S05, S06. None runs beside another; S04 can begin its server cases while S03 waits.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSHO4S01 | Key, roles, reading | build | Feature key, two roles, `offerHeads`, `.list`, `.get`, `.file`; the shapes compared with TSAL2 as built. `pnpm test packages/server/test/portal/offers.test.ts packages/config/test/portal-audience.test.ts packages/server/test/portal/app.test.ts`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q56.401 to Q56.406 |
| TSHO4S02 | Answering and asking | build | `.answer`, `.ask`, limits, stops, the seller's notice. `pnpm test packages/server/test/portal/offers-answer.test.ts` | opus, high | opus, high | Q56.407 to Q56.413, Q56.415, Q56.416 |
| TSHO4S03 | Screen L1: offers in the portal | build | Block, page object, menu item, texts, all states. Component tests, `e2e/portal-offers.spec.ts`, `pnpm test:a11y` | sonnet, medium | opus, high | Q56.417, Q56.409, Q56.410, Q56.414 |
| TSHO4S04 | Attack and failure cases | test | Case 13 of design section 5: another offer's version, an older version, another tenant's offer, a portal user of another customer. Also: a draft asked for by id, through `portal.records.*` and through its file; a role or linked record changed in mid-answer; the sale's customer changed in mid-answer; KSHO13 with its planted fault. `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high | Q56.401 to Q56.416 |
| TSHO4S05 | Independent review | review | Findings repaired with a case each. `node tools/checks/findings.mjs --closed TSHO4S05` | opus, high | **fable, high** | all |
| TSHO4S06 | Acceptance and documents | accept | One full `pnpm verify`; `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,kpi:k1,kpi:k2 --strict`; `pnpm accept:run --only showroom --strict`; `docs/HOWTO.md` ("Let customers answer offers in the portal"), `docs/RUNBOOK.md` (stop answers), `docs/THREAT_MODEL.md` (a customer's answer), `docs/ARCHITECTURE.md` | sonnet, medium | sonnet, medium | all |
