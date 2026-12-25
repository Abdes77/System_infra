// The entry "My files" of the user menu. In the shell's first load: it imports nothing.

/** The features of the entry, one of which is enough to show it. */
export const OUTPUTS_ENTRY_FEATURES: readonly string[] = ['print.templates', 'reports.export'];

/** The user menu's item "My files", or none when neither feature is on. */
export function outputsEntry(
  me: { features: readonly string[] },
  t: (key: string) => string,
  open: () => unknown,
): { key: string; label: string; onSelect: () => unknown }[] {
  if (!OUTPUTS_ENTRY_FEATURES.some((feature) => me.features.includes(feature))) return [];
  return [{ key: 'outputs', label: t('print:myFiles'), onSelect: open }];
}
