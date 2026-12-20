// tools/print/samples/build.mjs: the print templates of tools/print/samples/*.page.json built
// into documents without a database (T10AS13). The idea of packages/server/src/print/load.ts:
// the records, lists, labels and people of records.json fill a `PrintCtx`, the registry holds the
// fifteen print definitions, `documentParts` walks the page and `buildDocument` makes the HTML.
// Formula results are written in records.json (a record formula by its text, a line formula
// inside the line), because evaluating them needs the planner of @erp/records with a schema.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  documentParts,
  pickText,
  printBlockDefs,
  registerPrintBlocks,
} from '../../../packages/print/src/blocks/index.ts';
import { formatValue } from '../../../packages/print/src/format.ts';
import { buildDocument } from '../../../packages/print/src/html/index.ts';
import { textDir } from '../../../packages/print/src/index.ts';
import { collectNeeds, createPrintRegistry } from '../../../packages/print/src/walk.ts';
import { printText } from '../../../packages/server/src/print/text.ts';

export const LANGS = ['en', 'ar'];
const DIR = dirname(fileURLToPath(import.meta.url));
const read = (file) => JSON.parse(readFileSync(join(DIR, file), 'utf8'));

/** The names of the template samples, from the `*.page.json` files, in file order. */
export function templateNames() {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.page.json'))
    .map((f) => f.slice(0, -'.page.json'.length))
    .sort();
}

const schema = read('schema.json');
const data = read('records.json');
const registry = createPrintRegistry();
registerPrintBlocks(registry);

/** The scope of the printed record: `page.$typeId` and `page.id`. */
const scope = {
  user: { id: null },
  now: data.now,
  today: data.today,
  page: { $typeId: schema.itemTypeId, id: schema.recordId },
  vars: {},
};

const rowsById = new Map(data.records.map((r) => [`${r.typeId}/${r.id}`, r]));
const lineRows = data.lines.map(({ formulas: _formulas, ...row }) => row);
const lineFormulas = new Map(data.lines.map((l) => [l.id, l.formulas ?? {}]));

/** The `PrintCtx` of one language, filled from the JSON. */
function makeCtx(lang) {
  const t = (key, vars) => printText(key, lang, vars);
  const texts = {
    empty: t('print:empty'),
    yes: t('print:yes'),
    no: t('print:no'),
    filesOne: t('print:filesOne'),
    filesOther: t('print:filesOther'),
  };
  const label = (typeId, id) => data.labels[typeId]?.[id];
  const person = (userId) => data.people[userId];
  const format = (field, value) =>
    formatValue(field, value, { lang, timeZone: data.timeZone, ...texts, label, person });
  const result = (found) => {
    if (found === undefined || found === null) return null;
    if (typeof found === 'number') {
      return { text: format({ type: 'number' }, found), value: found };
    }
    // A line formula is written as the bare value (`{ amount, currency }`), a record formula
    // as `{ money }`, `{ number }` or a language map.
    if (typeof found.amount === 'number' && typeof found.currency === 'string') {
      return { text: format({ type: 'money' }, found), value: found };
    }
    if (typeof found.money === 'object') {
      return { text: format({ type: 'money' }, found.money), value: found.money };
    }
    if (typeof found.number === 'number') {
      return { text: format({ type: 'number' }, found.number), value: found.number };
    }
    const text = found[lang] ?? found.en;
    return { text, value: text };
  };
  return {
    lang,
    timeZone: data.timeZone,
    dir: textDir(lang),
    scope,
    recordTypes: schema.recordTypes,
    record: (typeId, id) => rowsById.get(`${typeId}/${id}`) ?? null,
    list: (need) => {
      if (need.typeId !== schema.lineTypeId) return [];
      const rows = [...lineRows];
      for (const s of [...(need.sort ?? [])].reverse()) {
        const sign = s.dir === 'desc' ? -1 : 1;
        rows.sort(
          (a, b) => sign * String(a.values[s.field]).localeCompare(String(b.values[s.field])),
        );
      }
      return rows.slice(0, need.max);
    },
    totals: () => null,
    label,
    person,
    formula: (typeId, id, formula) =>
      result(
        typeId === schema.lineTypeId ? lineFormulas.get(id)?.[formula] : data.formulas[formula],
      ),
    image: (ref) => (ref.kind === 'logo' ? data.logo : null),
    t,
    format,
  };
}

/**
 * One template in one language: `{ name, lang, html, document, notices, needs }`. `document` is
 * what `buildDocument` returns (its `html` is what the renderer prints).
 */
export function buildTemplateSample(name, lang) {
  const page = read(`${name}.page.json`);
  const walk = { registry, features: ['print.templates'], scope };
  const ctx = makeCtx(lang);
  const parts = documentParts(page.root, walk, ctx);
  if (!parts) throw new Error(`print:samples: template ${name} is not a valid print.document`);
  const doc = parts.settings;
  const document = buildDocument({
    body: parts.body,
    ...(parts.header ? { header: parts.header } : {}),
    ...(parts.footer ? { footer: parts.footer } : {}),
    paper: { size: doc.paper, orientation: doc.orientation, marginsMm: { ...doc.marginsMm } },
    lang,
    title: pickText(page.title, lang),
    ...(doc.accent ? { accent: doc.accent } : {}),
  });
  return {
    name,
    lang,
    html: document.html,
    document,
    notices: parts.notices,
    needs: collectNeeds(page.root, walk),
  };
}

export { printBlockDefs };
/** The record's name as the templates print it, by language (the formula `x_title`). */
export const SAMPLE_RECORD_NAMES = data.formulas.x_title;
