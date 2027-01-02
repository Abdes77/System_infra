// @vitest-environment node
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  definePart,
  markdownField,
  PARTS,
  type PartDef,
  type PartRenderInput,
  plainField,
  type Text,
  textField,
} from '../src/index.ts';

type Content = { title: Text; body: Text | null; who: string };

const given = {
  key: 'demo',
  feature: null,
  entitlement: null,
  variants: ['plain'],
  schema: z.strictObject({
    title: textField(120),
    body: markdownField(500).nullable(),
    who: plainField(50),
  }),
  data: [],
  script: null,
  render: ({ content, language, heading, site }: PartRenderInput<Content>) => {
    const Heading = heading === 1 ? 'h1' : 'h2';
    return (
      <section>
        <Heading>{content.title[language]}</Heading>
        <p>{site.legal.companyName}</p>
      </section>
    );
  },
};
const content: Content = { title: { sv: 'T' }, body: { sv: 'B' }, who: 'W' };

describe('definePart', () => {
  it('without `texts`, every text and Markdown field is one', () => {
    const part = definePart<Content>(given);
    expect(part.texts(content)).toEqual([
      { path: 'title', text: content.title, max: 120 },
      { path: 'body', text: content.body, max: 500, markdown: true },
    ]);
    expect(part.texts({ ...content, body: null })).toHaveLength(1);
  });

  it('keeps the `texts` and the `css` of the part', () => {
    const part = definePart<Content>({ ...given, css: '.part-demo{}', texts: () => [] });
    expect(part.texts(content)).toEqual([]);
    expect(part.css).toBe('.part-demo{}');
  });

  it('gives a part the list of parts takes and React renders', () => {
    const list: readonly PartDef<unknown>[] = [definePart<Content>(given)];
    const html = renderToStaticMarkup(
      list[0]?.render({
        content,
        variant: 'plain',
        language: 'sv',
        data: {},
        base: {
          style: 'https://a.example.com/s.css',
          script: 'https://a.example.com/s.js',
          chatScript: null,
          version: null,
          image: (id, width) => `https://a.example.com/${id}/${width}`,
          page: (key) => `https://a.example.com/${key}`,
          own: (path) => `https://a.example.com/_s/${path}`,
          visits: null,
          signup: () => null,
          preview: false,
          footerSlot: null,
        },
        site: {
          name: 'N',
          languages: ['sv'],
          legal: {
            companyName: 'C',
            address: '',
            email: '',
            phone: null,
            registerName: null,
            registerNumber: null,
            vatNumber: null,
            supervisor: null,
          },
          pages: [],
        },
        sectionId: 's1',
        page: { key: 'home' },
        heading: 1,
        firstPicture: false,
      }),
    );
    expect(html).toBe('<section><h1>T</h1><p>C</p></section>');
  });
});

it('PARTS is in the order of the key, each key once', () => {
  const keys = PARTS.map((p) => p.key);
  expect(keys).toEqual([...new Set(keys)].sort());
});
