# TPO1S08 · Reuse of an advertising sign-in, and taking away

## Outcome

A company with an advertising sign-in that suffices uses it for posting too; when a sign-in goes, its channels stop in the same change; taking a channel away
never takes away a sign-in that something else uses.

## Read

- autobuild/SPEC.md Q58.105, Q58.108; docs/design/part-58.md 7.3 (Reuse, Taking away, Removing an advertising connection)
- packages/server/src/connectors/store.ts lines 490 to 680; connectors/oauth/revoke.ts; connectors/oauth/store.ts lines 390 to 444 (`markRefreshFailed`); packages/server/src/procedures/connections.ts lines 95 to 105; connectors/uses.ts
- packages/server/src/posts/channels/*.ts

## Owns

- packages/server/src/connectors/down.ts (new) and its calls in connectors/store.ts and connectors/oauth/store.ts; connectors/oauth/revoke.ts; procedures/connections.ts (`remove`)
- packages/server/src/posts/channels/{reuse,remove,down}.ts and `pause` in set.ts; packages/server/test/posts/{reuse,remove}.test.ts, packages/server/test/connectors/connection-down.test.ts

## Do not change

- Existing tests of connections, OAuth and advertising. `connectors/` imports nothing of `posts/`.

## What to build

- **`connectors/down.ts`**: a list `onConnectionDown(fn(tx, { connectionId, why }))`, called **inside the change** that removes a connection, disables it or marks its renewal as
  refused, after the connection's own rows (lock order: connection, `integration_oauth`, channel). A hook that throws fails the change.
- **`channelDown(tx, channelId, to, reason)`** in `channels/down.ts` is the one place where a channel leaves `active`: `update … where status = 'active' returning`; only who turned it
  calls the list `onChannelDown` (TPO6 puts the route of the comments there) and writes the audit row. Posting registers it with `onConnectionDown`: `sign_in_again`. `pause` goes through it.
- **`usableConnections(tenant, network)`**: for Facebook and Instagram a `meta_ads` connection. **The network is asked** (`wire.granted` with that token); the stored `scopes`
  prove nothing (Meta's are empty). Every permission of design 3.1 is needed; missing, declined, unreadable or empty means not offered. Nothing is copied from one box
  to another. A channel on it works only while `advertising.meta` is on; the list then says `feature_off`.
- **`remove({ channelId, rev })`** and `removePreview`: the channel becomes `removed`. **Only a connection of a posting connector is ever deleted or revoked**, decided by
  its connector, and only when no other channel uses it, under `for update` of the connection: a reused advertising connection stays exactly as it is (DECISIONS line). Removing
  twice answers the same. `removePreview` has places for the numbers TPO2 and TPO6 fill.
- **Revoking**: only when this tenant has no other connection of the same vendor (a table over connectors: `google_ads`, `google_calendar`, `google_business` are one; disabled ones
  count). Else the answer names the vendor's page where a person ends it. Asked before the change, no transaction open; it never decides the removal.
- **`connections.remove` gets the same rule**: today it always revokes, and Google's revoke ends every permission the person gave our project, so removing `google_ads` would
  kill `google_business`. First prove it with a pretended vendor whose `/revoke` ends all tokens of the person; for a tenant with one connection nothing changes. The spec names
  only channels here (DECISIONS line). `connectionUses` says beforehand that channels use it.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S08.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S08.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S08.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S08: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Look for a way in which a connection dies and its channel stays `active`, and one in which advertising loses a sign-in. The same person signed in at two companies: a revoke in one may end the other's; design 7.3 looks at one tenant only. Write down whether the test shows it, as an open finding for the owner of the design.
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S08.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.

## Done when

- each way a connection goes (removed, disabled, renewal refused by the job and by a call): one change, the channel `sign_in_again`, `onChannelDown` once per channel, B untouched; with a hook that throws the connection is still there
- the only channel on a reused `meta_ads` removed: connection, box, `integration_oauth` unchanged, `sendWire` still answers; two channels, one removed: the secrets stay
- `remove` of the last and `add` of a second channel at once, 50 times: never an active channel without a connection
- stored scopes full but one missing at the network: not offered; stored empty and all there: offered; the network answers 500: not offered
- `google_business` beside each of `google_ads`, `google_calendar`, a second and a disabled one: 0 requests to `/revoke`; alone: 1

## Out of scope

- Notices and the check (TPO1S09).
