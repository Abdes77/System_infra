import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  dirOf,
  initI18n,
  NAMESPACES,
  renderTestLanguage,
  showLanguageSwitch,
  text,
} from '../src/index.ts';
import type { Catalog } from '../src/test-language.ts';

const load = (n: string) => readFileSync(`packages/i18n/locales/${n}.json`, 'utf8');
const en = JSON.parse(load('en')) as Catalog;
const xb = JSON.parse(load('ar-XB')) as Catalog;

function flat(c: Catalog, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(c)) {
    if (typeof v === 'string') out[prefix + k] = v;
    else Object.assign(out, flat(v, `${prefix}${k}.`));
  }
  return out;
}

describe('catalogs', () => {
  it('has the namespaces', () => {
    expect(Object.keys(en)).toEqual([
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
      'knowledge',
      'limits',
      'offlineQueue',
      'intake',
      'offline',
      'assistantFiles',
      'money',
      'invoicing',
      'views',
      'assistant',
      'inbox',
      'meetings',
      'datasources',
      'imports',
      'staffws',
      'workflowEditor',
      'sharing',
      'channels',
      'notifications',
      'signin',
      'access',
      'portal',
      'portalSettings',
      'modules',
      'audit',
      'members',
      'people',
      'roles',
    ]);
  });
  it('has a text for each refusal of a write on a document, beside `id_taken`', () => {
    const codes = ['document_posted', 'document_parent', 'number_taken', 'period_locked'];
    for (const code of ['id_taken', ...codes, 'system_column']) {
      for (const catalog of [en, xb]) {
        expect(flat(catalog)[`records.list.csv.issue.${code}`]?.trim(), code).toBeTruthy();
      }
    }
  });
  it('ar-XB is up to date (run pnpm i18n:test-language)', () => {
    expect(load('ar-XB')).toBe(renderTestLanguage(en));
  });
  it('every key of en exists in ar-XB, wrapped and changed, placeholders kept', () => {
    const a = flat(en);
    const b = flat(xb);
    for (const [k, v] of Object.entries(a)) {
      const x = b[k];
      expect(x, k).toBeDefined();
      expect(x?.startsWith('⟦') && x.endsWith('⟧')).toBe(true);
      expect(x).not.toBe(v);
      expect(x?.match(/\{\{[^}]*\}\}/g) ?? []).toEqual(v.match(/\{\{[^}]*\}\}/g) ?? []);
    }
  });
});

describe('text and dirOf', () => {
  it('falls back to en, then the first value', () => {
    expect(text({ en: 'a', fr: 'b' }, 'fr')).toBe('b');
    expect(text({ en: 'a', fr: 'b' }, 'de')).toBe('a');
    expect(text({ fr: 'b', de: 'c' }, 'es')).toBe('b');
    expect(text({}, 'en')).toBe('');
  });
  it('directions', () => {
    expect(dirOf('ar-XB')).toBe('rtl');
    expect(dirOf('en')).toBe('ltr');
  });
  it('language switch hidden in production', () => {
    expect(showLanguageSwitch('production')).toBe(false);
    expect(showLanguageSwitch('development')).toBe(true);
  });
});

describe('initI18n', () => {
  it('loads catalogs over HTTP at run time', async () => {
    const urls: string[] = [];
    const i18n = await initI18n({
      loadPath: '/locales/{{lng}}.json',
      lang: 'ar-XB',
      fetcher: async (url) => {
        urls.push(url);
        const name = url.split('/').pop()?.replace('.json', '') ?? '';
        const body = JSON.parse(load(name));
        return { ok: true, json: async () => body };
      },
    });
    expect(urls).toContain('/locales/ar-XB.json');
    expect(i18n.t('greeting', { name: 'Sam' })).toBe('⟦Ĥéļļö, Sam⟧');
    expect(i18n.t('auth:signIn')).toBe(xb.auth && (xb.auth as Catalog).signIn);
  });
  /** A server of catalogs that counts what it is asked; `refused` languages answer an error. */
  const catalogs = (refused: Set<string> = new Set()) => {
    const urls: string[] = [];
    const fetcher = async (url: string) => {
      urls.push(url);
      const name = url.split('/').pop()?.replace('.json', '') ?? '';
      return { ok: !refused.has(name), json: async () => (name === 'en' ? en : xb) };
    };
    return { urls, fetcher };
  };

  it('asks for the file of a language once, also for a namespace that is loaded later', async () => {
    expect(NAMESPACES).not.toContain('knowledge');
    const { urls, fetcher } = catalogs();
    const i18n = await initI18n({ fetcher });
    expect(urls).toEqual(['/locales/en.json']);
    const key = 'knowledge:category.hours';
    expect(i18n.exists(key)).toBe(false);
    await i18n.loadNamespaces('knowledge');
    expect(i18n.t(key)).toBe(flat(en)['knowledge.category.hours']);
    await i18n.changeLanguage('ar-XB');
    // The namespace that was loaded later follows the language.
    expect(i18n.t(key)).toBe(flat(xb)['knowledge.category.hours']);
    await i18n.changeLanguage('en');
    // i18next looks for `ar` as well, the language behind the region; each file once.
    expect(urls).toEqual(['/locales/en.json', '/locales/ar-XB.json', '/locales/ar.json']);
  });
  it('loads the texts of a run with the run: `modules` is in no list of the start', async () => {
    expect(NAMESPACES).not.toContain('modules');
    const { urls, fetcher } = catalogs();
    const i18n = await initI18n({ fetcher });
    expect(i18n.exists('modules:run.preview')).toBe(false);
    await i18n.loadNamespaces('modules');
    expect(i18n.t('modules:run.preview')).toBe(flat(en)['modules.run.preview']);
    expect(urls).toEqual(['/locales/en.json']);
  });
  it('does not keep a failed read: the next one asks again', async () => {
    const refused = new Set(['en']);
    const { urls, fetcher } = catalogs(refused);
    const i18n = await initI18n({ fetcher });
    const failed = urls.length;
    expect(i18n.exists('common:close')).toBe(false);
    refused.clear();
    await i18n.loadNamespaces('knowledge');
    expect(urls).toHaveLength(failed + 1);
    expect(i18n.exists('knowledge:category.hours')).toBe(true);
    await i18n.reloadResources();
    expect(i18n.t('common:close')).toBe(flat(en)['common.close']);
    expect(urls).toHaveLength(failed + 1);
  });
  it('reads the print notices in the singular and plural, and labels stored beside a parent', async () => {
    const i18n = await initI18n({
      loadPath: '/locales/{{lng}}.json',
      lang: 'en',
      fetcher: async () => ({ ok: true, json: async () => en }),
    });
    expect(i18n.t('print:notice.error', { count: 1 })).toBe(
      '1 block could not be printed and was left out.',
    );
    expect(i18n.t('print:notice.error', { count: 2 })).toBe(
      '2 blocks could not be printed and were left out.',
    );
    expect(i18n.t('print:notice.truncated', { count: 1 })).toBe('1 list was cut at its row limit.');
    expect(i18n.t('records:print.document.settings.marginsMm')).toBe('Margins (mm)');
    expect(i18n.t('records:print.document.settings.marginsMm.top')).toBe('Top margin (mm)');
    expect(i18n.t('records:print.lines.settings.columns.align')).toBe('Alignment');
  });
  it('loads the texts of a file that cannot be made ready for the assistant', async () => {
    const i18n = await initI18n({
      loadPath: '/locales/{{lng}}.json',
      lang: 'en',
      fetcher: async () => ({ ok: true, json: async () => en }),
    });
    expect(i18n.t('assistantFiles:error.picture_not_openable')).toBe(
      'This picture cannot be opened here. Send it as JPEG.',
    );
    expect(i18n.t('assistantFiles:error.file_size')).toBe(
      'This file is empty or larger than 25 MB.',
    );
  });
});
