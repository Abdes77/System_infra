// The wall around made HTML and around what a report page says (step TUI10S18, QU10.16):
// - a seeded corpus of made and broken HTML (../document/grammar.ts) through `DocumentFrame`: what is
//   drawn holds no address, no handler and no element our builders do not write, by an oracle that
//   does not know `allow.ts`. Chromium reads the same seeds in e2e/print/document-frame.spec.ts;
// - the policy of the app and the one of the frame together; a record's text stays text, whatever it
//   says; no other source of the product draws HTML that came from an answer;
// - a report page of a member from whom every kind of field is hidden: the page and its errors hold no
//   trace of it, with the configuration the server gives and with one that forgot to leave it out.
// The files, their rights and the content of the reports are proven in
// packages/server/test/print/hardening.test.ts, what is lost on the way in packages/runtime/test.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { BlockNode } from '@erp/config';
import { buildEmail } from '@erp/print/email';
import { buildDocument } from '@erp/print/html';
import * as fc from 'fast-check';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { D, DEAL, OPEN, REPORT_TYPES, WON } from '../../../print/test/report/fixtures.ts';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  type RecordsState,
  registerStandardBlocks,
} from '../../src';
import { drawable, FRAME_POLICY, isAllowed } from '../../src/document/allow.ts';
import { DocumentFrame } from '../../src/document/DocumentFrame.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { EVIL } from '../document/corpus.ts';
import { anyDocument, ownDocument, SEED, traces } from '../document/grammar.ts';
import { failed, node, type ReportOptions, ready, reportRuntime } from '../report/helpers.tsx';

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
});
const parsed = (text: string) => new DOMParser().parseFromString(text, 'text/html');

describe('the preview draws nothing it does not know', () => {
  const framed = async (html: string): Promise<string | null> => {
    await view.render(<DocumentFrame html={html} title="Document" widthPx={600} heightPx={800} />);
    const frame = view.host.querySelector('iframe');
    if (!frame) return null;
    // Whatever is drawn is shut in.
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(frame.hasAttribute('src')).toBe(false);
    return frame.getAttribute('srcdoc');
  };

  it('of 1,000 made and broken documents what is drawn holds no trace, and the rest leaves none', async () => {
    let drawn = 0;
    let refused = 0;
    await fc.assert(
      fc.asyncProperty(anyDocument, async (html) => {
        const text = await framed(html);
        if (text === null) {
          refused += 1;
          // The error text alone: nothing of the document stands beside it.
          expect(view.host.querySelectorAll('*')).toHaveLength(1);
          expect(view.host.querySelector('[role="alert"]')).not.toBeNull();
          return;
        }
        drawn += 1;
        expect(text.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"')).toBe(
          true,
        );
        expect(traces(parsed(text))).toEqual([]);
      }),
      { seed: SEED, numRuns: 1_000 },
    );
    // Both happen often, else the run says nothing.
    expect(drawn).toBeGreaterThan(200);
    expect(refused).toBeGreaterThan(200);
  }, 60_000);

  it('draws every document that is made as our builders make them', async () => {
    await fc.assert(
      fc.asyncProperty(ownDocument, async (html) => {
        expect(await framed(html)).not.toBeNull();
      }),
      { seed: SEED, numRuns: 200 },
    );
  }, 60_000);

  it('the oracle finds what it looks for', () => {
    for (const bad of [
      '<a>x</a>',
      '<p onclick="x">x</p>',
      `<img src="${EVIL}">`,
      `<p style="background: \\75rl(${EVIL})">x</p>`,
      `<style>@import "${EVIL}";</style>`,
      '<!-- x -->',
      '<svg><use href="#x"></use></svg>',
    ]) {
      expect(traces(parsed(bad)), bad).not.toEqual([]);
    }
  });

  it('takes no policy and no address of the document itself', () => {
    const head = (meta: string) => `<!doctype html><html><head>${meta}</head><body></body></html>`;
    const policy = (content: string) =>
      `<meta http-equiv="Content-Security-Policy" content="${content}">`;
    const own = buildDocument({
      body: { kind: 'stack', children: [] },
      paper: {
        size: 'A4',
        orientation: 'portrait',
        marginsMm: { top: 9, end: 9, bottom: 9, start: 9 },
      },
      lang: 'en',
      title: '',
    }).html;
    expect(drawable(own)).not.toBeNull();
    for (const bad of [
      policy('default-src *'),
      policy(`default-src 'none'; report-uri ${EVIL}`),
      policy("default-src 'none'; report-uri /api"),
      `<meta name="viewport" content="${EVIL}">`,
      `<style>p { background: ${EVIL} }</style>`,
    ]) {
      expect(drawable(head(bad)), bad).toBeNull();
    }
  });

  it('reads a very long text to its end: what stands there is found', () => {
    const long = (end: string) =>
      `<!doctype html><html><head></head><body><p>${'&lt;long&gt; ('.repeat(30_000)}</p>${end}</body></html>`;
    expect(isAllowed(long('<p>the end</p>'))).toBe(true);
    expect(isAllowed(long(`<img src="${EVIL}">`))).toBe(false);
    expect(isAllowed(long('<p onclick="x">the end</p>'))).toBe(false);
  });
});

describe('the policies of the app and of the frame', () => {
  const directives = (policy: string) =>
    new Map(
      policy.split(';').map((part) => {
        const [name = '', ...values] = part.trim().split(/\s+/);
        return [name, values.join(' ')] as const;
      }),
    );
  const { headers } = JSON.parse(readFileSync('apps/client/vercel.json', 'utf8')) as {
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };
  const app = directives(
    headers
      .find((rule) => rule.source === '/(.*)')
      ?.headers.find((header) => header.key === 'Content-Security-Policy')?.value ?? '',
  );
  const frame = directives(FRAME_POLICY);

  it('leave a document that got past the wall no script, no address, no form and no frame', () => {
    expect(Object.fromEntries(frame)).toEqual({
      'default-src': "'none'",
      'img-src': 'data:',
      'style-src': "'unsafe-inline'",
      'font-src': 'data:',
      'form-action': "'none'",
      'base-uri': "'none'",
    });
    // A document in `srcdoc` has the policy of the page too, so this holds without the frame's own.
    expect(app.get('default-src')).toBe("'self'");
    expect(app.get('script-src')).toBe("'self'");
    expect(app.get('object-src')).toBe("'none'");
    expect(app.get('base-uri')).toBe("'none'");
    for (const [name, value] of app) {
      expect(value, name).not.toMatch(/\*|https?:|unsafe-eval/);
      if (name !== 'style-src') expect(value, name).not.toContain('unsafe-inline');
    }
    // What would open the page to made HTML in general: no other frames, and none around it.
    for (const name of ['frame-src', 'child-src']) expect(app.has(name), name).toBe(false);
    expect(app.get('frame-ancestors')).toBe("'none'");
  });
});

describe('the text of a record', () => {
  const TEXTS = [
    '</iframe><script>alert(1)</script>',
    '</title></style></head><body onload=alert(1)>',
    '"><img src=x onerror=alert(1)>',
    '{= amount * 2 }',
    '{{ secret }} <%= secret %>',
    '\u202eexe.fdp\u202c \u2066x\u2069 \u200f',
    '<span class="pageNumber"></span>',
    '<body tabindex="0">',
    '&lt;b&gt;',
  ];
  it.each(TEXTS)('stands in the frame as it was written: %j', async (text) => {
    const body = { kind: 'field' as const, label: 'Note', value: text };
    const paper = {
      size: 'A4' as const,
      orientation: 'portrait' as const,
      marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
    };
    const doc = buildDocument({ body, header: body, paper, lang: 'en', title: text });
    for (const html of [doc.html, doc.headerHtml ?? '', buildEmail({ body, lang: 'en' }).html]) {
      await view.render(<DocumentFrame html={html} title={text} widthPx={600} heightPx={800} />);
      const drawn = parsed(view.host.querySelector('iframe')?.getAttribute('srcdoc') ?? '');
      expect(traces(drawn)).toEqual([]);
      expect(drawn.body.textContent).toContain(text);
      expect(drawn.body.getAttributeNames()).not.toContain('onload');
      // As the name of the frame it is an attribute, and no element of the page.
      expect(view.host.querySelector('iframe')?.title).toBe(text);
      expect(view.host.querySelectorAll('*')).toHaveLength(1);
    }
  });
});

describe('the sources of the product', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : files(path);
      return /\.(ts|tsx|js|mjs)$/.test(entry.name) ? [path] : [];
    });
  /** Comments say these words too: only the code counts. */
  const code = (path: string) =>
    readFileSync(path, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1');

  it('draw HTML from an answer in `DocumentFrame` alone', () => {
    const roots = [
      'packages/blocks/src',
      'packages/builder/src',
      'packages/runtime/src',
      'packages/ui/src',
      'apps/client/src',
    ];
    const all = roots.flatMap(files);
    expect(all.length).toBeGreaterThan(500);
    const drawing =
      /srcdoc|dangerouslySetInnerHTML|(inner|outer)HTML|insertAdjacentHTML|setHTML|createContextualFragment|document\.write|<(iframe|object|embed)\s|createElement\(\s*['"](iframe|object|embed|script)/i;
    const found = all.filter((path) => drawing.test(code(path))).map((path) => relative('.', path));
    expect(found).toEqual(['packages/blocks/src/document/DocumentFrame.tsx']);
    const frame = code('packages/blocks/src/document/DocumentFrame.tsx');
    expect(frame.match(/srcDoc=\{[^}]*\}/g)).toEqual(['srcDoc={text}']);
    expect(frame).toMatch(/const text = useMemo\(\(\) => drawable\(html, scrolls\)/);
  });
});

describe('a report page of a member from whom fields are hidden', () => {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const TYPES = ['table', 'list', 'pivot', 'chart', 'compare', 'params'].map((t) => `report.${t}`);
  beforeAll(async () => {
    await import('@erp/print/report');
    for (const type of TYPES) await registry.get(type)?.component();
  });
  /** Who sees the field: with it every block below stands on the page. */
  const SEEN = REPORT_TYPES.map((type) =>
    type.id === DEAL
      ? {
          ...type,
          fields: [
            ...type.fields,
            {
              ...(type.fields[0] as (typeof type.fields)[number]),
              id: D.margin,
              key: 'd_margin',
              name: { en: 'Margin' },
            },
          ],
        }
      : type,
  );
  /** The id, the name and the values of the field the person does not see (not in their type). */
  const TRACES = [D.margin, 'Margin', 'margin', '987654'];
  const count = { key: 'n', fn: 'count' };
  const sum = { key: 'm', fn: 'sum', field: D.margin };
  const byStage = { typeId: DEAL, groupBy: { field: D.stage } };
  const range = { fieldId: D.margin, fromVar: 'from', toVar: 'to' };
  const filter = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: D.margin } } } };
  const measure = { fn: 'count' };
  const title = { en: 'Margin' };
  const compare = {
    typeId: DEAL,
    dateFieldId: D.closed,
    fromVar: 'from',
    toVar: 'to',
    compareWith: 'previousPeriod',
    measure,
  };
  const hidden: Record<string, [type: string, settings: Record<string, unknown>]> = {
    'a measure': ['report.table', { ...byStage, measures: [count, sum] }],
    'a calculated column over it': [
      'report.table',
      {
        ...byStage,
        measures: [count, sum],
        calculated: [{ key: 'c', label: title, formula: 'm / n', format: 'number' }],
      },
    ],
    'a grouping': [
      'report.table',
      { typeId: DEAL, groupBy: { field: D.margin }, measures: [count] },
    ],
    'a second grouping': [
      'report.table',
      { ...byStage, thenBy: { field: D.margin }, measures: [count] },
    ],
    'the range of a table': ['report.table', { ...byStage, range, measures: [count] }],
    'the filter of a table': ['report.table', { ...byStage, filter, measures: [count] }],
    'the sort of a list': [
      'report.list',
      { typeId: DEAL, columns: [D.name], sort: [{ field: D.margin, dir: 'asc' }] },
    ],
    'the column of a list': ['report.list', { typeId: DEAL, columns: [D.margin] }],
    'the range of a list': ['report.list', { typeId: DEAL, columns: [D.name], range }],
    'the rows of a cross table': [
      'report.pivot',
      { typeId: DEAL, rows: { field: D.margin }, columns: { field: D.stage }, measure },
    ],
    'the measure of a cross table': [
      'report.pivot',
      {
        typeId: DEAL,
        rows: { field: D.stage },
        columns: { field: D.won },
        measure: { fn: 'sum', field: D.margin },
      },
    ],
    'the series of a chart': [
      'report.chart',
      { ...byStage, seriesBy: { field: D.margin }, measure, kind: 'bar' },
    ],
    'the measure of a chart': [
      'report.chart',
      { ...byStage, measure: { fn: 'sum', field: D.margin }, kind: 'pie' },
    ],
    'the measure of a comparison': [
      'report.compare',
      { ...compare, measure: { fn: 'avg', field: D.margin } },
    ],
    'the range of a comparison': ['report.compare', { ...compare, dateFieldId: D.margin }],
    'the filter of a comparison': ['report.compare', { ...compare, filter }],
    'a parameter': [
      'report.params',
      { items: [{ kind: 'choice', var: 'from', typeId: DEAL, fieldId: D.margin }] },
    ],
  };
  /** The places in which the block draws the name of the field for who sees it. */
  const NAMED = [
    'a measure',
    'a calculated column over it',
    'a grouping',
    'a second grouping',
    'the column of a list',
    'the rows of a cross table',
    'the series of a chart',
    'the measure of a chart',
    'the measure of a comparison',
  ];
  /** The type the field needs for its place, for the control. */
  const kindOf: Record<string, string> = Object.fromEntries(
    Object.keys(hidden).map((what) => [
      what,
      what.startsWith('the range') ? 'date' : /measure|calculated/.test(what) ? 'number' : 'choice',
    ]),
  );
  const withKind = (type: (typeof SEEN)[number], what: string) => ({
    ...type,
    fields: type.fields.map((f) =>
      f.id === D.margin ? ({ ...f, type: kindOf[what] } as typeof f) : f,
    ),
  });
  const ROWS = [
    { id: 'r1', version: 1, values: { [D.name]: 'Deal 1', [D.margin]: 987654 } },
  ] as unknown as RecordsState['rows'];
  const show = async (nodes: BlockNode[], options: Partial<ReportOptions>) => {
    const rt = reportRuntime({
      totals: () =>
        ready([
          { key: OPEN, values: [3, 987654] },
          { key: WON, values: [5, 987654] },
        ]),
      records: () => ({
        status: 'success',
        rows: ROWS,
        error: null,
        hasMore: false,
        loadMore: () => {},
        refetch: () => {},
      }),
      ...options,
    });
    await view.render(
      <BlockRuntimeContext.Provider value={rt.runtime}>
        {nodes.map((n, i) => (
          <BlockBoundary key={i} registry={registry} node={n} />
        ))}
      </BlockRuntimeContext.Provider>,
    );
  };
  const expectNoTrace = (what: string) => {
    for (const word of TRACES) expect(view.host.innerHTML, `${what}: ${word}`).not.toContain(word);
  };

  // The configuration of the server has none of these; were one left in, it would still not be told.
  it.each(Object.keys(hidden))('no trace of %s', async (what) => {
    const [type, settings] = hidden[what] as [string, Record<string, unknown>];
    // Settings the block takes: a placeholder would hold no trace either.
    expect(registry.get(type)?.settings.safeParse(settings).success, what).toBe(true);
    await show([node(type, settings)], {});
    expect(view.host.querySelector('[data-slot="block-placeholder"]')).toBeNull();
    expectNoTrace(what);
    const lean = view.host.innerHTML;
    view.unmount();
    view = mount();
    await show([node(type, settings)], { recordTypes: SEEN.map((t) => withKind(t, what)) });
    // The control: for who sees the field the block says it, by its name or by standing there at all.
    const full = view.host.innerHTML;
    if (NAMED.includes(what)) expect(full, 'the control').toContain('Margin');
    // Only a list keeps its rows without the hidden field it is sorted by.
    else if (what === 'the sort of a list') expect(full, 'the control').toContain('Deal 1');
    else expect([lean, full !== ''], 'the control').toEqual(['', true]);
  });

  it('the name of a record is no text of the catalog: placeholders in it stay as they are', async () => {
    const name = '$t(reports:grandTotal) {{series}} {= 1 } </title><b>x</b>';
    const settings = {
      ...byStage,
      seriesBy: { field: D.name },
      measure,
      kind: 'pie',
      title: { en: 'Pie' },
    };
    await show([node('report.chart', settings)], {
      totals: () => ready([{ key: OPEN, key2: name, values: [3] }]),
    });
    expect(view.host.textContent).toContain(name);
    expect(view.host.querySelector('b')).toBeNull();
  });

  it('no error names it, whatever the server said: neither its field, nor its message', async () => {
    const blocks = [
      node('report.table', { ...byStage, measures: [count] }),
      node('report.chart', { ...byStage, measure, kind: 'bar' }),
      node('report.pivot', {
        typeId: DEAL,
        rows: { field: D.stage },
        columns: { field: D.won },
        measure,
      }),
      node('report.compare', compare),
      node('report.list', { typeId: DEAL, columns: [D.name] }),
    ];
    for (const building of [false, true]) {
      for (const [code, reason] of [
        ['VALIDATION', 'unknown_field'],
        ['QUERY_LIMIT', 'FILTER_NOT_INDEXED'],
        ['QUERY_LIMIT', 'FILTER_INDEX_FILLING'],
        ['QUERY_LIMIT', 'QUERY_TOO_SLOW'],
        ['FORBIDDEN', 'hidden'],
      ] as const) {
        const answer = failed(code, { path: D.margin, code: reason });
        if (answer.error) answer.error.message = `unknown field Margin ${D.margin}`;
        view.unmount();
        view = mount();
        await show(blocks, {
          building,
          totals: () => answer,
          records: () => ({
            status: 'error',
            rows: [],
            error: answer.error,
            hasMore: false,
            loadMore: () => {},
            refetch: () => {},
          }),
        });
        expect(view.host.querySelectorAll('[role="alert"]')).toHaveLength(blocks.length);
        expectNoTrace(`${code} ${reason} ${building}`);
      }
    }
  });
});
