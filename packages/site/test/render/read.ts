// A rendered page read by a parser that is not the renderer's, and a `base` for tests that keeps
// every address it gave out.
import { DomUtils, parseDocument } from 'htmlparser2';
import type { ReactNode } from 'react';
import type { SiteBase } from '../../src/index.ts';

type Document = ReturnType<typeof parseDocument>;
type Parent = Parameters<typeof DomUtils.getElementsByTagName>[1];
export type Element = ReturnType<typeof DomUtils.getElementsByTagName>[number];

export const read = (html: string): Document => parseDocument(html);
export const all = (name: string, root: Parent): Element[] =>
  DomUtils.getElementsByTagName(name, root);
export const byClass = (name: string, root: Parent): Element[] =>
  all('*', root).filter((e) => (e.attribs.class ?? '').split(' ').includes(name));
export function one(name: string, root: Parent): Element {
  const found = all(name, root);
  if (found.length !== 1) throw new Error(`${found.length} elements ${name}`);
  return found[0] as Element;
}
export const words = (element: Element | undefined): string =>
  element ? DomUtils.textContent(element) : '';
export const hrefs = (root: Parent): string[] => all('a', root).map((a) => a.attribs.href ?? '');

export const ORIGIN = 'https://site.example.com';

export function testBase(change: Partial<SiteBase> = {}): SiteBase & { given: Set<string> } {
  const given = new Set<string>(['/_s/site.css', '/_s/site.js']);
  const give = (address: string) => {
    given.add(address);
    return address;
  };
  return {
    given,
    style: '/_s/site.css',
    script: '/_s/site.js',
    chatScript: null,
    version: 'v1',
    image: (id, width) => give(`/_s/image/${id}/${width}`),
    page: (key, language) => give(`${ORIGIN}/${language}/${key}`),
    own: (path) => give(`/_s/${path}`),
    visits: null,
    signup: (ask) =>
      give(`${ORIGIN}/signup${ask ? `/${ask.plan}/${ask.offer ?? '-'}/${ask.seats}` : ''}`),
    preview: false,
    footerSlot: null as ReactNode,
    ...change,
  };
}
