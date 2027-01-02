// Words for the refusals of the websites (track TWS3, step TWS3S16; autobuild/SPEC.md Q45.317): a
// person never reads a raw code. The codes are taken from the source and never listed by hand: the
// types of the store and of the pictures, and every `code` and `reason` written out in the procedures
// of the websites and in what they import of `src/sites`. What a procedure answers goes through the
// product's own `siteAnswer`, and its text is looked up as the client does it (`siteReason`).
//
// Not seen by the search: a code that is put together at run time, or kept in a variable of another
// name. Codes come as the types above or written out, so neither exists today.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ValidationError } from '@erp/db';
import { parseSync } from '@swc/core';
import { describe, expect, it } from 'vitest';
import { siteReason } from '../../../../apps/client/src/views/websites/reason.ts';
import { MAX_PICTURE_BYTES } from '../../src/images/header.ts';
import { quotaExceededError } from '../../src/limits/quota.ts';
import { siteAnswer } from '../../src/procedures/sites.ts';
import { SitePictureError, type SitePictureErrorCode } from '../../src/sites/images.ts';
import { SiteStoreError, type SiteStoreErrorCode } from '../../src/sites/store.ts';

const SRC = join(import.meta.dirname, '../../src');
const CATALOGS = ['en', 'ar-XB'].map(
  (name) =>
    JSON.parse(
      readFileSync(join(import.meta.dirname, `../../../i18n/locales/${name}.json`), 'utf8'),
    ) as unknown,
);
const GENERIC = 'sites:reasons.generic';

// ---------- the codes, out of the source ----------

type Node = { type?: string } & Record<string, unknown>;
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;

function nodesOf(file: string): Node[] {
  const found: Node[] = [];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) for (const one of value) walk(one);
    else if (isNode(value)) {
      if (typeof value.type === 'string') found.push(value);
      for (const inner of Object.values(value)) walk(inner);
    }
  };
  const text = readFileSync(join(SRC, file), 'utf8');
  walk(parseSync(text, { syntax: 'typescript', tsx: file.endsWith('x') }).body);
  return found;
}

/** The members of `type <name> = 'a' | 'b'`. */
function membersOf(file: string, name: string): string[] {
  const alias = nodesOf(file).find(
    (node) => node.type === 'TsTypeAliasDeclaration' && (node.id as Node).value === name,
  );
  const types = ((alias?.typeAnnotation as Node | undefined)?.types ?? []) as Node[];
  const members = types.map((type) => (type.literal as Node | undefined)?.value);
  if (members.length === 0 || !members.every((member) => typeof member === 'string')) {
    throw new Error(`${file}: ${name} is no union of words any more`);
  }
  return members as string[];
}

const NAMES = ['code', 'reason'] as const;
type Name = (typeof NAMES)[number];

/** Every word a file writes as a `code` or a `reason`, or hands to a function of its own as one. */
function writtenIn(file: string): { name: Name; word: string }[] {
  const nodes = nodesOf(file);
  const constants = new Map<unknown, unknown>();
  /** The functions of the file that take a code or a reason, and at which place. */
  const takers = new Map<unknown, { name: Name; at: number }>();
  const note = (id: unknown, params: unknown): void => {
    const names = ((params ?? []) as Node[]).map((param) => ((param.pat ?? param) as Node).value);
    for (const name of NAMES) {
      if (names.includes(name)) takers.set(id, { name, at: names.indexOf(name) });
    }
  };
  for (const node of nodes) {
    if (node.type === 'FunctionDeclaration') note((node.identifier as Node).value, node.params);
    if (node.type !== 'VariableDeclarator' || !isNode(node.init)) continue;
    const id = (node.id as Node).value;
    if (node.init.type === 'StringLiteral') constants.set(id, node.init.value);
    if (node.init.type === 'ArrowFunctionExpression') note(id, node.init.params);
  }
  const words = (value: unknown): string[] => {
    if (!isNode(value)) return [];
    if (value.type === 'StringLiteral') return [value.value as string];
    if (value.type === 'ConditionalExpression') {
      return [...words(value.consequent), ...words(value.alternate)];
    }
    if (value.type === 'BinaryExpression') return [...words(value.left), ...words(value.right)];
    if (value.type === 'ParenthesisExpression' || /^Ts.*Expression$/.test(value.type ?? '')) {
      return words(value.expression);
    }
    const constant = value.type === 'Identifier' ? constants.get(value.value) : undefined;
    return typeof constant === 'string' ? [constant] : [];
  };
  return nodes.flatMap((node) => {
    const named = (key: unknown, value: unknown) =>
      NAMES.filter((name) => isNode(key) && key.value === name).flatMap((name) =>
        words(value).map((word) => ({ name, word })),
      );
    if (node.type === 'KeyValueProperty') return named(node.key, node.value);
    if (node.type === 'VariableDeclarator') return named(node.id, node.init);
    const taker =
      node.type === 'CallExpression' ? takers.get((node.callee as Node).value) : undefined;
    if (!taker) return [];
    const args = node.arguments as { expression: unknown }[];
    return words(args[taker.at]?.expression).map((word) => ({ name: taker.name, word }));
  });
}

/** What a file imports from the folders of the server, by its path below `src`. */
const importsOf = (file: string): string[] =>
  nodesOf(file)
    .filter((node) => node.type === 'ImportDeclaration')
    .map((node) => (node.source as Node).value as string)
    .filter((from) => from.startsWith('.'))
    .map((from) => join(dirname(file), from));

const PROCEDURES = readdirSync(join(SRC, 'procedures'))
  .filter((name) => /^site/.test(name))
  .map((name) => `procedures/${name}`);
const FILES = [
  ...new Set([
    ...PROCEDURES,
    ...PROCEDURES.flatMap(importsOf).filter((file) => file.startsWith('sites/')),
    // How a request for a domain is refused, and the look that is handed to the store at the start.
    'procedures/domains.ts',
    'sites/risk-look.ts',
  ]),
].sort();

// ---------- the answers ----------

/** The errors of the contract, as far as a page reads them. */
const answers = Object.fromEntries(
  ['CONFLICT', 'VALIDATION', 'FORBIDDEN', 'NOT_FOUND'].map((code) => [
    code,
    (options?: { data?: unknown }) =>
      Object.assign(new Error(code), { code, data: options?.data ?? null }),
  ]),
);
const answerTo = (error: Error): Promise<unknown> =>
  siteAnswer(answers, () => Promise.reject(error)).then(
    () => undefined,
    (answer: unknown) => answer,
  );
const invalid = (path: string, code: string) => answerTo(new ValidationError([{ path, code }]));

/** The text a person reads, which has to be there in both catalogs and to be no general one. */
function wordsFor(answer: unknown, code: string): string {
  const key = siteReason(answer);
  expect(key, `${code} has no text: apps/client/src/views/websites/reason.ts`).not.toBe(GENERIC);
  const [namespace = '', path = ''] = key.split(':');
  const [text] = CATALOGS.map((catalog) => {
    const found = [namespace, ...path.split('.')].reduce<unknown>(
      (at, name) => (isNode(at) ? at[name] : undefined),
      catalog,
    );
    expect(found, `${key} (${code})`).toEqual(expect.stringMatching(/\S/));
    return found as string;
  });
  expect(text, key).not.toMatch(/[a-z]_[a-z]/);
  return text as string;
}

/** Where the procedures answer a code that is written out. A new code needs its line here. */
const ANSWERED_AT: Readonly<Record<string, readonly string[]>> = {
  required: ['name', 'text'],
  too_long: ['name', 'text', 'to'],
  invalid_format: ['name', 'text'],
  rate_limited: ['', 'siteId', 'doc'],
  look_unfinished: ['', 'doc'],
  too_many: ['versionId', 'hostname'],
  not_json: ['doc'],
  in_future: ['to'],
  invalid_range: ['to'],
  invalid: ['hostname'],
  reserved: ['hostname'],
  picture_bytes: ['fileId'],
};
/** Written in those files, and no refusal of a procedure. */
const NO_REFUSAL: Readonly<Record<string, string>> = {
  site_presentation_only: 'told to the visitors of a website by its own catalog (packages/site)',
};

describe('words for the refusals of the websites', () => {
  it('the store: each code but one has a text', async () => {
    const codes = membersOf('sites/store.ts', 'SiteStoreErrorCode') as SiteStoreErrorCode[];
    expect(codes.length).toBeGreaterThan(8);
    const texts = new Set<string>();
    for (const code of codes) {
      const answer = await answerTo(new SiteStoreError(code));
      if (code === 'site_not_a_person') {
        // Answered as FORBIDDEN, like everything else a role may not do: no page sees this code.
        expect(answer).toMatchObject({ code: 'FORBIDDEN', data: null });
        continue;
      }
      texts.add(wordsFor(answer, code));
    }
    expect(texts.size, 'each has its own').toBe(codes.length - 1);
  });

  it('the pictures: what the store of them and the look at a file refuse', async () => {
    const codes = membersOf('sites/images.ts', 'SitePictureErrorCode') as SitePictureErrorCode[];
    const texts = new Set<string>();
    for (const code of codes) texts.add(wordsFor(await answerTo(new SitePictureError(code)), code));
    // `siteAnswer` tells them apart: a new one would else be told as one of the others.
    expect(texts.size).toBe(codes.length);
    for (const code of membersOf('images/header.ts', 'PictureError')) {
      wordsFor(await invalid('fileId', code), code);
    }
    const megabytes = MAX_PICTURE_BYTES / 1024 / 1024;
    const text = wordsFor(await invalid('fileId', 'picture_bytes'), 'picture_bytes');
    expect(text).toContain(`${megabytes} MB`);
  });

  it('every code written out in the procedures and in what they use', async () => {
    expect(FILES).toEqual(
      expect.arrayContaining(['sites/store.ts', 'sites/preview.ts', 'procedures/site-visitors.ts']),
    );
    const written = FILES.flatMap(writtenIn).filter(({ word }) => !Object.hasOwn(NO_REFUSAL, word));
    const issues = new Set(written.filter(({ name }) => name === 'code').map(({ word }) => word));
    expect([...issues].sort(), 'where is it answered?').toEqual(Object.keys(ANSWERED_AT).sort());
    for (const code of issues) {
      for (const path of ANSWERED_AT[code] ?? []) wordsFor(await invalid(path, code), code);
    }
    const reasons = new Set(written.filter(({ name }) => name === 'reason').map((w) => w.word));
    expect([...reasons]).toEqual(expect.arrayContaining(['site_image_gone', 'hostname_taken']));
    for (const reason of reasons) wordsFor(answers.CONFLICT?.({ data: { reason } }), reason);
  });

  it('a limit that is used up: each that the procedures ask for', async () => {
    const asked = FILES.flatMap(nodesOf)
      .filter((node) => node.type === 'CallExpression')
      .filter((node) => (node.callee as Node).value === 'checkQuota')
      .map((node) => (node.arguments as { expression: Node }[])[1]?.expression.value as string);
    expect(asked).toContain('storage.bytes');
    for (const key of asked) {
      const answer = await answerTo(quotaExceededError({ key, used: 5, limit: 5 }));
      expect(wordsFor(answer, key)).toMatch(/limit/);
    }
    // One that came without its key, or with an unknown one, is no error of the page.
    for (const data of [null, {}, { key: 'other' }]) {
      const answer = Object.assign(new Error('402'), { code: 'QUOTA_EXCEEDED', data });
      expect(siteReason(answer)).toBe(GENERIC);
    }
  });

  it('a code that means two things has two texts; one text holds for every wait', async () => {
    const at = async (path: string, code: string) => siteReason(await invalid(path, code));
    expect(await at('to', 'too_long')).not.toBe(await at('name', 'too_long'));
    expect(await at('hostname', 'too_many')).not.toBe(await at('versionId', 'too_many'));
    for (const path of ['', 'siteId', 'doc']) {
      expect(await at(path, 'rate_limited')).toBe('common:websites.rate_limited');
    }
  });

  it('a problem inside the document, and whatever has no text of its own', async () => {
    const content = 'sites:reasons.content';
    for (const path of ['doc', 'doc.pages.0.sections.1.title']) {
      const answer = await invalid(path, 'text_too_long');
      expect(siteReason(answer)).toBe(content);
      wordsFor(answer, 'text_too_long');
    }
    const unknown = [
      await invalid('siteId', 'invalid_format'),
      await invalid('document', 'bad_value'),
      answers.CONFLICT?.({ data: { reason: 'a_new_reason' } }),
      answers.CONFLICT?.({ data: { reason: 'constructor' } }),
      answers.CONFLICT?.(),
      answers.FORBIDDEN?.(),
      answers.NOT_FOUND?.(),
      new TypeError('fetch failed'),
      'site_changed',
      null,
      undefined,
    ];
    for (const error of unknown) expect(siteReason(error)).toBe(GENERIC);
  });

  it('no text of the catalog is there for nothing', () => {
    const keys = (value: unknown, at: string): string[] =>
      isNode(value) ? Object.entries(value).flatMap(([k, v]) => keys(v, `${at}.${k}`)) : [at];
    const all = keys((CATALOGS[0] as { sites: { reasons: unknown } }).sites.reasons, 'reasons');
    const helper = readFileSync(
      join(SRC, '../../../apps/client/src/views/websites/reason.ts'),
      'utf8',
    );
    const used = [...helper.matchAll(/'sites:(reasons\.[\w.]+)'/g)].map((found) => found[1]);
    expect(all.sort()).toEqual([...new Set(used)].sort());
  });
});
