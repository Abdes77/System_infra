# TADCS12b · Sending, and what came back

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1716, Q41.1717, Q41.1725. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1716 Q41.1717 Q41.1725`

## Outcome

Results leave in batches, every answer is recorded as what it means, a doubt is repeated only where the platform cannot count it
twice, and nothing else in the product can send a result.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.3 4.6 4.8 4.10 4.11 4.18 4.20 4.25 4.31
  4.33 5.answers` (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its
  section 4)
- with `req`: Q41.1716, Q41.1717, Q41.1713 (the paragraphs on `maybe_taken`), Q41.1714 point 4
- `packages/server/src/advertising/results/{claim,look,account,answers,rules,targets,ties,order,payload}.ts`
- `packages/server/src/advertising/core/{send,alarm}.ts`, `jobs.ts`; `packages/server/test/advertising/sim/results.ts`
- `packages/server/test/advertising/door-imports.test.ts` (how TADS proves who may call)

## Owns

- `packages/server/src/advertising/results/send.ts`
- `packages/server/src/advertising/results/record.ts`
- `packages/server/src/advertising/jobs.ts`
- `packages/server/test/advertising/results/send.test.ts`
- `packages/server/test/advertising/results/send-imports.test.ts`
- `packages/server/test/isolation-jobs/advertising-tadc.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- Job `advertising.send-results` (queue `automation`, feature `advertising.results`), schedule every 300 seconds with `due` for
  the kind `results`, `dueLimit` 1,000. A run: rows left in `sending` for 2 minutes become `doubt`; then target, at LinkedIn the
  ties of the ad groups of the batch, look, claim, look again, **one request with results**, record; again while there is work
  and time. A request is begun only with 17 seconds left, a tie too.
- **One request per claim**, by `callWire(env, 'sendResults', { conversionId, results }, …)`; the account row is the claim's,
  the platform's ids are read from rows, never from the job's payload. The payload is built by `resultPayload` alone. No
  transaction is open meanwhile.
- `record.ts`, one transaction: `readAnswer` with `repeatAllowed` from `mayRepeat`; `askTarget`: the complete list is read first
  (no transaction), then `readAnswer` again with `targetThere`; the rows, `attempt` taken back where it does not count (default
  10), `batch_size`, `error` as class, code, field; `wakeWon`; `markGone`. **`maybe_taken` is cleared only by a certain "no",
  and only when it was null before this send.** A record that comes late (the row no longer has this `claim_id`: an `attempt`
  taken back could match again) writes nothing.
- The account's route is asked again after the answer: gone meanwhile: the rows keep their state, alarm `results_wrong_account`.
- `noteRate` with `noteRateMs` as TADS does it; never for Google's "too new". Alarms after the commit.
- `doubt`: again after 5 minutes, 1, 6 and 12 hours, with the same key, time, value, target and kinds of ids; it would hold
  less: not sent, `unsure`. `unsure` is an end. LinkedIn is never sent a second time: only its tie is repeated. A result that
  went out untied after 7 days ends `sent`, `reason` `untied` (default 33). After an answer with outcome `unknown` for a request
  the run claims nothing more of that account (default 31).
- `send-imports.test.ts`: `callWire` with `sendResults` is called from `send.ts` only, with `tieConversion` from `ties.ts` only;
  `resultPayload` is imported by `send.ts` only; `advertising/index.ts` exports neither `mayLeave`, the payload, the claim nor
  the people table.
- **Verify again once merged**: TADCS01's points 3 and 4.

- **From the review of TADCS03.** A row healed from `sending` to `doubt` loses its `claim_id`, else a late record of the old claim still matches; a test.

## Done when

- `send.test.ts` at all five simulated platforms: the whole way from a sale to what the platform counted, both kinds; at
  LinkedIn the simulator's `untied` stays empty but for the one that is sent on day 8, which ends `sent`, `untied`
- per platform: an answer lost, 200 rows with one bad one, a request refused as a whole, a target gone, a sign-in expired, a
  rate, the switch off, **12 hours of `transient` and two days of `billing`: each platform ends as the table of default 31 says,
  row by row**; the counts of the simulator and our states agree
- a repeat after 39 and 41 hours; hashes only at Microsoft; LinkedIn once
- a late record changes nothing; no log line, audit row, alarm or payload holds a value of the person or a hash
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi tadg tadb`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/send.test.ts packages/server/test/advertising/results/send-imports.test.ts`, `pnpm
  kpi:k1 --gate`, `node autobuild/steps/tadc-checks.mjs attacks TADCS12b`, `node autobuild/steps/tadc-checks.mjs scope TADCS12b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Every kill point with two workers (TADCS12c); corrections (13b).

## Review

By an agent that did not see the work, **on Fable at high effort** (the plan prints opus; section 6 says when it is Opus, with
its line in `autobuild/FABLE_OWED.md`). You get the question, the files and the attack cases, not the whole diff. The report
starts with `Reviewed on: fable` (or `opus`).

**First the requirements nobody re-read after their last change** (autobuild/SPEC.md, with the defaults of TADC-common.md
section 4 beside them): Q41.1705, Q41.1706, Q41.1707 (the kept "no"), Q41.1709 (`won` follows its `qualified`), Q41.1710,
Q41.1713, Q41.1715 (with the two settings for bidding, and the tie of default 25), Q41.1716, Q41.1729: do they contradict each
other or the code, and is each default the safe one?
Then the question: can a result reach an account that is not the click's, or another tenant's, by a moved, reconnected or lost
account, a job payload, two workers, or a late answer; can it reach a target another tenant uses?
Files, and no others: `claim.ts`, `look.ts`, `account.ts`, `send.ts`, `record.ts`, `payload.ts`, `match.ts`, `scan.ts`,
`order.ts`, `targets.ts`, `ties.ts`, `bidding.ts` in `packages/server/src/advertising/results/`;
`packages/db/migrations/tenant/4160_ads_results.sql`, `packages/db/migrations/platform/4161_ads_results.sql`; the attack cases
of the groups `consent`, `twice`, `wrong-place`, `same-person`.

Do not run the full `pnpm verify` (section 1).
