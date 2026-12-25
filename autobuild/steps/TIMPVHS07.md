# TIMPVHS07 · Hardening: mutants, more generated settings, repairs

## Outcome

An agent that saw none of the work has put faults into it. Every fault is caught by a test, or gets one; what gave way is repaired. The owner's list names what
four vendors' terms say.

The isolation reading of the whole is **not** this step: an independent reviewer does it beside you (autobuild/reviews/TIMPVH-fable-brief.md) and writes
`autobuild/reviews/TIMPVH-fable-review.md`. Do not read, wait for or change that file; its findings are S07b.

## Read, in this order

1. autobuild/SPEC.md (Q40.220 to Q40.229 and "Changes to the design"); docs/design/part-40-sources.md section 6
2. the change: `git diff $(git merge-base origin/main HEAD) -- packages`; packages/server/test/connectors/account-cases.ts and the tests of the cases
3. only after the mutants: the reports of S02 to S06, S04c among them
4. last, for the owner's list: autobuild/reviews/TIMPVH-vendor-terms.md; docs/HUMAN_TODO.md, item 12.TIMP-1 only

## Owns

- the files S02 to S06 own (S04c too), for repairs only; the new test files of those steps and `account-cases.ts`, for added cases
- in `account-cases.ts` also the descriptions of H19, O06, O12, K07, K13, V03, V04, V05 and B05: the briefs of S02 to S05 changed their meaning after S01, and their text wins. Correct the words; no id goes
- docs/HUMAN_TODO.md: the four lines below, nothing else
- docs/DECISIONS.md: `- TIMPVHS07: ...` (at the end of the TIMPVH section, not of the file); autobuild/reports/TIMPVHS07.md

## Do not change

Every test that is in `main`, the fixtures of S01, contracts, migrations, `packages/egress`, `packages/db`, advertising. A case is never removed or weakened. A
repair that needs one of these is `STATUS: BLOCKED` with the evidence.

## Interfaces

**Mutants.** Put each fault in, run the track's tests, name the test that fails, take it out again; one line `Mutant M<n>:` each. One no test catches gets a test. The
reviewer beside you reads committed code (`git show`), so your faults do not reach it; none is left in the tree at the end.

- M1 a choice looked up with `in`. M2 the check of the resulting host left out, the pattern trusted. M3 `policyFor` with the `oauth` host or a wildcard.
- M4 the finish without the comparison of the sealed hosts. M5 `storeTokens` without the host check, and with the box opened before it. M6 `openTokens` and `prepare` without theirs.
- M7 the OAuth policy read from the filled URL, with a wrong fill. M8 the connector not compared: at the finish, and under
  the lock of `storeTokens`.
- M9 `updateConnection` keeps the OAuth row when the client changes. M10 the refresh with the client read before the lease.
- M11 the client secret handed to `deriveSecrets` or the gate, or looked for only in single scopes. M12 a platform value not cleaned from the answer, or left in `scope`; cleaned in one pass with the client's id and secret, or after them; `\u002B` for `+` not found by the first pass. M13 `{{` and `{secret:`
  looked for only in top-level texts, or only `{{secret:`.
- M14 the platform's client allowed at a typed host, `platformSecrets` with `fromSetting`, or beside a declared secret a person types. M15 `sources` not checked, and `bad_answer` of a detail taken by the runner. M16 the check for the platform's own hosts on `api` only.

**Generated settings.** Run `settingsFrom(seed, 5_000).each(...)` with at least 20 other seeds through the checks of H19 and O10 (a loop of your own, not
committed). A seed that finds something becomes a case. Report line `Settings tried:` with the numbers.

**Hardening.** Look for what the cases do not try: two updates at once with a refresh, a start and a move at once, a connection disabled in between, an answer with
the wrong content type at the token address, a redirect of the token address, very long names. Then the lines `Findings:` (weight, place, repair, test), `Known limits:`
and `Open at high: 0`.

**Repairs already known**, from a second independent review of S02 (autobuild/reviews/TIMPVHS02-second-review.md; read it after the mutants). Repair its three low
findings, each with the test it names: `defineConnector` refuses a `hosts` object that has not exactly one known form; tests over unregistered forms for the
check of the resulting host; one choice's `api` host may not be another choice's `oauth` host.
From the second review of S03 (autobuild/reviews/TIMPVHS03-second-review.md, same rule): L1, a refused refresh marks and notifies only when the row still names the
host and connector that refused; L2, the second sealed box also holds the connection's id and the finish compares it; L4, a row whose host no longer fits is
refused before a lease is claimed. L4 may not let the job skip or starve other rows. Its list of mutants that would live: a test for each that can be reached.
From the second review of S04a (autobuild/reviews/TIMPVHS04a-second-review.md): only its mutants that live; F1 and F2 were S04b's.
The second review of S04b (autobuild/reviews/TIMPVHS04b-second-review.md) was S04c's, its mutants too: repeat nothing of it. A mutant of S04c's own: the step budget of `holds` left out.
From the second review of S04c (autobuild/reviews/TIMPVHS04c-second-review.md, read after the mutants):
F1, `cleanable` also refuses `%` and `&` in a platform value (check first that its time claim then holds; `A` + `%41` × 65 + `Z!Z!` is refused, in V02); the comments claim only what is so.
F2, with platform values `response_bytes` counts the body after the first pass; without them the record keeps today's number, both tested.
F3, for a connector with `platformSecrets` a built URL with `%` and at most one hex digit straight before `{{secret:` is `invalid_input`, tested; the comment at `build` says never to join typed text straight before or after a platform placeholder.
F4, no code: two values that overlap end to start are a line of `Known limits:`. Of the tests it names: the `hidden` form in the `detail` of a 404.
Left by the first review (autobuild/reports/TIMPVHS04c.review.md): a platform value with a dot segment (`x/../y`, `x/./y`), which a URL shortens, is refused like the other forms, with a V02 test; try by `new URL` whether another allowed sign changes a value in a path or a query so that neither the gate nor the first pass finds it.

For M10 use `stopBeforeClaim` (release within 10 s), for a redirect or a wrong content type at the token address a token address of your own, answered by the vendor's `other`.

**The owner's list** (board order 507: before the acceptance step). Four sub-lines at the end of item 12.TIMP-1, before 12.TIMP-2, each one line in the form
`   - **TIMPVH-T1 Salesforce** ...`; T2 Zoho, T3 Pipedrive, T4 ServiceTitan. The item's own text and its `Confirm` line stay word for word. Take the facts from the terms file; if it is missing:
`STATUS: BLOCKED`, no reading of your own. Each line says, for an owner who is no lawyer: may a competing product use the API (yes, no or silent); may we ask the customer for a client or token;
is the vendor's approval needed; may we keep the data; what to ask the lawyer; the address and the date read. Each ends with "Our reading, not legal advice." They must not lose:

- T1: no substitute for a Salesforce service; more than one customer needs their partner programme; stored copies need the customer's specific consent
- T2: general terms bar competitive use, the developer agreement is silent; the API Console's own terms were not reachable
- T3: no for a competing product; an app never asks for or stores a user's API token, so the personal-token way (TIMPV1) is not offered to customers; approval also off the Marketplace
- T4: do not accept their terms before the lawyer has read them; keys of a customer are not allowed without their written approval of our app; data at most 24 hours; the terms may reach file uploads too

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, only if you changed a file under `packages/*/src`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It took 47 minutes in S02 and S03: set the command's own time limit well above that, and wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS07.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS07.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the track's seven test files: the command in the briefs of S02 to S06, with your files.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- sixteen mutants are in the report, each with the test that catches it
- the generated settings found no host outside the constants, or what they found is repaired
- every finding of high weight is repaired with a test; `Open at high: 0`
- all 67 cases pass, no test skipped, every test of `main` unchanged
- the change holds only files of this track
- docs/HUMAN_TODO.md has TIMPVH-T1 to TIMPVH-T4 inside item 12.TIMP-1, each with address and date, and no line of it was removed
- a `- TIMPVHS07:` line (what was repaired, or that nothing was)
- the three phases; one full verify if product code changed

## Review

Opus at high, by an agent that did not see the work: it repeats four mutants of its choice and reads each repair.

## Out of scope

The nine questions of the independent review, new members or features, taste, the documents (but the four lines), acceptance readings.
