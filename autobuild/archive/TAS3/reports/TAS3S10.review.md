# TAS3S10 review: Documents

I did not see the work. I read each statement of the new text against the code. Five problems found, all in the text and all repaired. No code, test or frozen contract file changed.

## Problems found

| # | Severity | Problem | Repair |
| --- | --- | --- | --- |
| 1 | medium (promises more than the code does) | `docs/HOWTO.md`, "Store a file of a new kind", point 4, said that only the person who spoke may **know of** a `voice_recording`. Administrators and platform staff see in the audit log that somebody was recorded, as the ARCHITECTURE section itself says. | "which only the person who spoke may list and remove". |
| 2 | medium (what is kept, how long) | The texts gave 30 days without a limit. Schedules are queued for active workspaces only (`packages/jobs/src/schedules.ts`, `tenantsOf`) and `runJob` skips a closed one, so in a closed workspace the sweep does not run and recordings stay past their day. | One sentence in `docs/ARCHITECTURE.md`; a clause in 12.TAS3-2 of `docs/HUMAN_TODO.md`, because the privacy notice is written from it. |
| 3 | medium (what is kept) | Nothing told the owner that keeping needs the file storage of items 2.11 and 2.12. Without an object store nothing is kept (`no_store`), while the switch and `keeping` still say that it is on. | Said in the ARCHITECTURE section and in 12.TAS3-1. |
| 4 | low | "Removing: the object first, then the rows" read as if both rows went. The `voice_recordings` row is deleted; the `file_objects` row gets `deleted_at` and stays. Also, `kept: false` was given as certain: when the last commit itself passes the 4 s, the recording is listed all the same (decision of TAS3S05). | Both said in the ARCHITECTURE section. |
| 5 | low | "Replace the voice provider" left out `tools/dev/stack.mjs`, which empties the provider's variables. With a new provider's key in the shell, a local stack and the browser suites would have called it. | Added to step 1. |

## Checked and right

- **Limits:** 1,500,000 bytes, 120 and 121 s, 50,000 bytes a second, 1,500 and 10,000 characters, 50 names of at most 60 characters, 20 s and 10 s, 4 s, 200 a run, one hour, 90 days, 1,800 s; the recorder's 120 s, 1,400,000 bytes and 32 kbit/s.
- **Codes and order:** the codes of the four procedures; the order of counting (month, day, `voice_requests`, provider, usage); the order of writing and removing; when the stand-in answers and when `config`.
- **Who sees what:** the switch (`settings.module` and `customize`), the list, support session and preview, the audit log for administrators and staff.
- **Restore, export, headers:** the replay hook, the restore kind `keep`, both sweep rules, the rows the staff export leaves out, the headers of the three apps.
- **The provider:** what is sent, and the two source pages with their date in `docs/design/part-46.md` D11.
- **Readings:** each row of the BUILD_REPORT table against `autobuild/reports/TAS3S09.md`, and the five findings in `docs/security/findings.json`. What was not tried live is named as such.
- **Owner's list:** `docs/ACCOUNTS.md` has no speech account, so nothing is asked twice.

I did not check the builder's report line about Q46.144 of TAS7's spec on `origin/main`.

## Commands

- `node tools/verify.mjs --only check`: exit 0. `node tools/checks/owner-docs.mjs`: exit 0.
- `pnpm settings:docs`: exit 0, `docs/SETTINGS.md` unchanged.
- The plan's heading check and its check of the closed paths: exit 0.
- `git status --short` before this report: `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/HUMAN_TODO.md`, and `autobuild/state.json`, which was modified before I began and is the orchestrator's.
- No full `pnpm verify`: the brief says so for this step.
