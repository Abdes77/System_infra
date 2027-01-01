# `builder.rollback` with `expectedVersion`: the client's side, from the keeper (31 December 2026)

For TUI02's second pull request (TUI02S16). Fitted by the keeper to dae92ae190 and tested there: 15 passed in `packages/builder/test/versions`.

**When.** The tenant contract gets the field with bundle 18 (pull request 354); before that main is merged here, `tsc` fails at `source.ts`. The staff contract (`tenantConfig.rollback`) gets it from `claude/chain-f-keeper-33`, in the bundle after 19. The staff app draws the same component, so land this only after both are in main.

1. `packages/builder/src/source.ts`: `rollback?(toVersion: number, expectedVersion: number, note?: string): Promise<void>;` and in `tenantSource`:
   ```ts
   async rollback(toVersion, expectedVersion, note) {
     await api.builder.rollback({ toVersion, expectedVersion, ...(note ? { note } : {}) });
   },
   ```
2. `packages/builder/src/store.ts`, after `isConflict`:
   ```ts
   /** Whether the source refused because another version is published by now than the one named. */
   export function isStaleBase(error: unknown): boolean {
     const { data } = (error ?? {}) as { data?: { reason?: unknown } | null };
     return isConflict(error) && data?.reason === 'stale_base';
   }
   ```
3. `VersionsSection.tsx` (the keeper's second form, 18:53 UTC: in the first the notice vanished at once, because the reload moves `baseVersion` and the effect's `setError(null)` wiped it; and it sent the newest version at Confirm, not the one seen when the question was opened):
   ```tsx
   /** The version asked about, and the newest one the list showed when it was asked about. */
   const [choice, setChoice] = useState<number | null>(null);
   const [seen, setSeen] = useState<number | undefined>(undefined);
   /** Whether a rollback was refused because of a newer version: no reading of the list clears it. */
   const [changed, setChanged] = useState(false);
   // choose(), after setChoice(version):
   setSeen(newest);
   setChanged(false);
   // rollback():
   if (!source.rollback || working || seen === undefined) return; // added to the first line's conditions
   await source.rollback(toVersion, seen, note.trim() === '' ? undefined : note.trim());
   // in the catch:
   if (isStaleBase(e)) {
     // Somebody published since the question was opened: theirs stays, and the list is read again.
     choose(null);
     setChanged(true);
     await store.reload();
     await load();
     return;
   }
   await sayRefused(e);
   // drawn above the versions-error paragraph:
   {changed ? (
     <p role="alert" data-slot="versions-changed" className="text-sm text-destructive">
       {t('versions.changed')}
     </p>
   ) : null}
   ```
4. `en.json`, `builder.versions.changed`: "Another version was published meanwhile, so nothing was rolled back. Look at the list before you try again." Then `pnpm i18n:test-language`.
5. `versions.test.tsx`: the two existing expectations become `(2, 3, 'Undo the role')` and `(2, 3, undefined)`, and two new cases. The base must move in them, else the vanishing notice is not seen:
   ```tsx
   function theyPublish(source: ReturnType<typeof memorySource>, versions: Mock) {
     const [newest] = list;
     if (!newest) throw new Error('no version');
     versions.mockResolvedValue([{ ...newest, version: 4, note: 'Theirs' }, ...list]);
     vi.mocked(source.load).mockResolvedValue({ ...source.state(), baseVersion: 4 });
   }

   it('a version published meanwhile stays: nothing is rolled back, and the list shows it', async () => {
     const source = withVersions(memorySource(), list);
     const opened = await openSection('Versions', source);
     view = opened.view;
     const { host } = opened;
     const press = (label: string) =>
       click([...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(label)));
     source.rollback.mockRejectedValueOnce(
       Object.assign(new Error('Conflict'), { code: 'CONFLICT', data: { reason: 'stale_base' } }),
     );
     theyPublish(source, source.versions);
     await click(host.querySelector('[aria-label="Roll back to version 2"]'));
     await press('Confirm');
     await settle();
     expect(source.rollback).toHaveBeenLastCalledWith(2, 3, undefined);
     expect(host.querySelector('[data-slot="versions-changed"]')?.textContent).toBe(
       'Another version was published meanwhile, so nothing was rolled back. Look at the list before you try again.',
     );
     expect(host.querySelector('[data-slot="versions-done"]')).toBeNull();
     expect(host.querySelector('[data-slot="rollback-confirm"]')).toBeNull();
     expect(host.querySelector('[data-slot="version-row"]')?.textContent).toContain('Theirs');
     await click(host.querySelector('[aria-label="Roll back to version 2"]'));
     await press('Confirm');
     await settle();
     expect(source.rollback).toHaveBeenLastCalledWith(2, 4, undefined);
     expect(host.querySelector('[data-slot="versions-done"]')).not.toBeNull();
   });

   it('names the version of the moment the question was opened, though the list moved on', async () => {
     const source = withVersions(memorySource(), list);
     let reload = async () => {};
     const Watched = () => {
       const { store } = useBuilder();
       reload = () => store.reload();
       return <VersionsSection />;
     };
     const sections = defaultSections.map((s) =>
       s.key === 'versions' ? { ...s, Component: Watched } : s,
     );
     const opened = await openSection('Versions', source, undefined, sections);
     view = opened.view;
     const { host } = opened;
     await click(host.querySelector('[aria-label="Roll back to version 2"]'));
     theyPublish(source, source.versions);
     await act(async () => reload());
     await settle();
     expect(host.querySelector('[data-slot="version-row"]')?.textContent).toContain('Theirs');
     await click(
       [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Confirm')),
     );
     await settle();
     expect(source.rollback).toHaveBeenLastCalledWith(2, 3, undefined);
   });
   ```
