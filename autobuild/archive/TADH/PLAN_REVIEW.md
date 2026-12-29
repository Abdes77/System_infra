# Plan review of track TADH

Three read-only critics (architecture A, step design S, cost C), all on Opus at high: the architecture critic was owed
to Fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). One round. The rulings are the track session's.

## Architecture

| Finding | Result |
| --- | --- |
| A1 the stop switch blocks the pauses | Changed: the registered stop refuses everything, as Q41.416 says. TADS's spec (Q41.1141, decision 5), written the same night, uses it only as the seal "send nothing" and has its own stop that lets pauses out. DECISIONS lines and `For TADS:` in TADHS14a |
| A2 `sendManager` refuses real operations | Accepted: a table per platform and the optional member `target` in TADHS15, tested over every `manager` sample; an addition to design 14.3 with a DECISIONS line |
| A3 `parentExternalId` at Microsoft | Accepted: the rule is per platform (TADHS12, TADHS15); TADHS01 reads Microsoft's page; a managed Microsoft sample in TADHS12a |
| A4 object and identity ids | Accepted: `accounts.ts` lists them from path, query and body; swapped forms in TADHS12a; `For TADS:` |
| A5 the lease compared through a `Date` | Accepted: a random `lease_id`; the spec's parameter names change, DECISIONS line; tested through `platformApi()` (TADHS07) |
| A6 method overrides | Accepted: refused in `checkRequest` (TADHS12), samples in TADHS12a, vendor pages in TADHS01 |
| A7 a lost read of the Page's token | Accepted: every failure of the read is `not_sent` (TADHS15) |
| A8 forms of a secret | Accepted: one `secretForms` and `cleanAnswer` in `secrets.ts`, used by TADHS12, 14a, 14b, 15 |
| A9 verified on a refusal | Accepted: Meta 2xx, TikTok 2xx and `code` 0 (TADHS15) |
| A10 a refused credential asked every minute | Accepted: no call in `sign_in_again` until a new inbox or an asked check; 15 minutes after a temporary failure (TADHS09) |
| A11 "a change of one object" | Accepted: `changedObject` in `pacing.ts`, exact path (TADHS13), passed by TADHS14a |
| A12 keep the old box until the new one is proven | Rejected: Q41.410 clears it, a replaced credential may be a leaked one. The effect on safety pauses goes to DECISIONS (TADHS08) and into "Renew a manager credential" (TADHS18) |
| A13 TADHS14 too large; milestones | Accepted: TADHS14a and TADHS14b; the milestone warnings are answered below |

## Step design

| Finding | Result |
| --- | --- |
| S1 a red test on a fresh `erp_test` | Changed: pull request 103 is another chain's unmerged work and is not taken in. "Verify on this machine" and the rebuild recipe run `pnpm test tools/seed/platform.test.ts` first and name the known cause; `main` is merged when it holds 103 |
| S2 TikTok's throw pinned by a frozen test | Accepted: TADHS03 may not reach or pin it, the cases moved to TADHS04, `oauth-dialects.test.ts` is no longer protected there |
| S3 the streak never cleared | Accepted: `ads_hold_get` answers both streaks (TADHS06), `noteAnswer` clears on them (TADHS13) |
| S4 the platform-wide stop under a test scope | Accepted: `p_platform_account`, tests of `'*'` on `amazon` (TADHS06), `<scope>*` (TADHS13) |
| S5 `erp_admin` may execute | Accepted: revoked by name, asked with `has_function_privilege` (TADHS07) |
| S6 functions missing in 4101 | Accepted: `ads_manager_release` and `p_verified` (TADHS07), used in TADHS09 |
| S7 pinned lists | Accepted: four files named, refused inputs in `no-record-data.test.ts` (TADHS08) |
| S8 the table for `ads-fake.ts` | Accepted: Q41.405 and Q41.406 in the reading list; tests switch on `def.feature` (TADHS03, TADHS04) |
| S9 the body check before the credential | Accepted: `checkRequest` and `checkBodyForSecrets` (TADHS12), order in TADHS14a |
| S10 TADHS14 is two steps | Accepted, with A13 |
| S11 readings missing for the documents | Accepted: `autobuild/kpi.json`, KPI log and suites in TADHS18's reading list |
| S12 "repaired" in the acceptance step | Accepted: a failing test is reported there |

## Cost

| Finding | Result |
| --- | --- |
| C1 vendor facts never reviewed | Accepted: the reviewers of TADHS04 and TADHS05 open the vendor pages; TADHS01 keeps no review |
| C2 TADHS05 is a sign-in change | Accepted: independent review, owed to Fable |
| C3 a missing review goes unseen | Accepted, in TADHS17's check only; a missing one is `STATUS: BLOCKED` |
| C4 the reviewer's full verify | Accepted: the step's commands and the touched packages; the full run where it changed egress, db or config |
| C5 the suite twice in TADHS17 | Accepted: no shards; the log of the full run is the proof |
| C6 the run proven by a typed line | Accepted: the gate also reads the last line of `.tmp/verify-<step>.log`. `.tmp/` is git-ignored and nothing in the gate empties it; after a replaced machine the reviewer runs the full verify |
| C7, C8, C9 sonnet for 05, 13, 11 | Accepted: sonnet at high, opus reviews stay |
| C10 samples apart from the checks | Accepted: TADHS12a, protected in TADHS12, whose reviewer checks the samples first |
| C11 the alert rule and the fake | Changed: the rule moved to TADHS13; the fake is TADHS14b's, `managerOf` under it is finished in TADHS15 |
| C12 reading lists | Accepted: line numbers; design 14.3 is no longer read twice |
| C13 fixes of the last reviewer unseen | Accepted: TADHS16b, a fresh agent on that diff only |
| C14 checks that contain each other | Accepted: one `pnpm test` per step (TADHS16: K1 covers its isolation file), new files proven by `test -f` |

Also from `autobuild/CHAIN_E.md`, difference 10: this track adds no package to the catalog; `jose` is there and in
`allowedMajor` already (named in TADHS08).

## Where the plan leaves the spec's outline

- 21 steps instead of 18: TADHS12a, TADHS14a and TADHS14b (for TADHS14), TADHS16b.
- The two staff permissions are added in TADHS07 with their grant, not in TADHS08: a test compares row and code.
- `wire-types.ts` is written in TADHS05, because `platforms.ts` needs its types.
- No `isolation-inputs/advertising-tadh.ts`: no tenant procedure; function inputs stand in `platform-api.ts`.

## Remaining warnings of `ab.mjs validate`

- "the last step should be kind accept": the spec and the chain put the documents after the acceptance run.
- "milestone M1 has no integrate step": each of its steps runs the whole connector folder and the golden test.
- "milestone M2 has no integrate step": TADHS09 and TADHS10 join tables, staff side and client side in their tests.
- "milestone M3 has no integrate step": TADHS14a and TADHS15 join its parts, and TADHS16 attacks the whole.
