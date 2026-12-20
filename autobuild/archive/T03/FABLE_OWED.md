# Fable reviews owed by track T03

Owner rule of 9 December 2026 (autobuild/CHAIN.md, "Fable reviews wait for the owner"): no agent
runs on fable; each review the plan gave to fable ran on opus at high, by an agent that did not see
the work. One line per such review: step, what Fable was to do, the commits. Open until the owner
says the Fable pass may run.

- [ ] T03S11: independent review (design §5: online steps run as migrator, system writes, links backfill) — commits 61650174..6afcdbd0
- [ ] T03S13: independent review (integrate record store: isolation attack cases 1,2,3,5,7,8,10 and seams; design §5 checklist) — commits a3e40381..0152d40a
- [ ] T03S14: independent review (object store and scan adapters, signed links, local stand-in upload route and body limit) — commits 3c3c7c93..e1ae6eb1
- [ ] T03S15: independent review (upload procedures uploadStart/uploadComplete/pending, type detector, per-user upload limit; new path for bytes into a tenant) — commits bf071840..d22ba21b
- [ ] T03S16: independent review (files.scan job and daily files.sweep: system writes on file rows, byte removal, re-queue of pending scans) — commits 6596c872..38f96336
- [ ] T03S17: independent review (attachments claimed/detached by the record store, files.info/files.download through the record, permissions.md §5.3, CSV file names) — commits f6d863ed..9ccfab24
- [ ] T03S18: independent review (logos in the object store, public GET /api/files/:id via readFile, files:move-logos across tenants) — commits 2a075df0..ccca3cf5
- [ ] T03S20: independent review (staff export of object-stored files and tenant deletion removing objects; cross-tenant and data-loss paths in a staff package) — commits dfe58070..3d1df764
- [ ] T03S21: independent review (integrate files: 11 file attack cases, 216 file matrix rows, attachedFiles/fileForDownload moved into the record store, NOT_FOUND for unreadable type, threat model rows) — commits dfb7bd98..cdc011f5
