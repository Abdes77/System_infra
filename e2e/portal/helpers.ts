// Helpers of the portal's browser tests (`pnpm test:portal`); the rules are in e2e/README.md.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { call } from '../helpers';

/** The host of a company's portal: `<company>.portal.localhost:3002`. */
export function portalHost(company: string): string {
  return `${company}.${process.env.PORTAL_DOMAIN || 'portal.localhost:3002'}`;
}

/** Calls a procedure of the portal's API (`portal.me`) from the browser, with its cookies. */
export function portalCall(
  page: Page,
  company: string,
  procedure: string,
  input: unknown = {},
): ReturnType<typeof call> {
  return call(page, portalHost(company), procedure, input);
}

// ---------- catalog keys ----------

type Texts = { [key: string]: string | Texts };

/**
 * What a page shows when a text of the catalog is missing, or was asked for before its namespace was
 * there: the key as the code names it, with the namespace or without, and without the ending of a
 * plural. A key that is also a text (`name`, `none`, `roles`) says nothing about the page and is
 * left out.
 */
function catalogKeys(): Set<string> {
  const file = join(import.meta.dirname, '../../packages/i18n/locales/en.json');
  const keys = new Set<string>();
  const texts = new Set<string>();
  const walk = (namespace: string, path: string, entries: Texts) => {
    for (const [name, value] of Object.entries(entries)) {
      const key = path ? `${path}.${name}` : name;
      if (typeof value !== 'string') {
        walk(namespace, key, value);
        continue;
      }
      texts.add(value);
      for (const k of [key, key.replace(/_(?:zero|one|two|few|many|other)$/, '')]) {
        keys.add(k).add(`${namespace}:${k}`).add(`${namespace}.${k}`);
      }
    }
  };
  const catalog = JSON.parse(readFileSync(file, 'utf8')) as Record<string, Texts>;
  for (const [namespace, entries] of Object.entries(catalog)) walk(namespace, '', entries);
  for (const text of texts) keys.delete(text);
  return keys;
}

let known: Set<string> | undefined;

/**
 * Fails when a text of the page is a catalog key: its title, a piece of text, also one that only a
 * screen reader says, or a label, hint or placeholder. It reads the page as it is now, so a test
 * first waits for what the page should say.
 */
export async function noRawKeys(page: Page): Promise<void> {
  known ??= catalogKeys();
  const shown = await page.evaluate(() => {
    const out = [document.title];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement?.closest('script, style')) {
        out.push(walker.currentNode.nodeValue ?? '');
      }
    }
    for (const name of ['aria-label', 'aria-description', 'alt', 'title', 'placeholder']) {
      for (const element of document.querySelectorAll(`[${name}]`)) {
        out.push(element.getAttribute(name) ?? '');
      }
    }
    return out.map((text) => text.trim()).filter(Boolean);
  });
  expect(shown, 'the page shows nothing').not.toEqual([]);
  const raw = shown.filter((text) => known?.has(text));
  expect(raw, 'catalog keys on the page in place of texts').toEqual([]);
}

// ---------- what a test sent and said ----------

/** Everything the browser asked for and wrote to its console, in the order it happened. */
export interface Watched {
  /** The address of every request, those of the page itself and of its files too. */
  addresses: string[];
  /** The `Referer` of every request that has one. */
  referers: string[];
  /** Every line of the console and every error nobody caught. */
  lines: string[];
}

/** Collects from now on, for every tab of the test: call it before the first `goto`. */
export function watch(page: Page): Watched {
  const seen: Watched = { addresses: [], referers: [], lines: [] };
  const context = page.context();
  context.on('request', (request) => {
    seen.addresses.push(request.url());
    const { referer } = request.headers();
    if (referer) seen.referers.push(referer);
  });
  context.on('console', (message) => seen.lines.push(message.text()));
  context.on('weberror', (error) => {
    const thrown = error.error();
    // What is thrown without being an Error (`Promise.reject('text')`) has an empty stack.
    seen.lines.push(thrown.stack || thrown.message);
  });
  return seen;
}
