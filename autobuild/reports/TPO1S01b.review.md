# Review of TPO1S01b · Repairs in the one sender, before posting uses it

No fault found in the product code. One missing test added.

Verify: not run, `pnpm test` of the step's gate paths together with `tools/test/vitest-projects.test.ts` (71 files, 4,856 tests passed), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (exit 0 each), the gate's comparison of `moved-golden.json` (exit 0)

## Found and changed

1. **Minor, a gap in the tests** (`packages/server/test/connectors/send/repairs.test.ts`). The rule "a question before a renewal that takes too long is answered `paced`" was tested for a tenant's connection only. For our manager it rests on the order of two checks in `renew` (`advertising/transport/managers.ts`): the question first, then the time left of the lease. New case: "our manager: a seal that answers too late for the lease: paced, nothing leaves". With the two checks swapped it was the only case of the file that failed; the code was put back.

It is one case more for the count baseline.

## The three things the builder named

- **`packages/server/tsconfig.json`**: accepted. `pnpm typecheck` reads no other test of the package, so the type test would prove nothing elsewhere; `test/intake/table-types.test.ts` is listed there in the same way.
- **The comment in `seal.ts`**: accepted. The old one said that the seal is asked twice, which is no longer so. No code changed there.
- **`paced` after more than 10 s**: accepted, and needed. The lease has at least 50 s left before the question, the token request takes at most 10 s, so at least 30 s stay for storing the answer. Without the limit another process could take the lease over and spend the same refresh token. It can only hold back more, never let more out. For our manager the limit that was there already (60 s of lease less 50 s) has the same effect, since the question is asked before it.

## Checked, no change needed

- **The seal at each await between a 401 and the second request**, by reading: reading the row, asking the features, the claim, the reads under the lease, its extension, and the seal's own answer all come before or at the question; after it stands no other await before the gate, but for `beforeRenewal` (see below). A refusal goes past `refused()`, `pauseRefresh` and the notes, and the last lines give the lease back. A lease lost meanwhile is not touched. A check that throws gives the lease back too.
- **Who asks nobody**: a living token, one without an end, a paused renewal, one marked dead, and one that another process makes. The refresh job, the managers' job, `callConnector` and the intake hand in no question.
- **The gate's policy**: the five members, own and inherited, are refused before the token is read, and what was checked is a copy. `sendAsPage` checks before its read. The order of the keys is as recorded.
- **Stopping a whole vendor by a key**: `''`, `*` and no text are refused before the token is read and in `takeSlot`; after an answer they write no row. Every key advertising makes (account, results, our manager, `connection:<id>`) passes.
- **Advertising**: `moved.test.ts`, its own tests and the OAuth tests pass unedited. The refusal `feature_off` still becomes the living token for a request that only reduces, and now only when it comes from the renewal's own feature check. The answers of the read of a Page's token are the same, case by case.
- **`moved-golden.json`** against commit 1d5ddd826a: exactly the five named rows differ, and only as named.
- **The scan, `purpose`, `pageRefused`, `timeoutMs`**: as the brief says. A hook gets a new object each time, so it cannot change what the other one hears.
- **Not repeated**: the builder's six planted faults and the long run over the whole package, which rest on the builder's report.
- **Rule 7**: nothing was copied; `THIRD_PARTY.md` needs no row.

## Frozen files

None changed, neither by the step nor by me: nothing under `packages/*/test/contract/**` or `docs/contracts/**`, and no path of the `protect` list.

Open points: `beforeAttempt` and `beforeRenewal` have no time limit of their own. One that hangs before a renewal holds its send; the lease runs out after about a minute and nothing leaves afterwards.
For Fable: a seal put on while `beforeRenewal` is still running does not hold that one renewal. The brief orders seal, then hook, and the request itself has the same gap at `beforeAttempt`, so I left both. Asking the seal once more after each hook would close them.
For Fable: a `TokenSource` of a caller's own hears the uncleaned answer through `answered`, and `connectionSource(...).first()` gives out the token. The door exports both, and the scan cannot see it. TPO1S07 should be read for it.
For Fable: `Connection.vendor` is checked against the table of rates, not against `Call.vendor`. A caller that names two different vendors would have the wrong seal asked for its renewal; advertising takes both from one value, and posting should too.
For Fable: the scan does not follow `createRequire` under another name, as before this step.

## The repair after the full verify

**Verdict: the repair is right. Nothing in it had to change.** By reading only: no test and no `pnpm check` was run, as ordered; `biome check` of the four touched files that it covers passed.

My first review missed this. I ran the tests of `packages/server` only and did not look for lists outside it that must know a new code.

- **The cause**: `import-reasons.test.ts` reads the quoted codes out of `connectors/oauth/refresh.ts`. This step added `oauth_refresh_held` there, and `REASONS` had no entry for it. The test did what it is for.
- **The text** is true and plain: renewing is on hold, by us, and the service is not blamed; "Try again later" is the right step, since the connection is as it was and a new sign-in would not help. The next step names the people who run the platform, who alone can lift a seal. It does not promise that anything is tried again by itself.
- **No test and no check was touched**: the repair changes two lists, the two catalogues, `docs/DECISIONS.md` and the builder's report.
- **Other lists of these codes**, searched in the whole repository by the names of the other refresh codes:
  - the reasons of an import and `UPSTREAM_CODES` of the data source editor: have it now;
  - `oauth-accounts.tsx`: rightly without it; it words codes stored in the row, and this one is never stored;
  - `intake/sources/run.ts`: every transient answer it does not name is `unavailable`, which fits;
  - `connectors/send/outcome.ts`: the sender answers its own refusal before it looks at the code;
  - `jobs/connections-oauth-refresh.ts` and `connectors/call.ts`: hand in no question, so they never get it;
  - `docs/RUNBOOK.md` and `docs/design/part-40-sources.md`: name only the code of an ended sign-in.

**The texts of finding 4 of the review of the sixth merge**, comments and documents only:

- `packages/server/src/connectors/types/google-social.ts`: both comments name the imports from Google Sheets and Google Contacts.
- `autobuild/FINDINGS.md`, TPO1-F1 and TPO1-F2: the same, with the condition (one Google project) and the direction (the imports have no `revokeUrl`, so removing one ends nothing). Changed on the session's order.
- `docs/ARCHITECTURE.md`, "Known limits" of the Google imports: `google_social` stands beside the calendar. I added `google_ads`, which has a `revokeUrl` too.

Open points: that a revoke at Google ends the grants of all clients of a project is still taken from its page, not tried live.
