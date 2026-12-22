# Spec of track TLFE: the letters

Part 39 (lead finding, one order with advertising; `docs/REQUIREMENTS.md` sections 15 and 16). Read `CLAUDE.md`,
this spec and, of `docs/design/part-39.md`, only: 4.1, 4.5, 4.6, 5, 6.3, 6.5, 8 (row 3935), 9.4, 9.5, 9.6, 9.7, 9.8, 11 (last paragraph). Where this spec and section 9 of the design disagree,
section 9 wins. Branch `claude/final-build-tlfe`. Needs: TLFG, TLFW, TINB2. Step ids `TLFES01` and on.

Rules quoted from other documents, so that you need not open them:

- A step is built by one agent and reviewed by another that did not see the work. No test, check or limit is weakened.
- Per step: its own tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. The last step and the
  closing run the full `pnpm verify` and `pnpm test:e2e`, with the current `main` merged in.
- A step has at most about 770 lines of code and tests; a longer one is split, not cut.
- Tests use stand-ins only: no real mailbox, website, model, or account. Nobody is asked anything: take the default, write one
  line in `docs/DECISIONS.md` under "Final build, track TLFE".
- `pnpm check` refuses the words company, contact and deal in code and strings of `packages/*/src`: write `legal_person`,
  `approach`, `business`.
- Every track with a table, procedure or job adds its cases to K1, K2 and the job isolation suite (KLF11: 0 leaks) and proves them with
  `pnpm verify`. The staff permissions `advertising.read`, `.manage`, `.money` come from TADH, TADY and TADS: if one is not in `main`
  yet, add the same line with an idempotent grant. If `defineRules` of part 46 is in `main`, each new tenant procedure gets its row there.

## Where the track starts

- The inbox has connected mailboxes in `main`: `inbox/channels/*` (up to 20 channels of all kinds a tenant, passwords sealed), the adapter `inbox/email/adapter.ts` over `adapters/mail-socket.ts`, `inbox/email/mime/build.ts`
  (`buildEmail`; its headers are fixed today), `inbox/send/job.ts` (60 an hour and 400 a day per mailbox for mail nobody typed), `inbox/email/poll.ts` (once a
  minute). `inbox/email/classify.ts` recognises a returned letter (`bounce { failed, candidates, recipients, spoofed, diagnostic }`) and out-of-office mail; `processEmail` stores both as
  `skipped` and throws the details away.
- `checkEmailSuppression` is asked by the inbox before each send. Ask it here too.
- An answer to a `Message-ID` the inbox does not know opens a new conversation with the key `mid:<that id>` and makes a lead for an unknown sender. TLFN uses
  that. So this track makes **no** conversation and **no** lead when it writes.
- **Never use `sendEmail`** (`adapters/email.ts`): its provider forbids "unsolicited messages of any kind, including cold outreach"
  (resend.com/legal/acceptable-use, read 22 December 2026), and all tenants' invoices go through it.
- TINB2 changes files beside these. This track starts when it is in `main`, and reads the files again.

## Requirements

**Q39.801 The channel.** `registerFinderChannel({ channel: 'email', … })`. `ready` (design 4.5, what lasts): `finder.email` on, terms accepted that name lead finding (`termsAccepted` of the money port; else the need `terms`), at least one country approved for e-mail (`approvedCountries`; the guard asks again for each letter), a mailbox chosen, active, not paused, SPF and DMARC present, mode not `suggest`, sender's name and postal address
present. `blockedNow`: not **read well within the last hour**, the name server does not answer. It stops the day and the claim and leaves the share alone; a failed look-up keeps the last good result for 7 days; the reasons go to `not_ready` per channel. `capacity`: `mailboxAllowance(sending_days)` less what left or stands ready today; letters are written at most two working days ahead.

**Q39.802 The mailbox.** `finder.mailbox.choose { channelId, sender }` (tenant admin): an active e-mail channel of this tenant, whose address is on a domain of the tenant: that of its website, one verified in `platform.email_domains`, or one staff confirmed
(`mailboxes.confirmDomain`). A free-mail domain: `free_mail_refused`. The domain's SPF and DMARC are read with the lookups of `packages/server/src/email/dmarc.ts`; DKIM under a list of usual names, else staff confirm it once (its name cannot be looked up). Asked again daily. Growth counts days on which letters left, not days since the choosing; another mailbox starts at 0; after four weeks of rest, half. Missing: a
need `mailbox`, shown by `finder.status`; TLFM hands it on to part 41's list.

**Q39.803 The task `finder.letter`.** `mayCost('work', …)`, in mode `suggest` `mayCost('suggest', …)`, before, `settle` after. Mode `suggest`: the letter stays `draft`. Input: the offer, the facts by id, one verified quote of the prospect, the language. Output `LetterDraft`. Then `checkLetter`; problems go back once;
again: `dropped` with `letter_refused`. The task has **no tool**; quote and facts go in as data between marks, angle brackets replaced; its cases include injection from a website. The second letter is at most 60 words and adds one new fact.

**Q39.804 The fixed part.** `finishLetter` with the duties of the guard, the tenant's sender data, the page and day where the address was found, the stop link. The text that is
sent is stored.

**Q39.805 States and claim** (design 4.6). `draft → ready → sending → sent`, and `waiting`, `failed`, `unsure`, `cancelled`. **The claim is one transaction, in this order:** (1) lock `finder_settings` and read there: mode (`suggest`: back to `draft`;
`approve`: only with a recorded yes), pause, mailbox, last good reading, keys, plan exclusions; (2) in that lock, today's number of `sending`, `sent`, `unsure` against the allowance, and the last `sending_at` against the gap: no room moves `send_after`; (3) lock prospect and
letter; (4) `running(tx)`; (5) `answeredSince(tx, …)`: any inbound message of this mailbox that names our `Message-ID` or comes from the business's domain or address; (6) `checkApproach` with a fresh `known`, for the second letter too; (7) the hold (first letter); (8) `Message-ID`, `sending`; (9) last,
`takeApproach` (first letter). A "no" at any point ends quietly and leaves nothing behind; the letter becomes `cancelled` or gets a later time, as design 4.6 lists (a `ready` letter must never be tried for ever). Then one send. Then `sent`, `charge` and the event `finder.approached` in one transaction. `fate` answers from the letter's state, without a lock.

**Q39.806 What an answer of the mail server means.** 2xx after the data: `sent`. 4xx before the data: the hold is released and the letter `ready` again with a later time, at most 3 `tries` in 24 hours, then `failed`. 5xx: `failed`, hold released; an unknown
recipient also `bounced`. A lost connection after the data began, or a dead job: `unsure`, hold `lost`, never again.

**Q39.807 Headers.** `List-Unsubscribe` with the link and `List-Unsubscribe-Post: List-Unsubscribe=One-Click`; no header that says "bulk". `buildEmail` gets an optional list of headers;
only these two names pass. Every existing mail stays byte for byte the same.

**Q39.808 Text only.** Plain text and the HTML made from it, no picture, no counted link, no attachment.

**Q39.809 Second letter.** Five working days after `sent`, only without an answer, a stop, a return, and with the order still running; `In-Reply-To` and `References` name the
first. After ten more working days: `silent`.

**Q39.810 Returned letters.** A hook `registerReturnedMail((tx, { channelId, messageIds, recipients, permanent, spoofed }) => …)` where `processEmail` finds a bounce.
`spoofed`, or without the `Message-ID` of one of our letters from this mailbox: ignored. Ours: `bounced`; permanent: `deadAddress(key)` (TLFG), the address is
not used again by anybody. Out-of-office: nothing; the second letter waits five more days.

**Q39.811 Brakes** (design 4.5): `brakeOf` of the kernel: from 100 letters, 8 of the last 100 returned or 10 of the last 200 stopped; before that 3 of the first 40 returned; two refusals for reputation. Complaints cannot be read from a tenant's
mailbox; no text of ours may say they are watched. Then `mailbox_paused`, a notification and a staff task. Staff end the pause
(`admin.finder.mailboxes.resume`, `advertising.manage`): counting starts anew (`mailbox_counts_from`), growth at half.

**Q39.812 Approval by staff.** Mode `approve`: letters stay `waiting` for staff, at most 7 days, then `cancelled`. The adapter's `waiting` lists them with their text, `decide` writes `approved_by` and `approved_at`; both are shown and called by TLFS's staff procedures.

**Q39.814 What the tenant can read.** `finder.letters.list`: its admins see the letters that were sent in its name, newest first: business, city, day, subject, text, answered or not. None that waits, none that was dropped, no reason.

**Q39.813 A change on the way.** A stop, a switch or the end of the order cancels every letter that is not `sending`; a mode, a pause, a mailbox or an exclusion is met by the claim. A letter not sent within 5 days of writing is written again. A `cancelled` row is used
again when the prospect gets a new letter of the same number.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KLF3 | 0 letters twice, 0 charged twice or without a letter, 0 answers lost, in 1,000 killed runs | `node tools/kpi/finder-letters.mjs --only KLF3` |
| KLF7 | ≥ 95 % pass at the first try; 0 refused ones sent; 0 without a duty; 200 prospects in five languages | `… --only KLF7` |
| KLF12, with letters | ≤ 60 s, at most the one going out | `… --only KLF12` |
| Existing mail unchanged | 100 % of the inbox's stored mails, byte for byte | `pnpm test packages/server/test/inbox` |

Seeds are fixed and printed; a failing case is kept by name; readings go to `docs/KPI_LOG.md`.

## What changes for people using the app

Nothing until everything is on. Then letters stand in the tenant's own "sent" folder where its mail host keeps one, and a paused mailbox is notified.

## Frozen clauses changed

None. The inbox's message type gets an optional field.

## Out of scope

Linking answers (TLFN). A mailbox bought by us (C20). Gmail's or Microsoft's own interfaces: mailbox access as it exists is enough.

## Decisions taken by default

1. Not through the inbox's queue: it needs a conversation, and a conversation needs a lead. Hundreds of strangers would stand in the CRM.
2. The inbox counts its caps over its own messages, so ours are not in them. Ours are 30 a day at most: together far below what a mail host allows.
3. An unknown fate is final: better one letter less than one twice.
4. One mailbox per tenant. A second one is a second release.
5. If the check `automations-registered` of part 44 is in `main`, the task gets an exception there that names TLFV.

## Screens for later

Tenant: "connect a mailbox", the letters sent in its name. Staff: letters waiting, paused mailboxes.

## Step outline

"Sonnet medium" for a step that follows this spec inside one package with its tests named; "Opus high" across packages, on the
database, on concurrency, or after one failure. Reviews: Opus high. Fable: S17 once, before the merge: the transaction that charges (COORDINATION section 13, point 2), and sending through a tenant's sealed mailbox (point 1).

| Step | Title | Kind | Produces, and what proves it | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TLFES01 | Attack and accident cases | test | what the mail server can answer, at every point; headers with line breaks; forged returns | Opus high | Opus high | Q39.805, Q39.806, Q39.810 |
| TLFES02 | Migration 3935, letters | build | table, states | Opus high | Opus high | Q39.805 |
| TLFES03 | Headers in the inbox's builder | build | two names only; everything else byte for byte the same | Opus high | Opus high | Q39.807 |
| TLFES04 | Sending one letter through a channel | build | `letters/send.ts`; the check `finder-guard` knows it | Opus high | Opus high | Q39.806, Q39.808 |
| TLFES05 | The mailbox: choosing, its domain, SPF, DKIM, DMARC, needs | build | procedure, permission cases, stand-in for the lookups | Opus high | Opus high | Q39.801, Q39.802 |
| TLFES06 | The task `finder.letter`: prompt | design | prompt, cases in five languages | Opus high | Opus high | Q39.803 |
| TLFES07 | Write, check, repair, fixed part | build | `letters/write.ts` | Opus high | Opus high | Q39.803, Q39.804 |
| TLFES08 | The claim: order, locks, allowance, gap | build | `letters/claim.ts`; 20 workers, one letter; 30 letters ready at once | Opus high | Opus high | Q39.805 |
| TLFES09 | The claim: mode, pause, answer, known; try again | build | each change between writing and sending; a temporary refusal goes out later | Opus high | Opus high | Q39.805, Q39.813 |
| TLFES10 | Record, unsure, hold | build | `letters/record.ts`; killed at each boundary | Opus high | Opus high | Q39.805, Q39.806 |
| TLFES11 | When: hours, pauses, the queue of a day | build | `letters/when.ts` | Sonnet medium | Opus high | Q39.801 |
| TLFES12 | What the tenant can read | build | `finder.letters.list`, permission cases | Sonnet medium | Opus high | Q39.814 |
| TLFES13 | Second letter, silence | build | `letters/second.ts` | Sonnet medium | Opus high | Q39.809 |
| TLFES14 | Returned letters | build | the hook in the inbox, `letters/returned.ts` | Opus high | Opus high | Q39.810 |
| TLFES15 | Brakes, approval, stop on the way | build | `letters/brakes.ts` | Opus high | Opus high | Q39.811 to Q39.813 |
| TLFES16 | KLF3, KLF7, KLF12 | test | `tools/kpi/finder-letters.mjs` | Opus high | Opus high | KPIs |
| TLFES17 | Independent review: charge and sending. It tries to send twice, to the wrong one, from another tenant's mailbox, without a yes, or charged twice | harden | findings as named tests, repaired | Opus high | **Fable high** | all |
| TLFES18 | Acceptance, live check command, documents | accept | `tools/finder/live-letter.mjs`; full verify | Opus high | Opus high | all |
