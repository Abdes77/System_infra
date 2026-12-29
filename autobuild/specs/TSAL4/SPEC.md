# Spec of track TSAL4: agreements signed, amended and cancelled

Part 52 (`docs/design/part-52.md`, sections 3 (D6, D18, D20, D21), 4.3 to 4.6, 5.3, 6.8 "Agreements with signing", 6.11, 6.12, 7, 9, 13 (attacks 7, 9, 10, 14), 16 (screen 18), 18). An agreement goes to its parties for signing and is in force when all have signed. A change is a new version that is signed again while the old one stays in force. A cancellation is signed by both or declared by one, and nothing that was signed is lost. The papers of a sale, a unit and a customer stand in one list (build report 10.07, 10.08).

Step ids are `TSAL4S01` and so on; requirement ids `Q52.401` and on. Migrations 5250 to 5254. Feature key `agreements.signing`. Branch `claude/final-build-tsal4`.
Needs: TSAL3 and TSAL11 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- TSAL3 (its spec): `rt_agreement` with `state`, `number`, `revision`, `previous`, `file`, `sha256`, `cancel_way`, `cancel_reason`; `agreement_texts`; `agreement_subjects` with `terms_hash`; kinds with `parties`, `runs`, `minMethod`, `termsNow`; `textRights`; `agreements.create`, `.change`, `.ready`, `.get`, `createAgreementInChange`; the job `agreements.pdf`; the triggers that freeze the text; `packages/server/src/agreements/{system,ports,erase}.ts`. Its states stop at `ready`.
- TSAL11 (its spec): `requestSignature` (with `keepFrom`), `cancelSignature`, `endSigned`, `registerSignatureSource`, `signedDocumentsOf`, `signatures.file`, the block `signatures`; the events `signature.completed`, `.declined`, `.expired`, `.cancelled`. A signature is never written by this track.
- TSAL8 (its spec, no need): the table `sale_follow`, `agreedTermsOf`, `defineSaleEnding`, `decideSale(c, { saleId, by: 'signed', units })`, the setting `won_when`. TRNT1 and TBUY3 (designed) call this track inside their own change.
- TSAL0 (its spec, in `main` through TSAL3): `defineNightly`, `wantFollow`, `defineFollower` (`packages/server/src/follow/`), `privacy/erasers.ts`, `redactLater`, `jobs/after-restore.ts`. This track adds its lines.
- `docs/contracts/permissions.md`: a named action that no role names is refused.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Filters and conditions are JSON with closed fields.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); the named action; lock; look again; write through the area's `system.ts` (the only file of the area that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store. A command that can be sent twice carries `commandId`.
- **Locks, always in this order:** link row, sales by id, offers and lines, agreements by id, signature request, customer, identifiers, units, `unit_bookings`, `sale_units`, the rest. What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale: it wants a follower. Nothing of part 15 is called while a unit is locked.
- What follows from a sale in another module goes through `sale_follow` (design 4.4): the row in the change, the work in the follower, which reads the world as it is. No job carries the work itself in its payload. A job may be killed at any point and may run twice; what leaves our house has a key of ours and is asked for before a second try.
- **An account that does not pay** (TSAL0, Q52.022): in a workspace that is `restricted` or `shut` our jobs write, send and end nothing and take it up when it is open again; only what has already happened outside is written down. Each job of this track names `account: 'waits'` or `'records'` as the table "Which job waits" in design 6.11 says; what has a time limit registers `onReopen`.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its line in the eraser of design 4.5 in the same step, with a marked value in KSAL13.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class (design 6.12) in `packages/server/src/assistant/rules/` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through the area's `ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Cost, margin and margin share carry the tag `unit_cost`. No total, sort, filter, error, event, log, PDF or link gives them to who may not see them.
- Neutral words in code, data and keys (check `neutral-words`); an industry's word only in its pack. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or amounts.
- Lists are paged by id, never by a time alone (board orders 448, 460).
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

- **Q52.401 Columns.** `5250_agreement_signing.sql` adds to `tenant.rt_agreement`, all null: `request_id uuid`, `cancels uuid` (only kind `cancellation`: the agreement it ends), `cancelled_on date`, `cancel_file text` (the id of a file), `ends_on date`, `emptied_at timestamptz`; and to `tenant.agreement_texts` `sign_wanted jsonb` (≤ 16 kB; signers, order, end, methods, who asked). Unique `(tenant_id, number) where state = 'signed'`: one version in force; index `(tenant_id, cancels) where cancels is not null`. The entry in `packages/records/src/model/typed-tables/agreements.ts` gets the six as system columns.
- **Q52.402 Moves.** `packages/server/src/agreements/moves.ts` is the only file that writes `state` after `ready`; `5251_agreement_moves.sql` replaces the function of 5237: `sign_wanted` may change while the state is `ready` or `signing`, every other column of `agreement_texts` stays frozen. A trigger refuses every move but these:

| From | To | By |
| --- | --- | --- |
| `ready` | `signing` | signing begins |
| `signing` | `signed` | all have signed |
| `signing` | `declined` | one says no |
| `signing` | `ready` | the end came, or a person stopped the signing |
| `signed` | `replaced` | the new version is signed |
| `signed` | `cancelled` | by both, or one-sided |
| `ready`, `signing`, `declined` | `cancelled` | taken back before it bound |

  and TSAL3's own: `draft` to `ready` or `cancelled`, `ready` or `declined` to `replaced`. `signed_at` is written once. `erp_migrator` and the eraser (`erp.sales_erase`) pass.
- **Q52.403 Signing.** `agreements.sign { id, expectedVersion, signers: { party, name, email?, userId?, method }[], inOrder, expiresAt?, confirmOther?, commandId }`, action `sign`, and the text visible to the caller (else `text_hidden`). Refused: `not_ready`; `party_missing` (each party of the kind signs at least once); `other_person` (a `customer` whose address is neither the customer's nor the contact's, unless `confirmOther: true`); `terms_changed` (Q52.430); the refusals of `requestSignature`. It notes `sign_wanted`. When the file is there, signing begins in the same change; else as soon as `agreements.pdf` has made it (job `agreements.begin`). The page says "being prepared".
- **Q52.404 Beginning.** `requestSignature` with the agreement as source, its file and hash, `minMethod` of the kind, `keepFrom: 'end'` for a kind that `runs`. Q52.430 is asked again here. A refusal that comes only then is written into `file_error` and told to who asked. The agreement is a source of TSAL11: `read` is TSAL3's rule, `file` is `textRights`, `manage` the action `sign`.
- **Q52.405 For other modules**, in their change, without a right asked, in `packages/server/src/agreements/in-change.ts`:
  - `signAgreementInChange(c, { agreementId, expiresAt?, methods? })`: signers from the kind: the customer's contact with name and address (`link`, without an address `screen`), the company through the person who acts (`screen`); no person: `signer_missing`. Refuses `terms_changed` as `.sign` does. Works for an agreement whose file is not made yet.
  - `amendAgreementInChange(c, { agreementId, values, subjects })` → `{ agreementId }`: as Q52.408 with the values given, at once `ready`.
  - `cancelAgreementInChange(c, { agreementId, way, reason, on?, fileId? })` → `{ cancelled: true }` or `{ cancelled: false, reason: 'already_signed' }`, which throws nothing and wakes `agreements.on_signature`: one that never bound ends at once, whatever `way` says; a signed one as Q52.410 or Q52.411. A second time nothing happens.
  - `endAgreement(c, { agreementId, on })`: for a kind that `runs`; writes `ends_on` and calls `endSigned`.
- **Q52.430 Only terms that are agreed.** `termsStand(tx, agreementId)` in `agreements/sign.ts` compares the `terms_hash` of each subject with `termsNow` of its kind; null or another hash: `terms_changed`, with the subjects. For a sale `termsNow` is null when it is lost, undone or being called off as a whole (TSAL3, Q52.305); and no unit among the subjects of a sale may have `undo_at` there or stand `released`, `returned`, `awaits_return` or `needs_person`, else `terms_changed` too; `reserved` is right while the sale is still open (won by the signature, or a check is open). Asked by `.sign`, `signAgreementInChange` and `agreements.begin`, which **lock the sale first, then the agreement**. It judges what goes out; a paper that is signed is judged by its hash alone (Q52.429). **An amendment is no way round.** Its own hash is compared, never that of the version it replaces, and with the same thing: what the module agrees to **now**. For a sale that is the accepted offer (or the units sold) again, which nobody can change after the yes: an amendment of a sale changes clauses, extra terms and exceptions, not price or units; for those the sale is called off and offered anew. `free` has no terms but those both sign. A module whose change counts only once it is signed (a rental made longer) gets `amends` in `termsNow` and gives the hash of the change it has open, else that of its terms in force. What somebody types into extra terms is not compared: it makes `differs`, and `changes_need` can ask a second person.
- **Q52.406 The answer from signing.** The handler `agreements.on_signature` of the four events locks the agreement named by the source, reads the request **as it is now** and moves the agreement after it. `signature.completed` counts only when the hash is that of the agreement (`hash_differs`: no move, a notice to admins). Twice, late or in another order comes to the same.
- **Q52.407 Events.** `agreement.signed`, `.declined`, `.expired`, `.cancelled` `{ agreementId, signedAt, subjects: { typeId, id, termsHash }[] }`, in the change of the move, once a move. `.signed` also carries `previousId` when it replaces one; for the replaced one no `.cancelled` is raised. `.expired` is raised for `signing` → `ready`, both when the end came and when a person stopped the signing, so that a module that holds a unit hears it. `.cancelled` is raised for every agreement that had left `draft`; `signedAt` null says that it never bound. The kind `cancellation` raises none of its own.
- **Q52.408 Amending.** `agreements.amend { id, commandId }` → `{ id }`: only a `signed` one (`not_signed`); reads the present facts with the caller's store and the subjects with their hashes anew (nothing agreed any more: `nothing_agreed`), resolves the present template of the branch, copies `extra_terms` and `exceptions`; a draft with the same number, `revision` + 1, `previous` and `amends` the one in force; a correction of it keeps `amends`. One open amendment a number (`amendment_open`, with its id). Rights: create an agreement, read the old one and its source. From there TSAL3's `.change` and `.ready` and Q52.403.
- **Q52.409 The same parties.** Customer, contact's company and legal entity of the amendment are those of the one in force (`other_party`): another party is a new agreement. When the amendment is signed, the old one is the row of the same number that is `signed`, **not `previous`**: a corrected amendment has a declined one before it. Both are locked by id, the old one becomes `replaced` first, then the new one `signed`, and `endSigned` gets that day for the old one. Declined, expired or taken back: the old one stays in force, untouched.
- **Q52.410 Cancelling by both.** `agreements.cancel { id, expectedVersion, way: 'both', reason, commandId }`, action `cancel`: makes an agreement of the kind `cancellation` (values `number`, `signed_on`, `last_day`, `reason`; the old one is its only subject; `cancels` set), `ready`. It is signed as any other. Signed: the old one becomes `cancelled`, `cancel_way` `both`, `cancelled_on` that day. One open at a time (`cancellation_open`), and none while an amendment is open (`amendment_open`). Without a template of the kind: `no_template`, with *Use this text*.
- **Q52.411 Cancelling by one.** `way: 'one_sided'`: `reason` 1 to 500 characters, `on` (not before the signature, at most one year away: `wrong_day`), `fileId` of the paper that was sent (PDF or picture; `paper_missing`), taken with `takeFiles` as `cancel_file`. `cancelled` at once when `on` is today or earlier, else on that day by the job `agreements.cancel_due` (`runAt`); until then the page says "ends on". An open amendment or cancellation by both is taken back in the same change; one that all have signed refuses the act (`already_signed`).
- **Q52.412 Taking back before it binds.** `.cancel` without `way` for `ready`, `signing`, `declined`: `cancelSignature`, then `cancelled`. All have signed already, or the request is `completed` and we have not heard of it yet: `already_signed`, which in a change of its own wakes `agreements.on_signature`; the agreement is then signed, not cancelled.
- **Q52.413 What follows for money** is the subject's module (a sale: design 6.7, TSAL10). The answer of `.cancel` names the subjects still open (`follow: { typeId, id }[]`), and the panel links there.
- **Q52.414 How long.** A kind that does not `run` ends when it is signed; one that runs at `ends_on`, `cancelled_on` or the day it is replaced. From then the years of TSAL11 count.
- **Q52.415 Forgetting.** TSAL3's eraser grows: an agreement in `signing` is taken back and emptied; one whose request answers `already_signed`, or that was ever signed, is kept (`retainOnErasure`). When all its documents are released (TSAL11), our part of the night (`defineNightly({ key: 'agreements', feature: 'agreements.signing', run })`, so also in a company without sales) empties its row in `agreement_texts`, `contact` and `cancel_reason`, lets `cancel_file` go and sets `emptied_at`; number, kind, days and states stay.
- **Q52.416 After a restore.** The requests are ahead of the agreements. A line in `after-restore.ts` runs Q52.406 for every request whose source is an agreement and that changed after the point: an agreement that is `ready` again while its request is completed becomes `signed`. One that is a `draft` again, or whose hash differs, or that is gone, is listed for the admins as "signed before the restore" with the signed file and never changed by itself. `agreements.cancel_due` is queued anew.
- **Q52.417 Papers.** `agreements.papers { typeId, id, cursor? }` → pages of 50 by id: the agreements whose source, subject, customer or contact the record is, with number, revision, kind, state, days, what replaced or cancelled them; and the signed files of these and of the record's other sources (`registerPapersSource({ typeId, sources(ctx, id) })`: a handover gives its receipt; the later of TSAL4 and TSAL5 registers `sale_delivery`, read `via` its sale). The signed files come from `signedDocumentsOf`, which asks no right: we ask it only for sources the caller has just read, and for an agreement only when `textRights` says yes: else the row says `textHidden: true` and has no file, scan or certificate. A receipt or another source answers through its own `file` right (TSAL11). Only what the caller may read, by TSAL3's rule. A file is opened with `signatures.file`, which says whether it is unchanged. Class r.
- **Q52.418 Screen.** Screen 18: block `agreement_papers`, a panel (`registerRecordPanel`) on the places `sale`, `unit`, `customer`, `person`: in force, being signed (with the block `signatures`), before; *Sign*, *Amend*, *Cancel*, *Open*; a warning when a file changed. *Sign* also stands on screen 11.
- **Q52.419 Notices.** `agreements.signed`, `.declined`, `.expired` to who asked for the signature and to the owner of the source; `agreements.signed_after_loss` and `agreements.other_terms` to the seller; `agreements.needs_care` to admins (`hash_differs`, after a restore).
- **Q52.429 The sale.** The follower `agreements` of `sale_follow` in `packages/server/src/sales/follow-agreements.ts` (made by the first of TSAL13 and this track, the second adds its part; without TSAL8 it waits for it). Every move of an agreement whose source or subject is a sale wants it. It locks the sale and reads its agreements of the kind `sale`. **An agreement counts only when its row for the sale carries the `sha256` of `agreedTermsOf`**, read under this lock. Of those that count: at least one `signed` and none `signing` → `signed_on`, the day of the last signature; when `won_when` is `signed` and the sale is open with an accepted offer, `decideSale` with `by: 'signed'` and units and prices of that offer; a gate that is open there leaves the sale open, and the passed check wants the follower again. A signed one that does not count is shown as "signed for other terms" at the sale and in the papers (its hash against `agreedTermsOf`, worked out when read; a unit called off later does not make it one), and the seller is told once an agreement (`agreements.other_terms`, its id in the key). None that counts any more: `signed_on` is emptied, a won sale stays won. `agreementHolds(tx, saleId)` in `agreements/in-change.ts` reads as the system and answers only whether one that counts is `signing` or `signed`; TSAL8's `setAgreedTerms` asks it through a port (stand-in: false). When none that counts is `signing` or `signed` any more, this follower calls `setAgreedTerms`, so that lines written down meanwhile become the terms of the next agreement. `defineSaleEnding` with the key `agreements`: a lost sale takes back what never bound. An agreement that answers `already_signed` is skipped, so that losing never fails for it; it becomes `signed`, and the seller is told that a lost sale has a signed agreement (`agreements.signed_after_loss`).

## Questions answered

- **Q52.420 The last signature and a cancellation in the same second?** Agreement first, then request, in every path. Who comes second sees what is: signed cannot be taken back, taken back cannot be signed.
- **Q52.421 Other terms are agreed while the agreement is out?** It happens when a sale is lost, opened again and offered anew. The page says "differs from the sale", and a person takes it back. Signed all the same, it is a signed paper that neither holds nor wins the sale (Q52.429).
- **Q52.422 A sale is lost or undone with a signed agreement?** It stays in force until somebody cancels it; the sale's page says so.
- **Q52.423 Amend an agreement that is being cancelled?** `cancellation_open`, also when a one-sided one lies ahead; after its day: `not_signed`.
- **Q52.424 Who signs for the company?** The person named, who needs `sign_for_company` on the type `agreement`. A company that wants no signature of its own takes a kind without that party.
- **Q52.425 The customer refuses the amendment?** It is `declined`, the old one in force. A new amendment can be made.
- **Q52.426 An agreement signed on paper before the app was there?** Make it as `free`, *Ready*, and give the scan on paper (`signatures.paper`).
- **Q52.427 The feature is off, or the module stopped?** No new signing, amending or cancelling. What was signed is read and opened; an answer from signing still moves the agreement; `endAgreement` and `cancelAgreementInChange` still work.
- **Q52.428 Two customers in one sale?** The customer's party may have several signers; each signs.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate`.

| KPI | Target | Command |
| --- | --- | --- |
| KSAL4 (signing agreements) | sign, answer, amend, cancel both ways stopped after each write: all or nothing, whole after the next run, each event once | `--only KSAL4` |
| KSAL6 (agreements) | the 12 ways against the signed file of an agreement that was amended, cancelled, erased, restored: 0 succeed | `--only KSAL6` |
| KSAL13 (agreements) | 0 marked values in agreements that never bound; in kept ones 0 after their release, also after a restore | `--only KSAL13` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `agreements.signing` is on. Then an agreement that is ready has *Sign*, and a sale, a unit and a customer show their papers.

## Independent review

**Fable, high** (who binds the company, and who reads a paper with prices). Attack: signing or cancelling without the action, or through a function meant for modules; a completed event of another agreement, another hash, an older request; two versions in force; an old version lost by a refused amendment; an amendment that changes the party; an agreement sent, or a sale won, for terms that nobody or no longer agreed to, also by an amendment, a module's call or a wait for the renderer; a paper listed on the unit to who may not read the sale or not see its price or cost; a sale won by a signature past an open gate; a restore that wins or loses a signature; an event raised twice.

## Frozen clauses changed

None: `agreements/system.ts` is TSAL3's entry in `docs/contracts/permissions.md` 6.1. If the work needs one after all, record the clause and the reason in `docs/DECISIONS.md` (the owner's standing consent) and have it independently reviewed.

## Owns

`packages/server/src/agreements/{moves,sign,in-change,on-signature,amend,cancel,papers}.ts`, `packages/server/src/sales/follow-agreements.ts` (if first), `packages/blocks/src/blocks/agreement_papers/**` (all new); migrations 5250 to 5254 (5252 to 5254 stay free); the kind `cancellation`; the jobs `agreements.begin`, `agreements.on_signature`, `agreements.cancel_due`; the follower kind `agreements`; the key `agreements.signing`. Changed: TSAL3's `typed-tables/agreements.ts`, `erase.ts`, `ports.ts`, `packages/api-contract/src/contract/agreements.ts`, `templates/modules/agreements/**`.

## Out of scope

How a signature is given (TSAL11), winning, losing and calling off a sale (TSAL8, TSAL10), the trial's agreement (TSAL12), terms of rental and storage (part 55), a store of its own for the archive.

## Decisions taken by default

- Signing may be asked for before the PDF exists (`sign_wanted`): part 55 makes and sends its paper in one act, and the renderer cannot run inside a change.
- `agreements.papers` is added to the design's procedures: screen 18 needs a list by unit and customer.
- The end of a signing, and a stop by hand, put the agreement back to `ready`; the design names the event but no state.
- `agreement.cancelled` is raised too for one that never bound, with `signedAt` null: the module that holds a unit for it must hear it.
- A one-sided cancellation can lie in the future; until its day the agreement is in force.
- The paper of a one-sided cancellation is a file of the agreement, not a signed document: nobody signed it with us.

## Early starts

S01, S02 and S04 to S06 can be built against the stand-in of TSAL11's `requestSignature` once TSAL3's S05 and S06 are pushed. S09 waits for `signedDocumentsOf`. Nothing merges before the needs are in `main`.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL4S01 | Columns and moves | 5250, 5251, `moves.ts`, typed table | every move of the table and every other one, by code and by SQL; two in force refused; `sign_wanted` written in `ready` and `signing`, refused in `signed`, and any other column of the text always; restore and purge pass | opus, high | opus, high | Q52.401, Q52.402 |
| TSAL4S02 | Sending for signing | `sign.ts`, `agreements.begin`, the source `agreement` | a ready agreement goes to signing with TSAL3's triggers on; without the action; text hidden; party missing; same command twice; asked before the PDF is there, renderer down; the sale lost and won for another price before *Sign*, and between *Sign* and the PDF: `terms_changed`; the sale called off before *Sign*: the same; one of two units called off between *Ready* and *Sign*: the same; `won_when` `signed`, units `reserved`: goes out and wins the sale; the same with an open check: goes out; a line with `into`: goes out; `.sign` and the yes that writes down the lines at once: one order or the other, never a paper with replaced terms; killed between file and request | opus, high | fable, high | Q52.403, Q52.404, Q52.424, Q52.428, Q52.430 |
| TSAL4S03 | The answer and the events | `on-signature.ts`, events, notices, the follower `agreements` | each event twice, late, in the wrong order; another hash; taken back and signed at once; signing stopped by hand: `.expired` once; signed for other terms: no `signed_on`, not won, told once; one of other terms still out beside a good signed one: won; a sale won by the last signature, with an open gate, with a second agreement still out; declined after the lines were written down: the next agreement has the invoice's total; signed, then a part called off: it still counts; an open sale with an accepted offer and a check that is not passed: the follower writes nothing on the sale; a lost sale, also while all have signed and the event waits | opus, high | fable, high | Q52.406, Q52.407, Q52.419, Q52.420, Q52.422, Q52.429 |
| TSAL4S04 | Amending | `amend.ts`, `.amend` | *Ready* on it: the signed one still in force; declined, expired, taken back: the same; declined, corrected as revision 3 and signed: revision 1 replaced; two amendments at once; another party; exactly one in force after each; a part called off, then an amendment: only the units that stay are subjects, and it goes out; of a sale: another price by values, by `.change`, by an old draft: refused; a pretended rental with an open change, and without one | opus, high | opus, high | Q52.408, Q52.409, Q52.421, Q52.425, Q52.430 |
| TSAL4S05 | Cancelling by both | kind `cancellation`, its starting text, `.cancel` | no template; refused by the customer: still in force; two at once; amend while open | opus, high | opus, high | Q52.410, Q52.423 |
| TSAL4S06 | By one, and before it binds | `one_sided`, `agreements.cancel_due`, taking back | no paper, no reason, a day before the signature; a day in the future, job late and twice; all signed one second before; request `completed`, our job not yet run: never `cancelled` | opus, high | opus, high | Q52.411 to Q52.413 |
| TSAL4S07 | For other modules | `in-change.ts` | a pretended rental makes, signs, amends, ends, cancels in its own change; rolled back as a whole; twice; no person acting; other terms: `terms_changed` and the module's change whole or not at all; feature off | opus, high | fable, high | Q52.405, Q52.414, Q52.427 |
| TSAL4S08 | Forgetting and restore | lines in `erase.ts` and `after-restore.ts`, our part of the night | erased while out, and while all have signed; the night without `sales.core`; kept, then released, then empty; restore to draft, ready, signing with the request completed; hash differs | opus, high | opus, high | Q52.415, Q52.416 |
| TSAL4S09 | Papers | `papers.ts`, `agreements.papers`, `registerPapersSource` | by sale, unit, customer; a receipt; a sale one may not read; prices hidden; the purchase agreement of the unit for a seller without `buying_money`: a row, no text, file, scan or certificate, also by `signatures.file`; 3,000 papers in pages; K1 and K2 cases | opus, high | fable, high | Q52.417, Q52.426 |
| TSAL4S10 | Screen: papers | screen 18 of design section 16, *Sign* on screen 11 | component tests of every state, "file changed" too; `e2e/sales-papers.spec.ts` (new): sign, amend, cancel, old one still there | opus, high | opus, high | Q52.418 |
| TSAL4S11 | Measuring | KSAL4, KSAL6, KSAL13 in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL4S12 | Acceptance and documents | ARCHITECTURE, HOWTO "an agreement from your own module", RUNBOOK (signed before the restore), pictures of the screens for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/agreements/` | opus, high | opus, high | all |
| TSAL4S13 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. An agreement is signed by both sides; the signed file, its certificate and the hash stand with the sale, the unit and the customer (10.07).
2. A change (of the price in a `free` agreement or a module's, of a clause in that of a sale) makes a second version; until it is signed by the same parties the first is in force; afterwards the first can still be opened, as replaced (10.08). An agreement of a sale with other terms than those accepted is not sent, and does not win.
3. A signed agreement is cancelled by both with signatures, another by one side with reason, day and paper; both remain readable (10.08).
4. A pretended module makes, signs, amends and cancels an agreement inside its own change and hears each event once, with its `termsHash`.
5. After a restore to before the signature the agreement becomes signed again by itself, or is shown to the admins with its signed file.
6. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5250 and 5251 run; no variable is needed; nothing changes until `agreements.signing` is on.
