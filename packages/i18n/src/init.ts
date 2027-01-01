import i18next, { type i18n } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { dirOf } from './text.ts';

export const NAMESPACES = [
  'common',
  'auth',
  'shell',
  'records',
  'builder',
  'billing',
  'admin',
  'emails',
  'connectors',
  'calendar',
  'formula',
  'email',
  'device',
  'workflows',
  'print',
  'reports',
  'limits',
  'offlineQueue',
  'intake',
  'offline',
  'assistantFiles',
  'money',
  'invoicing',
  'views',
  'inbox',
  'meetings',
  'datasources',
  'imports',
  'assistant',
  'staffws',
  'workflowEditor',
  'sharing',
  'channels',
  'modules',
  'notifications',
  'signin',
  'access',
] as const;

export type InitOptions = {
  /** URL pattern of the catalogs, e.g. `/locales/{{lng}}.json`. A `<lang>` or `{{lng}}` token is replaced. */
  loadPath?: string;
  lang?: string;
  /** Test hook; defaults to `fetch`. */
  fetcher?: (url: string) => Promise<{ ok: boolean; json(): Promise<unknown> }>;
};

/**
 * Start i18next with catalogs fetched over HTTP at run time: one file per language, which
 * is asked for once and answers every namespace of it, also one that is loaded later.
 */
export async function initI18n(options: InitOptions = {}): Promise<i18n> {
  const loadPath = options.loadPath ?? '/locales/{{lng}}.json';
  const fetcher = options.fetcher ?? ((url: string) => fetch(url));
  /** The catalog file of each language: asked for once and kept; a failed read is not kept. */
  const files = new Map<string, Promise<Record<string, unknown>>>();
  const read = async (language: string): Promise<Record<string, unknown>> => {
    const url = loadPath.replace('{{lng}}', language).replace('<lang>', language);
    const res = await fetcher(url);
    if (!res.ok) throw new Error(`Cannot load ${url}`);
    return ((await res.json()) ?? {}) as Record<string, unknown>;
  };
  const fileOf = (language: string): Promise<Record<string, unknown>> => {
    const kept = files.get(language);
    if (kept) return kept;
    const file = read(language);
    files.set(language, file);
    file.catch(() => files.delete(language));
    return file;
  };
  const instance = i18next.createInstance();
  instance.use(initReactI18next);
  instance.use({
    type: 'backend',
    init() {},
    read(
      language: string,
      namespace: string,
      callback: (err: Error | null, data?: unknown) => void,
    ) {
      fileOf(language)
        .then((all) => callback(null, all[namespace] ?? {}))
        .catch((err: unknown) => callback(err instanceof Error ? err : new Error(String(err))));
    },
  });
  await instance.init({
    lng: options.lang ?? 'en',
    fallbackLng: 'en',
    ns: [...NAMESPACES],
    defaultNS: 'common',
    // One file per language holds every namespace at its top level.
    partialBundledLanguages: true,
    interpolation: { escapeValue: false },
  });
  return instance;
}

/** Switch language and report the direction to apply to the document. */
export async function setLanguage(instance: i18n, lang: string): Promise<'ltr' | 'rtl'> {
  await instance.changeLanguage(lang);
  return dirOf(lang);
}
