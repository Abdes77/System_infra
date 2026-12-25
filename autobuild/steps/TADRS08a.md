# TADRS08a · [after TADS, TADM] KAD29 and KAD43: killed, and switched off

Brief to be corrected from TADRS04.

## Outcome

With a kit's wire: a process killed at any point makes nothing twice and loses nothing, and one tenant, a platform or everything can be switched off without a deployment.

## Read

- `autobuild/steps/TADR-common.md`; "TADR: names that differ from the specs"; `C req Q41.1515 Q41.1517 Q41.2205`; the rows KAD29 and KAD43 of A3; `autobuild/specs/TADS/SPEC.md` Q41.1192
- the merged KAD3 in `tools/kpi/ads-server.mjs`, `tools/ads/platform-switch.mjs`; `KB/kad28.mjs`, `KB/run/`; `PS/cases/switching-off.json`

## Owns

- `KB/kad29.mjs`, `KB/kad43.mjs`, `KB/run/*.ts`, `tools/kpi/test/ads-bindings-kills.test.ts`, `PS/sample/**`

## Interfaces and what is settled

- **KAD29**: 200 killed runs. The points are KAD3's; the child that is killed with `SIGKILL` holds the kit's wire and the binding. **The simulated platform and its one speaker live in the parent**: a speaker keeps tasks, events and counts of its platform, so it must outlive the child and be the same for both workers. The child's fake only hands request, `at` and answer over; in a quarter of the runs two workers take the same tenant. Counted: made twice, applied twice, lost; and that every point was hit at least once.
- **KAD43**: 50 tenants. After the commit of the stop 0 raising requests begin and every campaign of ours reads back paused; 60 seconds after the key is off (the set clock, not real time), or at once under the seal, 0 requests; after switching on again 0 sent twice. One tenant is in a billing stage whose features are read-only: its pause leaves too.
- Processes and databases a run started are ended and dropped by it, and only those.
- Real kills need real time: a run may take several minutes; the report gives the seconds of one run and why.

## Done when

- `C start TADRS08a sample-KAD29 sample-KAD29-plant sample-KAD43 sample-KAD43-plant` ends with exit 0 for each; lines and seconds in the report
- the planted faults: `answer_not_stored` (KAD29: the next step begins before the last answer is kept), `pause_waits_for_read` (KAD43); both are found by `--plant all`, and the gate runs that too
- `C quick tools/kpi/test/ads-bindings-kills.test.ts tools/kpi/test/ads-bindings.test.ts PS/`, `C needs`, `C scope TADRS08a` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Seconds:`

## Out of scope

- KAD30, KAD31 (TADRS08b). KAD3 itself.
