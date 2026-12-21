# T11E notes for closing (FINDINGS, DECISIONS, report to chain B)

- T11ES01 review gate: pnpm verify flaky once outside track: packages/server/test/isolation/oauth.test.ts 'TOAU attack 4: a state 11 minutes old answers 400…' failed, green on rerun.
 FAIL  |node-isolated| packages/server-admin/test/fleet/alert-rules.test.ts > rulesPart > evaluates the rules through its deps and emails through alert.env
- T11ES01b review gate (flaky, green on rerun): verify: FAILED at "pnpm test"
- T11ES02 build (flaky, green on rerun): packages/server/test/isolation/oauth.test.ts 'TOAU attack 1' failed once in full verify.
- T11ES02 gate (flaky, green on rerun):  FAIL  |node-isolated| packages/jobs/test/delivery.test.ts > delivery through the job queue
- T11ES02 review (minor, open): a staff pause reason exactly 'wave_failures'/'job_failures'/'errors' makes rollout_paused fire as for a gate pause; refuse those words as a staff reason in rollouts.pause.
- T11ES02b review (minor, open): rollback lease is 120 s and never renewed; a tenant publish just before the store lock (pre-existing race).
- T11ES03 review (minor, open): changeSets.apply on a template with no published version can publish its v1 while preview reports no_published_version.
- T11ES03 review gate (flaky, green on rerun):  FAIL  |node-isolated| packages/server-admin/test/fleet/alert-rules.test.ts > credits_pending > raises a computed month not applied 6 days after its end, within the window only
- T11ES03 review gate (flaky, green on rerun):  FAIL  |node-isolated| packages/server-admin/test/fleet/alert-rules.test.ts > rulesPart > evaluates the rules through its deps and emails through alert.env
- T11ES03 review gate (flaky, green on rerun): verify: FAILED at "pnpm test"
- T11ES04 review gate: pnpm verify timed out at 1000 s (no failing test; last output all green). Owner rule 18 Dec: re-run once; done via the script's review try 2 (gate re-runs verify).
- alert-rules.test.ts flake: reviewer says it is a race with the credits tests (credits_pending), seen in T11ES01b, T11ES03 and T11ES04 gates; T11D's test, needs a by-cause repair.
- T11ES05 gate (flaky, green on rerun):  FAIL  |node-isolated| packages/server/test/isolation/resolved-cache.test.ts [ packages/server/test/isolation/resolved-cache.test.ts ]
- T11ES05b: rehearse:restore failed twice ('manifest matches the live counts') while measuring budgets; docs/acceptance/suites.json records it as fail — check at T11ES07/closing (keep main's entries, rerun own suites).
- T11ES06 (design note): resuming after a gate pause moves to the next wave and never retries a failed target; the failed tenant stays on the old version (by design per contract; staff can create a new rollout).
- T11E merge of main (21 Dec): packages/server/test/isolation/print.test.ts (2 tests, T10A case 8) failed in the whole isolation folder, 17 of 17 green alone; outside the track, already in FINDINGS (chain C, repair 4).
- T11E merge of main (21 Dec): kpi:rollout passes, 15.0 s rollout and 37.4 s wall against 11.1 s and 22.3 s on 19 Dec (one run each, other container); read it again at closing.
