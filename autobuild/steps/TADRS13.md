# TADRS13 · [after TADS] The live frame with the sign-in, and how to use it all

Brief to be corrected from TADRS04.

## Outcome

`tools/ads/live/run.mjs` can sign in and send through the gate, proven against the sample and a local server only; and two chapters of `docs/HOWTO.md` tell the author of a binding what to write, in order, and staff how a live check is run.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1511 Q41.2206 Q41.2207 Q41.1512`
- `tools/ads/live/*.mjs`, `tools/test/ads-live-run.test.ts`; `tools/ads/manager-sign-in.mjs` (steps 2 and 3: the platform's sign-in and the exchange of the code) and its test; the gate as `packages/server/src/advertising/transport/connected.ts` calls it (`exchange`); `PS/{kit,sample}`; the reports' `Add a KPI:` (TADRS07a) and `Provides:` of TADRS02c, 02d, 05b, 06b, 06c

## Owns

- `tools/ads/live/*.mjs`, `tools/ads/manager-sign-in.mjs` (an export of what is there, no change of what it does), `tools/test/ads-live-run.test.ts`, `tools/test/ads-live-toy.mjs`
- `docs/HOWTO.md`

## Settled

- The token comes from the code of `manager-sign-in.mjs`, given to the frame by a function, and stays in that process. The tool's own command, its texts and its test do not change.
- `send` goes through the gate of `@erp/egress` with the platform's hosts and the placeholders filled in the last moment, as the door does it; nothing else in the tool opens a connection; the check `egress-only` covers it.
- It opens no database: a test runs it with every database variable pointing nowhere.
- `Q41.1511`: the same `nextStep`, wire and hosts as the server; so the frame takes the entry of `BINDINGS`, runs **`withPlaces(entry).nextStep`** (which exists also for a binding that relies on `defaultStep`), and adds only `points`, `extraFlags` and the speaker.
- **HOWTO, "Add a platform binding"**: the files in order (`live.json`, `raising.ts`, the binding, `isUsPlace`, the entry in `P/index.ts`, `kit.ts` with the speaker, the table of names (`withContractNames`), the lists and the rules, probes (`given`) for every operation whose fixtures hold no amount, day or second page, `unread` with its reasons, the fixtures' markers, faults, cases of its own, KPIs of its own, the row in `CAP/defaults.ts`), the commands in order, what each failing gate means, what is never edited, and where the merged names stand.
  **"Run a live check and commit its result"**: who, with which account, the commands without and with `--send`, `--record`, what the output means, the commit, and what the alert `ads_money_unconfirmed` wants.

## Done when

- the whole tool runs against the sample: a sign-in at the local stand-in of `packages/server/test/connectors/ads-fake.ts`, then every case of `PS/cases/live.json` as in TADRS03; no request leaves the machine; no form of the token in output, files or the list of processes
- `docs/HOWTO.md` only gained lines; every path and command in the two chapters exists (a small test or the report shows how it was checked)
- `C quick tools/test/ads-live-run.test.ts tools/test/ads-manager-sign-in.test.ts PS/`, `C needs`, `C scope TADRS13` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `For the screens:`

## Out of scope

- Running it against a platform: never in this track. `docs/RUNBOOK.md` (TADRS18).
