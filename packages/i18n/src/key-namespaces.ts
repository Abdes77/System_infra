// Labels that arrive with data (a setting's `labelKey`, `helpKey`) may name a namespace that is not
// loaded at the start (`NAMESPACES`): the page that shows them loads those, and no other page does.
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

/** The namespaces of every catalog key (`ns:key`, in a member named `...Key`) inside `value`. */
export function namespacesOf(value: unknown): string[] {
  const found = new Set<string>();
  const walk = (part: unknown, name: string): void => {
    if (typeof part === 'string') {
      const namespace = /Key$/.test(name) ? /^(\w+):/.exec(part)?.[1] : undefined;
      if (namespace) found.add(namespace);
    } else if (part && typeof part === 'object') {
      for (const [key, inner] of Object.entries(part)) walk(inner, key);
    }
  };
  walk(value, '');
  return [...found];
}

/** Loads the namespaces the keys in `value` name; true when their texts can be shown. */
export function useNamespacesOf(value: unknown): boolean {
  const names = useMemo(() => ['common', ...namespacesOf(value)], [value]);
  return useTranslation(names, { useSuspense: false }).ready;
}
