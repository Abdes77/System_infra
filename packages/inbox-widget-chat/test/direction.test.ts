// Which way the chat reads: the page's `dir`, an ancestor's, the language, else left to right.
import { afterEach, describe, expect, it } from 'vitest';
import { directionOf } from '../src/direction.ts';
import { openPage } from './page.ts';

const root = document.documentElement;

/** A script tag inside `body > div`. */
function tag(attributes: { root?: object; body?: object; around?: object } = {}) {
  const give = (element: Element, values: object = {}) => {
    for (const [name, value] of Object.entries(values)) element.setAttribute(name, String(value));
  };
  const around = document.createElement('div');
  const script = document.createElement('script');
  give(root, attributes.root);
  give(document.body, attributes.body);
  give(around, attributes.around);
  around.appendChild(script);
  document.body.appendChild(around);
  return script;
}

afterEach(() => {
  for (const element of [root, document.body]) {
    element.removeAttribute('dir');
    element.removeAttribute('lang');
  }
  document.body.replaceChildren();
});

describe('directionOf', () => {
  it.each([
    ['nothing said', {}, 'ltr'],
    ['the page’s dir', { root: { dir: 'rtl' } }, 'rtl'],
    ['an ancestor’s dir', { around: { dir: 'rtl' } }, 'rtl'],
    ['the nearest dir wins', { root: { dir: 'rtl' }, around: { dir: 'ltr' } }, 'ltr'],
    ['dir before the language', { root: { dir: 'ltr', lang: 'ar' } }, 'ltr'],
    [
      'dir on an ancestor before the page’s language',
      { root: { lang: 'en' }, body: { dir: 'rtl' } },
      'rtl',
    ],
    ['lang="ar"', { root: { lang: 'ar' } }, 'rtl'],
    ['lang="ar-EG"', { root: { lang: 'ar-EG' } }, 'rtl'],
    ['lang="HE"', { root: { lang: 'HE' } }, 'rtl'],
    ['lang="fa-IR"', { root: { lang: 'fa-IR' } }, 'rtl'],
    ['lang="ur"', { root: { lang: 'ur' } }, 'rtl'],
    ['a script that says so', { root: { lang: 'pa-Arab' } }, 'rtl'],
    ['a script that says otherwise', { root: { lang: 'ar-Latn' } }, 'ltr'],
    ['another language', { root: { lang: 'en-IL' } }, 'ltr'],
    ['a language that only starts like one', { root: { lang: 'arn' } }, 'ltr'],
    ['the nearest language wins', { root: { lang: 'ar' }, around: { lang: 'en' } }, 'ltr'],
    ['a wrong dir is as none', { root: { dir: 'sideways', lang: 'ar' } }, 'rtl'],
    ['dir="auto" is as none', { root: { dir: 'rtl' }, around: { dir: 'auto' } }, 'rtl'],
    ['a wrong language', { root: { lang: '!!' } }, 'ltr'],
  ])('%s', (_what, attributes, expected) => {
    expect(directionOf(tag(attributes), root)).toBe(expected);
  });

  it('a tag that left the page: the page’s root counts', () => {
    root.setAttribute('dir', 'rtl');
    expect(directionOf(document.createElement('script'), root)).toBe('rtl');
  });

  it.each([
    ['<html dir="rtl">', 'rtl'],
    ['<html lang="ar-EG">', 'rtl'],
    ['<html lang="en">', 'ltr'],
  ])('the built script on %s: its element carries it', async (html, expected) => {
    const page = await openPage(`<!doctype html>${html}<head></head><body></body></html>`);
    await page.load();
    expect(page.hosts()[0]?.getAttribute('dir')).toBe(expected);
    await page.close();
  });
});
