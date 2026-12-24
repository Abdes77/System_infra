# TIMPFBS05: review

One gap found in the tests, fixed. No fault found in `packages/server/src/kept-files/fetch-link.ts`; it is unchanged.

## Found and changed

1. **Minor, honest tests.** Step 2 of the brief says the parsed form is compared **and called**. The test "judges and calls the parsed form" looked only at the path the server received. The gate parses the address itself, so that path is the same when `fetchLink` passes on the raw text: with `url: q.url` in place of `url: target.href` all 98 tests passed. The test now also asserts the address the gate was given. With the same fault put back, its 3 cases fail; the fault was removed again.
   Changed: `packages/server/test/kept-files/fetch-link.test.ts` (one assertion and its comment).

## Checked, no change needed

- `fetch-link.ts` line by line against the brief's steps 0 to 7 and `docs/design/part-40-settings.md` 4.2: order of the checks, the parse error that is dropped, exact host, prefix rules, the policy of one host, status 200 only, the complete `Record<EgressErrorCode, LinkRefusal>`, the new error without anything of the old one, nothing logged.
- 15 other faults put into `fetch-link.ts` one at a time, then removed: scheme, user name, password, `%2f`, `%5c`, `%2e`, `//`, trailing dot, whole host list in the policy, redirects followed, every 2xx taken as a file, length, control characters, white space, host not normalised. Each made at least one test fail.
- The generator of `KTIMPFB1` with 30 other seeds (15,000 addresses): its table and `fetchLink` agreed on every one, and no refused address reached the gate.
- The trap of `KTIMPFB1`, asked through the gate directly: every look-alike name that is a host of its own arrives there. The trailing-dot forms of the two allowed hosts go to the server of those hosts, which is counted too. `localhost`, IP addresses and the name with two trailing dots cannot arrive, because the gate itself refuses them; for those the proof is the test's assertion that the gate was never called.
- The body "without a stated length" is really sent chunked, without `content-length`.
- Scope: only the two owned files, the step's report and one added line in `docs/DECISIONS.md`. No frozen contract file changed. No copied file, so no `THIRD_PARTY.md` row is due.

## Commands, after the change

- `node autobuild/steps/timpfb-checks.mjs cases green 62 63 78 79 80`, `frozen`, `scope`, and `tests packages/server/test/kept-files/fetch-link.test.ts title=KTIMPFB1:` (98 tests): each exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- No full verify was run: the brief forbids it in this step, for the reviewer too.
