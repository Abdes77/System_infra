STATUS: DONE

Documents of track TIMPVH are written. Only lines were added. Every name, member, code and case id in them was looked up in the code or the tests of this tree.

## Done when

- **Sections, rows and lines with the exact headings.** `grep -n` finds `## Add a connector whose host belongs to the customer` in HOWTO (line 523), `## Hosts and clients that belong to a customer (track TIMPVH)` in ARCHITECTURE and THREAT_MODEL, `## Final build, track TIMPVH` in BUILD_REPORT; one row starting `| OAuth client credentials, a client per connection (track TIMPVH) |`; ten `- TIMPVHS09: ` lines; one `**TIMPVH-1**`.
- **Looked up, not copied.** Read `account.ts`, `registry.ts`, `call.ts`, `store.ts`, `oauth/{flow,start,callback,refresh,store,revoke}.ts`, the runner's code map, the refresh job, the test names by case id, and `account-cases.ts`. The six bullets of the reading before S04a were each read against `flow.ts`, `refresh.ts`, `store.ts`, `call.ts` and `run.ts`; none was run. The HOWTO example was run once from a scratch file with `pnpm exec tsx` (feature key replaced by an existing one): `defineConnector` accepted it, `accountHosts` gave `acme.sandbox.my.examplecrm.example`, `policyFor` the one host.
- **No line removed.** `git diff --numstat`: ARCHITECTURE 80 0, BUILD_REPORT 58 0, DECISIONS 10 0, HOWTO 122 0, HUMAN_TODO 1 0, THREAT_MODEL 66 0.
- **Check.** `node tools/verify.mjs --only check`: exit 0 (`verify: ok in 75.4 s`). No full verify, as the gate note says.
- **Nothing under `packages`, `apps`, `tools`, `e2e` changed** (`git status --short`: the six documents; `autobuild/state.json` was modified before this step and is not mine).

## What was added

- `docs/HOWTO.md`: the new section (hosts, what `defineConnector` refuses, `{oauth}`, `client: 'connection'` with the client-id line, `platformSecrets`, `tokenBody`, `defaultLifetimeSeconds`, `sources`, the rule for `build`, an example with a made-up vendor, what the gate guarantees, cases to copy); one sentence after point 6 of "Add a connector with OAuth".
- `docs/ARCHITECTURE.md`: a line after the one about the sealed box in `platform.oauth_states`; the new section at the end (setting to policy, where the host is checked, what drops a token, who sees which value, why platform values have their own pass, the table for a row that no longer fits).
- `docs/THREAT_MODEL.md`: the row after the TOAUS row; the sentence under "The workflow gap, until TIMPVH"; the new section with threats by case id and the known limits.
- `docs/DECISIONS.md`: ten lines at the end of the TIMPVH section.
- `docs/BUILD_REPORT.md`: the track's section, with the readings of TIMPVHS08 and the three corrections of its review.
- `docs/HUMAN_TODO.md`: the line TIMPVH-1, after the TIMPV1 lines.

Seen:
- The head comment of `packages/server/src/connectors/oauth/start.ts` ("its tokens to no other connection than the one they started from, whatever the state row's own `connection_id` says") holds only while the second box is there.
- The comment at `targetFits` in `oauth/callback.ts` says the connector is not compared for a state without the second box; the connection is not compared either. No code was changed.
- `autobuild/reviews/TIMPVH-fable-review.md`, "After the repairs", also describes a repair of F1 that no test of `main` would break (the order of the members in the first box). It is not built and no line of this step proposes it.

Deviations:
- The `- TIMPVHS09:` lines stand at the end of the TIMPVH section of `docs/DECISIONS.md`, as the brief orders, not at the end of the file.

Skipped: none (no live check; documents only).

Rule 14: no search made; this step writes no code.
