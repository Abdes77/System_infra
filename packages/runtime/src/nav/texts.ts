// The texts of the shell's entries (autobuild/steps/TUI01A-DESIGN.md section 4). A label key may
// name a namespace of the catalog that the app does not load at its start (`knowledge:page.title`).
// Every place that draws entries reads their texts through this hook.
import type { MeShell } from '@erp/api-contract';
import { useTranslation } from '@erp/i18n';
import { useCallback, useMemo } from 'react';

/** What has a text: an entry by its label, a small number by its words. */
export type ShellText = { labelKey: string } | { textKey: string };

export interface ShellTexts {
  t: (key: string, options?: { count?: number; lng?: string }) => string;
  /** Whether the text is there. An entry whose text is not is left out, never drawn as its key. */
  ready: (text: ShellText) => boolean;
}

const keyOf = (text: ShellText): string => ('labelKey' in text ? text.labelKey : text.textKey);

/** The namespaces of the texts of an answer, and the shell's own. */
function namespacesOf(shell: MeShell | undefined): string[] {
  const texts: ShellText[] = shell
    ? [...shell.menu, ...shell.user, ...shell.settings, ...shell.numbers]
    : [];
  return [
    ...new Set(['shell', ...texts.map((text) => keyOf(text).split(':')[0] as string)]),
  ].sort();
}

/**
 * Loads the namespaces `shell` names that are missing, also after a change of language, and draws
 * again once they are there. The catalog file of a language is kept by `@erp/i18n`, so this asks
 * the server for nothing.
 */
export function useShellTexts(shell: MeShell | undefined): ShellTexts {
  const namespaces = useMemo(() => namespacesOf(shell), [shell]);
  // Without suspense: the shell stays drawn while a text of one entry is loaded.
  const { t: translate, i18n } = useTranslation(namespaces, { useSuspense: false });
  // `translate` is another function once a namespace is loaded or the language has changed.
  const t = useCallback<ShellTexts['t']>(
    (key, options) => translate(key, { ...options }),
    [translate],
  );
  const ready = useCallback(
    // With a count, so that a text with plural forms only is found as well.
    (text: ShellText) => i18n.exists(keyOf(text), { count: 2 }),
    [translate, i18n],
  );
  return { t, ready };
}
