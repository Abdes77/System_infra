# TADF2S16 · [after TADR] The live check command

Brief to be corrected from TADF2S05a.

## Outcome

Staff can later run `node tools/ads/live-meta.mjs` once per version of Meta's interface. It asks every open point, cannot spend, tidies up after itself and writes what it found to `live.json`. No step of this track runs it against Meta.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1502 Q41.1511 Q41.1549 Q41.1557`
- `tools/ads/live/run.mjs`, `docs/HOWTO.md` "Run a live check and commit its result"; `packages/server/src/advertising/platforms/meta/{live.json,raising.ts,steps.ts}`; the line `**TADF-1**` of `docs/HUMAN_TODO.md`

## Owns

- `tools/ads/live-meta.mjs`, `tools/ads/live/meta/*.mjs`
- `tools/test/ads-live-meta.test.ts`

## Settled

- `--cap <amount>` at most 100.00 in the account's currency, only above what is spent; without it `setAccountCap` never leaves. `--seen-spent`, `--seen-budget` for the units. `cap_restart` only at an account that has spent and never had a limit, else it stays open and says so.
- `cap_below_unit`, only with `--cap` and at an account where nothing was spent yet: a limit below one whole unit is set and read back, then one of a whole unit; `confirmed` when Meta shows the small one, `differs` when it shows none. Without such an account it stays open and the tool says so.
- `--record bid_unit=confirmed` (or `=differs`) writes one point and its day and sends nothing; it never writes `everPassed`. `bid_unit` is printed as "costs money, not part of this check".
- `dsa_defaults` puts the former names back; when both were empty our own company's name stays and is printed. `--only form_status` by name only. `page_again` only with `--page`.
- Every test runs against the speaker; the token of the tests is a made-up text and a test proves that it is in no output line. A test that would open a connection fails.

## Done when

- without `--send` it prints the requests with the credentials replaced and sends nothing; each point confirmed; one that differs; a kill half-way, then the tidy-up of the next run
- each forbidden operation is tried and refused: a start of a campaign, a budget or an end day above its own, a cap without the flag, above 100.00 and below what is spent, an account with somebody else's campaign
- the points of Q41.1557, the six of Q41.1549 and `cap_below_unit` each have their question, or the printed reason why not
- `node autobuild/steps/tadf2-checks.mjs tests tools/test/ads-live-meta.test.ts` passes
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `scope TADF2S16` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Points:`

## Out of scope

- Running it with a credential (TADF2-1, TADF2-2). The frame (TADR).

## Review

By an agent that did not see the work: try to make it spend, and try to make it print a token.
